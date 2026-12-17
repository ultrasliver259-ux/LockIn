# Backend dependencies for the desktop UI

The React app calls the foundation client in `src/ipc.ts` through `src/data/gateway.ts`. It does not add commands, routes, or a second store for courses and keys. Browser previews return `DESKTOP_ONLY` and never call `invoke`.

This file is the handoff for missing interfaces. The issues below were not filed from this branch because this environment could not create GitHub issues. Astra owns `src-tauri`, `packages/core`, `src/ipc.ts`, and CI. Claude owns `packages/integrations`.

## Interfaces the UI uses

| Client method                                 | UI behavior                                                                                                                                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop.list`                                | Loads the saved desk on startup and after a successful save or import.                                                                                                                                     |
| `desktop.save`                                | Upserts the courses in the payload. Recording a hypothetical score sends only that course. A confirmed JSON import sends the previewed courses, not the rest of the desk. The sample desk cannot be saved. |
| `desktop.deleteCourse`                        | Removes one saved course after a confirmation dialog.                                                                                                                                                      |
| `desktop.importFile`                          | Still available on the client. The schools screen does not use it for the save. The preview parses normalized JSON, and Save sends that same checked course list through `desktop.save`.                   |
| `desktop.hasKey`                              | Shows whether the OS credential store has a key for the route. Ollama stays false. The UI never receives the key.                                                                                          |
| `desktop.setKey`                              | Writes a new key or removes it with `null`. The draft is cleared after a successful save and is not copied into preferences.                                                                               |
| `desktop.settings` / `desktop.saveSettings`   | Loads and stores `limit_micros` and `micros_per_token` for one route and model. The ceiling is global. Saving it for one provider replaces it for every provider. The rate is per route and model.         |
| `desktop.usage`                               | Shows cumulative tokens, microdollars, and unconfirmed reservations. This is not a monthly or per-provider ledger.                                                                                         |
| `desktop.pending` / `desktop.releaseUnbilled` | Lists reservations at least 120 seconds old. Release runs only after the person checks that the provider did not bill it.                                                                                  |
| `desktop.ask`                                 | Sends `route`, `model`, `mode`, `text`, and `active_assessment: false`. `limit_micros` and `micros_per_token` are omitted so the saved settings apply. The UI does not retry.                              |

`errorCode` maps transport failures to `IPC_FAILURE`. The page shows `explain()` text and never the raw error.

`desktop.saveImport`, `desktop.replaceSource`, and `desktop.importMetadata` are on the client. This screen does not call them. An ordinary save does not replace a whole source, and it does not write provenance. Full-source replacement stays off until a preview can list every course that would disappear and ask separately.

An empty course list, or a course with no assignments, is rejected before save. A repeat import that drops saved assignment ids lists those assignments and waits for a second confirmation. The confirmed course array is the payload that is saved.

## Rules the UI already enforces locally

- Tutor text is capped at 8000 UTF-8 bytes before `ask`. Attachments are included only when the person checks them.
- Assessment status defaults to "I'm not sure". Only an explicit "not an active assessment" choice, plus a consent checkbox, can send. `active_assessment` is still false on that request.
- Custom endpoints must be full HTTPS URLs without a user name, password, query, or fragment. Ollama uses its built-in loopback URL and may use a zero rate. Every other rate must be greater than zero and at most 1_000_000 microdollars per token.
- A connection probe is one `ask` with the text `Reply with the single word ready.` It spends budget. The button stays disabled in the browser.
- Duplicate detection on import compares course ids with the saved snapshot only. The preview repeats the source-prefix rule from `importExport` and is covered by `src/model/schools.test.ts`.
- School sources other than normalized JSON have `parser: null`. Their import buttons are disabled. The page says automatic synchronization is not available.
- The OpenAI "Sign in with ChatGPT" region is marked under investigation. It collects no password and does not start a login.

## Demonstration versus verified

Verified means the desktop command exists and the UI calls it as documented above. Demonstration means the screen is usable with synthetic or local-only data and says so.

| Surface                                                       | Status                                                                                                                                       |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Sample courses and the Algebra II 51% to 91.0% projection     | Synthetic preview. The math uses `@lockin/core`.                                                                                             |
| Saved courses, JSON import, delete                            | Verified desktop commands.                                                                                                                   |
| Provider keys, settings, usage, pending release, tutor `ask`  | Verified desktop commands. Browser copies explain the limitation.                                                                            |
| Monthly spending reminder                                     | Local preference only. It is not compared with `usage()` and it is not enforced.                                                             |
| Grade history                                                 | Session comparison of snapshots the page has loaded. Optional notes stay in preferences. SQLite keeps the latest snapshot.                   |
| Tutor history, flashcards, attachments                        | Page session only.                                                                                                                           |
| Assignment estimates and class colors                         | Preferences only. Exports do not carry them.                                                                                                 |
| Last import time                                              | Preference noted by this app after a successful import.                                                                                      |
| Model lists                                                   | Example names typed by the person. No catalog call.                                                                                          |
| ChatGPT account authorization                                 | Unavailable. Eligibility is still under investigation.                                                                                       |
| Google Classroom, Infinite Campus, Jupiter Ed, automatic sync | The schools screen still imports normalized JSON only. Offline parsers are on main and are not connected to this screen. No sync is claimed. |

## Parser note for Claude

Offline parsers for Jupiter Ed and Infinite Campus are on main in `packages/integrations`. The schools screen does not import them yet. When one is connected, register it beside the `json` parser and keep the course-id prefix `importExport` requires. Keep the parser free of network calls. The schools screen should stay disabled for a source until that parser is tested with synthetic fixtures.

## Issues to assign to Astra

Paste each block into its own issue. Assign Astra. Daniel decides whether the contract change is in scope.

### 1. Persist grade history

The course table replaces the latest snapshot. The UI can only show differences between snapshots it has already loaded, and optional notes in browser preferences are a stopgap.

Please add a local history of score changes: course id, assignment id, previous earned value, new earned value, and time. `list` should keep returning the current snapshot. A separate read should return the history without requiring the UI to cache it.

### 2. Monthly and per-provider usage

`usage()` is one cumulative total of tokens, microdollars, and unconfirmed reservations. The lifetime ceiling is also global.

Please expose usage grouped by calendar month and by route, plus the month boundary the ledger uses. Until then the UI keeps a monthly dollar reminder in preferences and states that it is not enforced.

### 3. Non-billing connectivity check

The Providers screen tests a route by calling `ask`, which reserves budget. A refused response releases the reservation. An ambiguous failure keeps it.

Please add a command that checks credential presence and, where it is safe, that the endpoint is reachable, without creating a usage reservation. The UI will keep the billed probe only if a person explicitly asks to spend budget.

### 4. Persist tutoring transcripts and flashcards

Threads, flashcards, and text attachments disappear on refresh. Please store them locally, scoped to a course, with a delete path that matches the privacy screen. Do not store provider keys in that table. Attachment bytes should be optional and size-capped. The UI can keep using session memory until the read and write commands exist.

### 5. Optional assignment estimates and attachment references

The snapshot has no estimate and no attachment field. The UI stores minute estimates in preferences and holds plain-text files in session memory.

Please allow an optional local estimate in minutes and optional attachment metadata on an assignment without breaking current exports. School parsers should leave the estimate empty.

### 6. Import audit log

After a successful JSON import the UI records the time in preferences. That note is not tied to the database and it does not record who authorized the file.

Please store source id, time, course count, and duplicate ids for each authorized import. The schools screen will read that log instead of `lastImportAt`.

### 7. Desk preferences in SQLite

Theme, accent, class colors, target GPA, and the sample-desk flag are in `localStorage` so the UI can ship without a contract change. They are not secrets, and normalization strips unexpected fields.

Please add a non-secret preference record in the local database and a read/write command. The UI will migrate the current key once and stop treating browser storage as the source of truth.

### 8. Official-account credential type

Provider settings describe three authentication methods: API key, official account authorization where a provider supports it, and a local model endpoint. Only API keys and the Ollama loopback route exist in the client today.

Please add a credential type that is distinct from an API key, with presence, disconnect, and no secret retrieval. Do not accept a ChatGPT password. Leave the OpenAI account method disabled until Daniel confirms official subscription eligibility. The UI panel stays marked under investigation until that command exists and the eligibility note is updated.
