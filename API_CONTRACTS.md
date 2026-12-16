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

Use errorCode(error) from src/ipc.ts to map rejections to stable codes. Handle BUDGET_EXCEEDED, INVALID_SETTINGS, CREDENTIAL_UNAVAILABLE, PROVIDER_REJECTED, PROVIDER_UNCONFIRMED and EMPTY_RESPONSE separately. IPC_FAILURE covers unrecognized transport or decoding errors. Never display raw error objects.
