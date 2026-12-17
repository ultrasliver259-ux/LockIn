# Automatic synchronization: feasibility and design

Status: **research and design only. Nothing in this document is implemented.** Export import (see ../README.md) is the supported path for the initial release.

Research date: 2026-12-16. Sources are listed at the end. Items marked _verify_ come from secondary sources or search summaries, or could not be confirmed from the primary page in this environment.

## 1. Findings per platform

|                                      | Google Classroom                                                                                                                                                                                                                                                                                                                                                                                   | Infinite Campus                                                                                                                                                                     | Jupiter Ed                                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Official API a student can authorize | **Yes.** Classroom REST API with per-user OAuth 2.0.                                                                                                                                                                                                                                                                                                                                               | **No.** The OneRoster 1.1/1.2 API is provisioned by a district administrator for vetted vendors. Gradebook endpoints require the Digital Learning Partner Program and a vendor key. | **None found.** Jupiter documents SIS file exchange and a Clever integration at district level. No public student API was found. |
| Read-only student scopes or data     | `classroom.courses.readonly`, `classroom.coursework.me.readonly`, `classroom.student-submissions.me.readonly` ("view your course work and grades"). `studentSubmissions.list` accepts `courseId`/`userId` = `me`, and students see only their own work. Grade categories are in `Course.gradebookSettings` (_verify_ the scope that returns it). The API does not expose the overall course grade. | District-wide roster and gradebook data, not per-student consent.                                                                                                                   | n/a                                                                                                                              |
| Who must approve                     | Google OAuth verification for a public app with sensitive scopes (_verify_ each scope's classification). The school's Google Workspace administrator, who controls third-party app access and may restrict users designated under 18 (_verify_ current policy).                                                                                                                                    | The district (credentials in Digital Learning Applications Configuration) and Infinite Campus partner status for grades.                                                            | The district or Jupiter.                                                                                                         |
| Recommended path                     | **Official API sync**, after approval (section 3).                                                                                                                                                                                                                                                                                                                                                 | **Export import only**, unless a district partnership is formed. An optional assisted-capture window is possible only with written district permission (section 4).                 | Same as Infinite Campus.                                                                                                         |

The Infinite Campus and Jupiter mobile apps use private, undocumented endpoints. LockIn will not call them, imitate them or reverse-engineer them.

## 2. Design constraints (unchanged)

- The webview CSP stays `connect-src 'self' ipc: http://ipc.localhost`. The webview never contacts a school host.
- School credentials and tokens live only in the Rust process and the OS credential store (the `keyring` crate already used for provider keys). They are never returned over IPC.
- Sync is read-only. It requests read-only scopes, never writes, and never submits work.
- Revoked or expired authorization stops sync and asks the student to reconnect. It never retries a login automatically.
- Sync output goes through the same parsers and validators as manual imports.

## 3. Official API sync (Google Classroom first)

```
UI (webview)                         Rust (Tauri)                             Google
-------------                        ------------                             ------
sync_connect {provider} ─────────▶  PKCE + state, loopback 127.0.0.1:<rand>
                                     open system browser  ──────────────────▶ consent (student signs in, MFA as normal)
                                     ◀── code on loopback; exchange; refresh token → keychain
sync_fetch {provider} ───────────▶  access token in memory; GET courses, courseWork,
                                     studentSubmissions(userId=me), gradebookSettings
◀── {text: lockin.gclassroom-api.v1 bundle, retrievedAt}   (no tokens, no names, no emails)
googleClassroom.analyze(text) → preview → desktop.importFile(new File([text]), googleClassroom)
```

Why this extends the current design without a rewrite:

- The bundle that `googleClassroom` already parses (`kind: "lockin.gclassroom-api.v1"`) is exactly what the Rust fetcher would return. The parser is tested against the documented API field names now.
- `desktop.importFile` takes a `File`, so the UI can wrap the returned text. The same validation, source prefix check and atomic save apply.
- Course IDs use Classroom's native IDs (`gclassroom:<courseId>`), so a scheduled refresh replaces earlier imports rather than duplicating them.

Proposed commands, owned by Astra (filed as an issue):

| Command                      | Result                                                                                                     |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `sync_providers`             | Available providers and whether each is enabled by build configuration                                     |
| `sync_connect {provider}`    | Interactive OAuth via the system browser and loopback with PKCE. Stores the refresh token in the keychain. |
| `sync_status {provider}`     | `{connected, lastSuccess, lastError, reauthRequired}`, with no account identifiers beyond a masked hint    |
| `sync_fetch {provider}`      | `{text, retrievedAt}`: the parser input. Fixed host allowlist, redirects disabled, 5 MiB cap               |
| `sync_disconnect {provider}` | Revokes at the provider, deletes keychain entries and clears status                                        |

Backend prerequisites: capability gating so only the `main` window can call commands, a per-source atomic replace (to drop courses the student is no longer enrolled in), sync metadata storage, and persisted import timestamps and attendance.

Scheduling: off by default. When the student enables it, sync runs while the app is open, at most hourly, with exponential backoff on 429 and 5xx. A 401 or `invalid_grant` stops sync and shows a reconnect prompt.

Approvals required before shipping: Daniel's architecture approval, a Google Cloud project owned by the maintainer, OAuth consent-screen verification for the chosen scopes, and documentation for school administrators on allowlisting the app.

## 4. Isolated authenticated browser window (optional, restricted)

Only for platforms with no official API, only with written permission from the student's district, and only where the platform's terms allow it.

- **Student-initiated capture, not automation.** The student opens a dedicated window, signs in manually (MFA works normally, because a person signs in), navigates to their own grades page and clicks **Capture this page**. LockIn reads the rendered HTML once and passes it to the same HTML parser. LockIn does not script navigation, schedule runs, fill forms or solve CAPTCHAs.
- **Isolation.** A separate Tauri window (label `school-capture`) with its own persistent data directory under the OS app-local directory, never in the repository. It has no Tauri capabilities and no IPC for remote origins, and no LockIn script is injected into it. Navigation is restricted to the district host the student configured.
- **Capture mechanism.** Rust reads the DOM through the native webview handle: WebView2 `ExecuteScript`, which works on Windows x64 and ARM64, or WKWebView `evaluateJavaScript` on macOS. The result never passes through the page's own JavaScript context. This needs platform-specific code (_verify_ on WebView2 ARM64 before committing to it).
- **Sessions.** Cookies stay in that profile only. "Forget school session" deletes the profile directory. An expired session shows the login page. The parser finds no grade tables, returns `NO_COURSES`, and the UI tells the student to sign in again.
- **Recommendation.** Defer. A normal browser's "Save page as" followed by import gives the same data with no stored session and no extra attack surface. Revisit only if a district asks for it.

## 5. Rejected approaches

- Running school requests from the webview: the CSP and CORS block it, and it would put tokens in JavaScript.
- Storing school passwords, replaying sessions, or scraping on a schedule with stored credentials.
- Private mobile-app APIs, browser cookie extraction, or headless login automation.
- Teacher-level exports or OneRoster district feeds without a district agreement. These contain other students' records.

## Sources

- Google Classroom API: [authorization and scopes](https://developers.google.com/workspace/classroom/guides/auth), [grades guide](https://developers.google.com/workspace/classroom/guides/key-concepts/grades), [GradeCategory](https://developers.google.com/workspace/classroom/reference/rest/v1/GradeCategory), [studentSubmissions](https://developers.google.com/workspace/classroom/reference/rest/v1/courses.courseWork.studentSubmissions), [studentSubmissions.list](https://developers.google.com/workspace/classroom/reference/rest/v1/courses.courseWork.studentSubmissions/list)
- Google Takeout for Classroom: [Export your data from Google Classroom](https://support.google.com/edu/classroom/answer/10204459), [community Takeout viewer](https://github.com/psvenk/classroom-export-viewer)
- Infinite Campus: [OneRoster API](https://kb.infinitecampus.com/help/oneroster-api), [OneRoster prerequisites](https://kb.infinitecampus.com/help/oneroster-prerequisites), [grade book endpoints](https://kb.infinitecampus.com/help/connecting-to-oneroster-grade-book-endpoints), [Grades (Student Information)](https://kb.infinitecampus.com/help/grades)
- Jupiter: [integration page](https://jupitered.com/integrate.php), [school guide to viewing grades](https://www.lmsvschools.org/steamacademy/wp-content/uploads/sites/20/2023/10/Jupiter-Ed-Current-Grades.pdf)
- [OneRoster 1.2](https://www.imsglobal.org/spec/oneroster/v1p2)
