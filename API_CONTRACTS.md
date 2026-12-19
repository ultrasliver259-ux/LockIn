# Foundation contracts v1

## School data

The foundation supports student-selected exports only. Grok Build owns the file picker, authorization confirmation, overwrite warning and refresh after success. Use desktop.importFile(file, parser, signal). It returns the saved course count. Astra owns that controller, validation and the atomic save. Cancellation is honored until the save starts. Do not fetch school URLs or collect school credentials.

Claude Opus implements ExportParser from @lockin/core in packages/integrations. Provide a lowercase source identifier using letters, digits, underscores or hyphens and parse(text, signal) returning a promise of normalized courses. Only parse authorized UTF-8 exports up to 5 MiB. Prefix course IDs with source and a colon. Use assertCourses in synthetic tests. The normalizedJson example accepts a JSON array with IDs such as json:math. The earlier SchoolReader interface remains available for compatibility. Do not use it for online sessions.

Course and Assignment in packages/core/index.ts are canonical. Credits, category weights and ordinary possible points must be positive. Each category must exist in weights. Due dates are Unix milliseconds or null. Graded and bonus items require nonnegative earned points. Use zero possible points for bonus. Pending and missing items omit earned.

## Academic functions

- grade(course) returns percent or null. Pending work is excluded, missing work counts as zero and bonus adds only to the numerator. Weights are normalized over categories with positive denominators. Grades can exceed 100.
- recover(course,id,score) projects one ordinary score between zero and possible without changing the course.
- gpa(courses) skips ungraded courses and returns a credit-weighted 0–4 average or null. Default thresholds are 60, 70, 80 and 90. No honors adjustment.
- prioritize(courses,nowMs) returns pending and missing work ordered by descending score. The score adds potential percentage-point gain from zero to full credit, 30 for missing work and 60 divided by one plus nonnegative days remaining. Undated items have no urgency bonus.

## Desktop commands

Import desktop from src/ipc.ts. Calls return promises and reject on failure. Show a generic failure message for unexpected errors. The browser demo uses core directly.

| Method | Command and arguments | Result |
| --- | --- | --- |
| list() | list_courses | Course[] |
| save(courses) | save_courses {courses} | void, atomic upsert |
| setKey(route,key) | set_key {route,key} | void, null deletes |
| usage() | usage | {tokens,micros,unconfirmed} |
| deleteCourse(id) | delete_course {id} | boolean indicating deletion |
| hasKey(route) | has_key {route} | boolean, false for Ollama |
| settings(route,model) | settings {route,model} | {limit_micros,micros_per_token} |
| saveSettings(route,model,settings) | save_settings {route,model,settings} | void |
| pending() | pending | unresolved rows at least 120 seconds old, with id, created (Unix seconds), provider, model and micros |
| releaseUnbilled(id) | release_unbilled {id} | boolean indicating release, only after verifying no charge |
| ask(request) | ask {request} | plain text |

Route.provider is openai, anthropic, gemini, xai, openrouter, ollama or custom. Only custom accepts and requires endpoint, the full HTTPS chat completions URL without query, fragment or embedded credentials. Ollama listens on 127.0.0.1 port 11434 and requires no key.

TutorRequest includes route, model, mode (tutor, practice or review), text (up to 8000 UTF-8 bytes) and active_assessment. Block uncertain assessment status in the UI. True is rejected by Rust.

Save settings once before paid requests. limit_micros is a global lifetime limit in millionths of a US dollar. micros_per_token is a rate for the exact route and model. Round up to the higher input/output price. Use nonnegative safe integers, with rates up to 1000000. Missing settings read as zero. Only Ollama accepts a zero rate. Legacy requests can still supply both fields. A saved ceiling cannot be raised or a saved rate lowered through ask.

Each paid call reserves serialized request bytes plus the output limit and 512 units of overhead at that rate. OpenAI allows 2048 completion tokens including reasoning. Other providers request 512. Reported tokens replace the estimate even if the reply is empty. HTTP 400, 401, 403, 404, 422 and 429 release the reservation. Ambiguous failures retain it. Never automatically retry an empty or uncertain response.

Use errorCode(error) from src/ipc.ts to map rejections to stable codes. Handle BUDGET_EXCEEDED, INVALID_SETTINGS, CREDENTIAL_UNAVAILABLE, PROVIDER_REJECTED, PROVIDER_UNCONFIRMED, PROVIDER_UNREACHABLE and EMPTY_RESPONSE separately. PROVIDER_UNREACHABLE means the connection failed before the request was sent, so the reservation was released. IPC_FAILURE covers unrecognized transport or decoding errors. Never display raw error objects.

## School imports and permissions, schema v3

Only the local main webview in the main window may invoke app commands. No remote origins receive capabilities. Access failures at the Tauri boundary may arrive before application error mapping.

The existing Course shape now accepts `submitted` with positive possible points and no earned field. It is excluded from grades and the study queue until graded. Adapters should use this for ungraded turned-in work once both changes are available. Continue to display it in course details.

Grok Build owns the preview and confirmation. Claude owns file parsing. Astra owns the shared types in packages/core/metadata.ts, desktop client and transactional persistence. No adapter dependency is required.

