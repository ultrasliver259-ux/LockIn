# @lockin/integrations

Read-only school import adapters. Each adapter parses a file the student exported or saved from their own account. Adapters never contact a school service, collect school credentials or write anywhere. Network access, persistence and credentials stay in the Tauri process, as ARCHITECTURE.md requires.

## Status

| Capability                                                      | Status                                                    | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LockIn CSV template (all three adapters)                        | **Working**                                               | Format defined here. Covered by synthetic tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Google Classroom API bundle (`lockin.gclassroom-api.v1`)        | **Working against the documented API schema; mock input** | Field names and units follow the Classroom REST reference (`maxPoints`, `assignedGrade`, `dueDate`/`dueTime` in UTC, `gradebookSettings.gradeCategories[].weight` as percent × 10,000). No live API call has been made. Students have no tool that produces this file today. It is the seam a future sync command will use (see [docs/SYNC.md](docs/SYNC.md)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Google Classroom Takeout class JSON                             | **Implemented, unverified**                               | Google documents what Takeout includes, not its schema. Parsing follows the community-observed layout (`name`, `section`, `posts[].courseWork`) and Classroom API field names for grades. Not yet tested against a current real export.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Infinite Campus saved grades page (HTML)                        | **Heuristic; fails on real pages**                        | Infinite Campus documents no student export. The parser reads tables and headings in a page the student saved from their own portal. Fixtures are synthetic layouts, not real Campus markup. In local tests on 2026-12-17, real saved Home, Documents and Attendance pages were only the navigation shell: the `main-workspace` frame had no content, so `NO_COURSES` is correct. The error now names the page (`campus-frame`, with the open tool) and tells the student to use the `.html` file in the `_files` folder. No real Grades page has been tested yet.                                                                                                                                                                                                                                                                            |
| Jupiter Ed class Grades page (HTML)                             | **Implemented; tested on one sanitized real layout**      | Jupiter documents no student export. A sanitized class Grades page (2026-12-17, values invented by the sender, not committed) imports: class name from the class header box, category weights from the "N% of grade" rows, and each assignment's due date, score, missing mark and category. The student's and teacher's names are not read. The "Worth" column (for example `× 20`) is the points the assignment counts for, so a score of `8 / 10` worth 20 is imported as 16 of 20. Worth is read only on a Jupiter class Grades page, never from CSV or other pages, and a blank Worth cell changes nothing. The synthetic fixture `fixtures/jupiter-classpage.html` copies the layout. One class per saved page. The To Do page has no point values: it is refused with page kind `jupiter-todo` and advice to save a class Grades page. |
| Infinite Campus Student Schedule (text)                         | **Working on copied report text; not stored**             | `parseSchedule` reads text copied from the Student Schedule report, in plain or column layout. A real report (2026-12-17, sanitized, not committed) gave all 7 classes. It returns terms and entries only. Nothing saves a schedule yet: that needs a storage contract (Astra, Daniel).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Attendance                                                      | **Extracted; persisted via `saveImport`**                 | Returned in `ImportReport.attendance` from attendance tables in saved HTML pages. The legacy `desktop.save` drops it. Pass the confirmed report to `desktop.saveImport` (#11) to store it with provenance.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| PDF report cards, OneRoster bundles, LMS teacher gradebook CSVs | **Not supported**                                         | PDF needs text extraction. OneRoster CSV is a multi-file ZIP and district-provisioned. Teacher CSVs contain other students' records.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Automatic synchronization                                       | **Not implemented**                                       | Design and blockers in [docs/SYNC.md](docs/SYNC.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

Before claiming support for a specific platform's HTML, collect **anonymized** real exports. A volunteer should save their own page, then replace names and scores with synthetic values. Never commit a real page.

## Using an adapter (frontend)

```ts
import {
  detectAdapter,
  googleClassroom,
  readExportFile,
} from "@lockin/integrations";
import { desktop, errorCode } from "../ipc";

const text = await readExportFile(file, signal); // checks the 5 MiB cap before reading
const adapter = detectAdapter(text) ?? googleClassroom; // let the student confirm
const report = await adapter.analyze(text, { signal }); // preview: courses, warnings, attendance
// After the student confirms the preview and the overwrite warning:
const saved = await desktop.importFile(file, adapter, signal);
```

- `adapter.parse(text, signal)` implements `ExportParser`. It returns only courses, so `desktop.importFile` works unchanged.
- `adapter.analyze(text, { signal, now? })` returns an `ImportReport`: `source`, `format`, `parsedAt`, `exportedAt`, `courses`, `attendance` and `warnings`. Use it for the preview screen.
- Rejections are `ExportError` with message `INVALID_EXPORT`, so `errorCode()` already maps them. `error.reason` gives detail: `UNSUPPORTED_FORMAT`, `MALFORMED_JSON`, `MALFORMED_CSV`, `MISSING_COLUMNS`, `MULTIPLE_STUDENTS`, `AMBIGUOUS_RECORDS`, `NO_COURSES` or `TOO_LARGE`. Cancellation rejects with `AbortError`. Parsing yields to the event loop between tables and every 1,000 rows, so a cancel is seen within one chunk. Files are capped at 5 MiB and 20,000 table rows. A CSV must have exactly one table. A later row that pairs a person identifier with an assignment or grade header is rejected with `MULTIPLE_STUDENTS`, even when other cells are numeric. A later header that differs from the first in any position (blank columns included), or a data row wider than the header, is rejected with `AMBIGUOUS_RECORDS`. An exact repeat of the first header is skipped.
- **Overwrite rule.** A save replaces each imported course's whole snapshot. Courses with no usable rows are never emitted (`EMPTY_COURSE_SKIPPED`), and a file with no usable course is rejected (`NO_COURSES`), so a malformed re-import cannot erase a saved course. A _partial_ export still replaces the matching course. The preview must show the warnings, list the saved assignments that the import would remove, and ask the student to confirm the overwrite. Per-source replacement must stay off for any import that has skip warnings. Exports with no owner field cannot prove whose grades they are, so the preview must keep its confirmation step.
- **Render preview text as inert text.** Course headings, titles and attendance labels come from the file and can identify people or carry injected instructions. Never insert them as HTML.
- `detectAdapter` only suggests an adapter, and only on clear markers: the Classroom JSON shape, or a portal host or title in a saved page. It returns `null` for CSV files.

### Warnings

Every warning names the course and, where relevant, the item. Show them in the preview.

| Code                   | Meaning                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `EXCUSED_SKIPPED`      | Excused or exempt work was left out, the same as excluding it from the grade.                                                 |
| `UNGRADED_SKIPPED`     | Work with no point value, in a 0 % category, returned without a grade or not published.                                       |
| `NON_NUMERIC_SCORE`    | A letter or other non-numeric score. The item is imported as pending.                                                         |
| `PERCENT_SCORE`        | A percentage with no point value. It is imported as points out of 100.                                                        |
| `UNKNOWN_DATE`         | A due date was present but not understood. It is imported as undated.                                                         |
| `DUPLICATE_MERGED`     | An identical row appeared twice. One copy was kept.                                                                           |
| `ID_COLLISION`         | Two different items had the same identity. The second gets a `~2` suffix.                                                     |
| `WEIGHTS_INCOMPLETE`   | Some categories had weights and others had none. The course falls back to total points.                                       |
| `CREDITS_DEFAULTED`    | The export has no credit value. 1 was used. Let the student edit it.                                                          |
| `TEXT_TRUNCATED`       | A title was longer than 200 characters.                                                                                       |
| `UNKNOWN_POSSIBLE`     | A score or open item had no point value. It was skipped; LockIn never guesses a denominator.                                  |
| `NATIVE_ID_CONFLICT`   | Two different rows claimed one platform ID. The first was kept so nothing is double counted.                                  |
| `EMPTY_COURSE_SKIPPED` | A course had no usable rows and was left out, so its saved snapshot is untouched.                                             |
| `LARGE_BONUS`          | Extra credit in a category is more than a quarter of its graded points. Ask the student to confirm it is really extra credit. |

## Normalization rules

- **Source attribution.** Course IDs are `<source>:<id>`, with `gclassroom`, `infinitecampus` or `jupitered` as the source. The source prefix records where a course came from.
- **Deduplication and stable IDs.** Native IDs are used when the export has safe ones (Classroom course and coursework IDs, CSV `course_id` and `assignment_id`, and on a saved Jupiter class Grades page the class number `jc<N>` and each row's `goassign(N)` number as `ja<N>`). Native IDs stay the same when a teacher renames an assignment or moves its due date. Otherwise the ID is an FNV-1a 64-bit hash of the course title and section, or of the category, title and due date. Re-importing the same course therefore replaces it rather than adding a duplicate. Identical rows merge. Different rows with the same _hashed_ identity get `~2`, `~3` and so on. Different rows with the same _native_ ID are a conflict: the first is kept and `NATIVE_ID_CONFLICT` is reported.
- **Statuses.** A score becomes `graded`. Flags such as `Missing`, `M`, `M/10` or a past-due unsubmitted Classroom item become `missing`, which counts as zero. Ungraded future work becomes `pending`. Ungraded work that the export marks as handed in (Classroom `TURNED_IN`, or a whole status label such as `Turned in`, `Submitted` or `Submitted late`) becomes `submitted`. LockIn shows it but leaves it out of grades and the study queue until it is graded. Any other wording, such as `Not submitted`, `To be submitted` or `Must be turned in`, stays `pending`, so it stays in the study queue. Excused work is skipped.
- **Extra credit** becomes `bonus` with `possible: 0`, and only on explicit evidence: an extra-credit flag column, a category or status naming extra credit, a title naming extra credit with no point value, or points scored against an explicit `0` possible (Classroom `maxPoints: 0`). An absent or unreadable point value is never treated as extra credit. The item is skipped with `UNKNOWN_POSSIBLE`.
- **Categories.** Weights come from category headings ("Homework (30%)", "Tests Weight: 70%"), from category and weight tables or columns, or from the Classroom `gradebookSettings`. A course is weighted only when every category it uses has a weight. Otherwise every item goes into a single `Total points` category, which matches how total-points gradebooks compute. Items in 0 % categories are skipped.
- **Dates.** Month-first US formats, ISO 8601 and month names are accepted. A date-only value means 11:59 PM in the computer's local time. Month and day without a year take the nearest year to the import time, and keep any time shown. Impossible dates such as 2/30 are rejected rather than rolled over. Classroom API dates are UTC, as the API documents.
- **Timestamps.** `parsedAt` is the import time. `exportedAt` is set when the file states it (`retrievedAt` in API bundles). Neither is persisted yet (backend issue filed).

## Checking a real export without sharing it

When a real saved page or export fails to import, run this on your own computer:

```bash
npm run inspect-export -w @lockin/integrations -- path/to/grades.html
```

You can pass several files at once. They are numbered in the output, not named. When a browser saves a page as "Webpage, complete", it puts framed content in a `<name>_files` folder next to it. For Infinite Campus, also inspect the `.html` files in that folder (for example `home.html`), because the parent file is mostly an empty frame.

For each table the summary shows which row was taken as the header and, per column, how many cells are of each kind: `date`, `fraction`, `date-or-fraction`, `percent`, `number`, `letter`, `marker`, `symbol`, `time`, `text-word`, `text-words` or `blank`. A page section counts tables, divs, list items, frames, scripts and custom element names, and counts dates, fractions, percents, times and letter grades in the visible text. Those counts show whether grades exist outside tables.

Add `--platform classroom`, `--platform campus` or `--platform jupiter` when the platform is not detected, for example for CSV files. The command reads the file locally and sends nothing anywhere. It prints only structure: the detected platform, headings by kind, table headers, the parse result, counts by status and the warning codes. Table header cells are printed only when they are known header names. Any other cell is shown only as `<other>`. JSON key names are printed only from a fixed list; other keys are counted. No titles, names, scores, dates or URLs are printed. Read the summary before you share it. Never attach the export itself to an issue, PR or chat: this repository is public, and a deleted comment's attachment may stay reachable by its link.

## Pages that are not grade pages

When an HTML page has no grade table but is a known page type, the `NO_COURSES` error carries `page`, an `ExportError.page: PageInfo`:

| `page.kind`    | Meaning                                                                                                      | `page.advice`                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `campus-frame` | Infinite Campus navigation shell. `page.tool` is the open tool from a fixed list (for example `Attendance`). | Save the Grades page as "Webpage, complete" and choose the `.html` file in the `_files` folder. |
| `jupiter-todo` | Jupiter To Do page. It has no point values.                                                                  | Open a class, choose Grades and save that page.                                                 |

`page` holds no page text. The UI can show `page.advice` as it is.

## Infinite Campus schedule

`parseSchedule(text)` reads text copied from the Infinite Campus Student Schedule report (Reports, Student Schedule; copy the text or open the PDF and select all). It returns `terms` (name, start, end) and `entries` (term, period, section, course, day pattern, teacher, room, start, end). It runs locally and saves nothing.

- The student's name in the report header is never kept.
- Two report headers mean two students: refused with `MULTIPLE_STUDENTS`.
- No class found: `NO_COURSES`. More than 60 classes: `TOO_LARGE`.
- Teacher names are school records. Do not send them to an AI provider.

## LockIn CSV template

The fallback format, accepted by every adapter. A student can fill it in, or copy their grades page into a spreadsheet and save it as CSV. Headers are case-insensitive. Spaces, underscores and punctuation are ignored. Comma, semicolon and tab delimiters work. Common gradebook aliases are accepted, for example `Assignment Name`, `Points Possible`, `Out of`, `Due Date`, `Grading Category` and `Weight`.

| Column            | Required               | Notes                                                                             |
| ----------------- | ---------------------- | --------------------------------------------------------------------------------- |
| `course`          | yes, unless one course | Course title                                                                      |
| `course_id`       | no                     | Your own stable ID, for example `alg-1`.                                          |
| `credits`         | no                     | Positive number. The default is 1.                                                |
| `category`        | no                     | Grading category                                                                  |
| `category_weight` | no                     | Percent. Weights are used only when every category has one.                       |
| `assignment`      | yes                    | Title                                                                             |
| `assignment_id`   | no                     | Stable ID                                                                         |
| `due`             | no                     | `2026-12-01`, `12/01/2026`, `12/1`, `Dec 1, 2026` or an ISO timestamp             |
| `status`          | no                     | `missing`, `excused` or `extra credit`. Anything else is inferred from the score. |
| `score`           | no                     | `18`, `18/20`, `18 out of 20`, `90%`, `M`, `EX` or blank                          |
| `points_possible` | no                     | Positive number                                                                   |
| `extra_credit`    | no                     | `yes` marks extra credit                                                          |

See [fixtures/lockin-template.csv](fixtures/lockin-template.csv).

## Security and privacy

- **Read-only, offline parsing.** HTML is tokenized as text. No DOM is built, nothing is fetched, and `<script>`, `<style>`, `<template>`, `<iframe>` and comment content is discarded. Hosts in "saved from" comments are used only for detection and are not stored, because URLs can carry session parameters.
- **Data minimization.** Only course titles, section labels (used for identity), categories, assignment titles, due dates, scores and attendance codes are kept. Descriptions, teacher comments, attachments, rubric text and names are never imported.
- **Other students' data is refused.** Rejected with `MULTIPLE_STUDENTS`:
  - Classroom files where any item has more than one submission.
  - Classroom files where submissions name more than one owner anywhere in the file, across posts and across bundles.
  - CSV or HTML tables with a person-identifying header, such as `Student`, `First Name`, `Email` or `Student ID`, or with a bare `Name` beside assignment or score columns.

  A bare `Name` column is never read as an assignment title. API bundles with a missing, unknown or duplicate `courseWorkId`, or duplicate coursework IDs, are rejected with `AMBIGUOUS_RECORDS`. HTML tables that identify people but carry no scores (a teacher contact table, for example) are skipped, not imported.

- **Text hardening.** Titles are NFC-normalized. Control characters, zero-width and bidirectional override characters are removed, unpaired surrogates are replaced, and titles are capped at 200 characters. That keeps TypeScript and Rust validation in agreement.
- **Prompt injection.** Imported titles are untrusted. `assignmentContext()` builds the only assignment context a tutor request should carry. It throws `CONSENT_REQUIRED` unless the student approved sending it, and `ACTIVE_ASSESSMENT` unless assessment status is known to be false. It includes only course, title, category, status and due date. It removes the fence token and markup characters, and wraps the data in a labelled fence. This reduces prompt injection but cannot rule it out. The UI must still show exactly what will be sent.
- **Whole tutor message.** `tutorMessage({ note, consent, activeAssessment, course?, assignmentId?, attachments?, maxBytes? })` builds the full text for `desktop.ask`. It has the same consent and assessment rules, so `activeAssessment: null` is refused. The student's note comes first and is not changed. After it, the assignment context (or only a course title, fenced as `LOCKIN_IMPORTED_COURSE`) and each attached file (fenced as `LOCKIN_ATTACHED_DOCUMENT`) follow. A file keeps its own text, but any `LOCKIN_` fence-like tag inside it is replaced, so it cannot close or open a fence. Scores, points and IDs are not sent. The result gives `bytes` and `tooLarge` against the 8,000-byte desktop limit, and the text is never cut.
- **Fixtures.** Every fixture is synthetic. Do not add real exports, screenshots or traces.

## Tests

`npm test` runs `adapters.test.ts`. It covers each format, statuses, weights, extra credit, attendance, deduplication, deterministic IDs, collisions, rejection reasons, cancellation, detection, CSV edge cases, date and score parsing, text hardening, the consent gate and the `desktop.importFile` path through `importExport`. The tests also cover roster and cross-owner rejection with zero saves, denominators, incomplete re-imports, ID conflicts and date validation. They pass in UTC, America/Los_Angeles, Asia/Kolkata and Pacific/Kiritimati. The Windows CI jobs (owned by Astra) build and run Rust tests but do not run these TypeScript tests yet. During development, every fixture's output was also saved through the Rust `Store::save` validator, and all of it was accepted.
