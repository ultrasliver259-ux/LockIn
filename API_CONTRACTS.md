# Foundation contracts v1

## School data

Implement SchoolReader from packages/integrations/index.ts. Expose a stable source name and readAuthorizedCourses(signal). Check authorization on each read, respect cancellation, and reject failed reads without emitting partial data. Return only normalized courses. Use source-prefixed opaque course IDs and unique assignment IDs within each course. Never pass credentials or HTML to the UI.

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
| ask(request) | ask {request} | plain text |

Route.provider is openai, anthropic, gemini, xai, openrouter, ollama or custom. Only custom requires endpoint, the full HTTPS chat completions URL without query, fragment or embedded credentials. Ollama listens on 127.0.0.1 port 11434 and requires no key.

TutorRequest includes route, model, mode (tutor, practice or review), text (up to 8000 UTF-8 bytes), active_assessment, limit_micros and micros_per_token. Block uncertain assessment status in the UI. True is rejected by Rust. Use safe integers and a conservative rate rounded up to the higher input/output price in millionths of a US dollar per token. Only Ollama allows zero. Limit is a caller-supplied lifetime ceiling across all routes, in the same currency units.

Each paid call reserves serialized request bytes plus 1024 units at that rate before dispatch. Responses request at most 512 output tokens. Reported total tokens replace the estimate on success. Missing usage, failures and interruptions leave a reservation visible in unconfirmed. See SECURITY.md before enabling paid calls.