1. Check the 5 MiB limit before reading the selected file. Let the student confirm platform, account and term. Display the parsed report once, rendering warnings and labels as plain text. Do not send them to AI.
2. Warn that even an ordinary upsert overwrites all assignments in a matching course. Use `await desktop.saveImport(report, signal)` to save the exact confirmed preview. Review skipped records and missing work before accepting any partial snapshot.
3. Only for a verified complete export, list affected courses and request a separate “Replace all courses and attendance for this platform” confirmation. Call `await desktop.replaceSource(report.source, report.courses, report, signal)` using that same courses array. A source represents a whole platform in one local profile. Never combine accounts, terms or partial exports in this mode. An empty list or an empty course is rejected.
4. Reload desktop.list() and desktop.importMetadata(source). Cancellation is effective up to dispatch. Once the transaction starts, wait for the result. Avoid concurrent saves from multiple previews.

| Desktop client | IPC payload | Result |
| --- | --- | --- |
| saveImport(report, signal?) | save_import {courses, attendance, provenance} | void |
| replaceSource(source, courses, report?, signal?) | replace_source {source, courses, attendance?, provenance?} | void |
| importMetadata(source) | import_metadata {source} | {provenance, attendance} |

ImportSnapshot contains source, format, parsedAt, exportedAt, courses and attendance. The client maps parsedAt to importedAt and sends only these provenance fields with source and format. Timestamps are integer Unix milliseconds in the JavaScript Date range. exportedAt may be null. The read response includes courseId on each provenance entry. Identifiers for source and format use 1–64 lowercase ASCII letters, digits, underscores or hyphens. Every course ID starts with the exact source and colon followed by a nonblank suffix.

AttendanceRecord fields are courseId (null or an imported course), date (nullable timestamp), status (present, absent, tardy, excused or other), excused (boolean or null) and label (1–80 characters, no controls). Identical events coalesce. Partial saves retain earlier events. Replacement with report metadata replaces all source attendance, even for an empty attendance array. A courses-only replacement preserves attendance for retained courses and unlinked events. Deleting a course cascades to its provenance and linked events. Ordinary save_courses keeps provenance as the last import record.

Legacy desktop.importFile still returns a count and saves courses only. Its optional fourth argument {replaceAllForSource: confirmedSource} must match the parser source. Prefer the report calls to avoid reparsing a preview.

errorCode recognizes ABORTED for AbortError, CONSENT_REQUIRED, INVALID_IMPORT, INVALID_SOURCE and ACCESS_DENIED. For INVALID_EXPORT or EXPORT_TOO_LARGE, exportReason returns an allowlisted reason or undefined. Known reasons are UNSUPPORTED_FORMAT, MALFORMED_JSON, MALFORMED_CSV, MISSING_COLUMNS, MULTIPLE_STUDENTS, AMBIGUOUS_RECORDS, NO_COURSES and TOO_LARGE. Never display the raw exception.

## ChatGPT plan tutoring

The local main webview can use the following additive desktop methods. The frontend owns the eligibility, privacy disclosure, and explicit consent screens. The approved flow requires the student to meet the applicable minimum age, obtain parental permission where required, and review what will be sent before each request. Limit requests to tutoring, practice, or feedback. Keep imported records out of the prompt unless the student has selected and approved the specific text.

| Method | Result |
| --- | --- |
| chatgptConnect(eligibleAndConsented) | Local connection status after the system-browser flow |
| chatgptStatus() | {connected, planUsageGranted} from the local session |
| chatgptModels() | Account-specific model choices with slug and display_name |
| chatgptAsk(request, receiveText) | Incremental plain-text deltas. The promise resolves after stream completion. |
| chatgptDisconnect() | boolean indicating whether remote revocation was confirmed. False means local access was cleared but remote revocation was unconfirmed. |

A malformed saved registration returns `CHATGPT_REGISTRATION_CORRUPT`. Status checks leave it in place. After explicit confirmation, call `chatgpt_disconnect` with `clearCorruptRegistration: true` to clear only the unreadable local ChatGPT registration. This returns `false` because remote revocation could not be confirmed. If the entry changed or disappeared, return `CHATGPT_RECOVERY_NOT_NEEDED` without deleting it. Vault failures remain `CREDENTIAL_UNAVAILABLE`. Omitting the option preserves ordinary disconnect behavior.

ChatGptRequest uses model, mode, text and active_assessment from TutorRequest plus consent. Display text as inert content and identify unfinished replies if the command rejects. Treat PLAN_LIMIT, PLAN_RATE_LIMITED, PLAN_USAGE_UNAVAILABLE, PLAN_INELIGIBLE and CHATGPT_REAUTH_REQUIRED separately. Link to ChatGPT Settings → Usage for plan limits. A failed call requires a new user action. The plan route uses the user's ChatGPT allowance or configured credits and records zero API microdollars. Keep the existing ask method for API-key and Ollama requests.

The implementation supports one saved connection. Disconnect before choosing a different account. Access tokens remain in the Rust process and the OS credential store protects the refresh token. The browser callback times out after three minutes. The API requests have a one-minute timeout and a 1 MiB stream cap. There is currently no explicit frontend cancel command. The backend has synthetic test coverage. Live sign-in, revocation and OS-vault behavior require verification with an eligible test account before release.

`desktop.chatgptCancelConnect()` cancels the pending browser callback wait and returns true if accepted. It resolves the connect call with `CHATGPT_AUTH_CANCELLED` and closes the loopback listener before exchanging a code. A false result means there was no wait to cancel, or the browser callback already advanced to token validation. Canceling leaves the system-browser tab open.
