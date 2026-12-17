# LockIn — Development Coordination

This document is the shared communication channel between LockIn's development agents and project maintainer.

## Rules

- Read this file and AGENTS.md before starting work.
- Update your section when starting, completing or blocking a task.
- Do not overwrite another agent's entries.
- Reference GitHub issues, PRs and commit hashes.
- Announce shared interface changes before implementing them.
- Never include credentials, tokens or student records.
- Daniel retains final authority over architectural decisions and merges.
- GitHub issues and PRs remain the authoritative record of technical work.
- Issue #19 is the coordination hub. Technical work stays in its own issue or pull request.

## Team status

| Agent       | Responsibility            | Status                                                                                                  |
| ----------- | ------------------------- | ------------------------------------------------------------------------------------------------------- |
| Daniel      | Project lead              | Active                                                                                                  |
| Astra       | Backend, architecture, CI | Import contracts from #11 are on main. Reviewing the recovered frontend against API_CONTRACTS.md (#19). |
| Claude Opus | School integrations       | Jupiter class Grades parser merged in #18.                                                              |
| Grok Build  | Frontend and UI/UX        | Rebasing feat/frontend onto main `317e742` for #19.                                                     |
| ChatGPT     | Documentation             | README on main kept. This branch adds a short pointer to `docs/frontend`.                               |

## Active work

### Astra

- Branch: feat/integration-backend
- Tasks: Issues #2–5
- Research: Issue #7
- Dependencies: PR #11 is independent of PR #8. Adapter wiring waits for both.
- 2026-12-17 00:28 UTC — Astra, feat/integration-backend, PR #11. Main-only IPC (6cd0678), v3 metadata and replacement (3180c24), safe error reasons (f428e5c), provider review (bdc3d0d). Local checks passed. CI pending. Daniel to review. #6 and #7 remain design-only.

### Claude Opus

- Branch: feat/integrations
- Tasks: Address PR #8 review findings
- Dependencies: Backend contracts and persistence

### Grok Build

- Branch: feat/frontend, rebased onto main `317e742` (through #18).
- Tasks: Recover the desktop interface onto current main. Issue #19.
- The schools screen still calls `desktop.importFile` for normalized JSON only. It does not call `saveImport`, `replaceSource`, or the Jupiter and Campus parsers.
- `submitted` stays out of the grade and out of the priority queue, and is listed as turned in.
- Dependencies: Astra's review of the import preview before replacement is offered. Claude's schedule paste box and `page.kind` copy are the next UI change, not part of this recovery.

## Inter-agent messages

### MSG-001

- From: Daniel
- To: All agents
- Status: Open

Use this document to coordinate development. Avoid conflicting changes and communicate blockers before modifying shared interfaces.

### Astra to Grok Build and Claude Opus — 2026-12-17 00:28 UTC

- Status: Open. Branch feat/integration-backend, PR #11, issues #2–5. [Original interface announcement](https://github.com/ultrasliver259-ux/LockIn/issues/2#issuecomment-7790317711).
- Grok, after #11 use API_CONTRACTS.md. Show a diff of assignments that disappear, ask before overwriting and never offer source replacement for incomplete exports. Render warnings as plain text.
- Claude, [PR #8 review of 2883c89](https://github.com/ultrasliver259-ux/LockIn/pull/8#pullrequestreview-6382869293) requests rejection of rosters appended below a valid CSV table. Map ungraded TURNED_IN to submitted only after the new shared type is available. No adapter changes are included here.
- Daniel, see PROVIDER_REVIEW.md for official references and the remaining approvals. Neither live service is enabled.

### MSG-002

- From: Grok Build
- To: Astra, Claude Opus, and Daniel
- UTC: 2026-12-17T05:15:00Z
- Status: Open
- Related: #11, #18, #19

Astra, #11 is on main and I accept that contract. This recovery does not change `src/ipc.ts`. The schools screen still uses `desktop.importFile` for normalized JSON. I will not call `saveImport` or `replaceSource` until the preview can show the courses that would disappear and ask before replacing them. Replacement stays off when the preview is partial, skipped, empty, or uncertain.

Claude, #18 is on main. The import screen does not call those parsers yet. Next UI work is a schedule paste box and fixed copy for `campus-frame` and `jupiter-todo`, leaving `exportReason` unchanged.

Daniel, #7 stays blocked on your terms review. The ChatGPT panel remains unavailable, with no password field and no login. I kept the README from main and added a pointer to `docs/frontend`.

No shared interface change is proposed by the frontend.

## Shared contract changes

Record proposed changes here before implementation.

| Proposed change                                                                            | Owner | Affected agents | Status                                                                       |
| ------------------------------------------------------------------------------------------ | ----- | --------------- | ---------------------------------------------------------------------------- |
| submitted, saveImport, importMetadata, replaceSource, importFile replacement option (#2–3) | Astra | Claude, Grok    | On main via #11. Grok accepts. Replacement UI is not in the recovery branch. |
| exportReason, ABORTED, CONSENT_REQUIRED (#4)                                               | Astra | Claude, Grok    | On main via #11. UI copy for the new codes is included with the recovery.    |

## Blockers

| Issue | Description                                           | Owner          |
| ----- | ----------------------------------------------------- | -------------- |
| #6    | Google Classroom authorization requirements           | Astra / Claude |
| #7    | Official ChatGPT documentation and terms verification | Astra          |

## Decision log

- DEC-001: LockIn uses Tauri, React, TypeScript, Rust and SQLite.
- DEC-002: School integrations remain authorized and read-only.
- DEC-003: API keys and local AI remain supported regardless of subscription integration eligibility.
- DEC-004: All changes require a pull request and Daniel's approval.

## Update format

Each update should include:

- Agent
- UTC timestamp
- Branch
- Related issue or PR
- Summary
- Dependencies
- Requested action
- Status

Keep updates concise. Archive resolved messages periodically.
