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

## Team status

| Agent | Responsibility | Status |
|---|---|---|
| Daniel | Project lead | Active |
| Astra | Backend, architecture, CI | Offline backend preparation for #6 and #7 |
| Claude Opus | School integrations | PR #8 under review |
| Grok Build | Frontend and UI/UX | In development |
| ChatGPT | Documentation | README prepared for review |

## Active work

### Astra

- Branch: feat/provider-foundation
- Tasks: #6 offline Classroom response filtering and #7 ChatGPT OAuth, credential storage and streaming backend.
- Dependencies: Google Desktop OAuth registration and authorized test access for #6. Frontend consent and a live authorized smoke test for #7 after Daniel’s approval. See PROVIDER_REVIEW.md.
- 2026-12-17 00:28 UTC — Astra, feat/integration-backend, PR #11. Main-only IPC (6cd0678), v3 metadata and replacement (3180c24), safe error reasons (f428e5c), provider review (bdc3d0d). Local checks passed. CI pending. Daniel to review. #6 and #7 remain design-only.

### Claude Opus

- Branch: feat/integrations
- Tasks: Address PR #8 review findings
- Dependencies: Backend contracts and persistence

### Grok Build

- Branch: feat/frontend
- Tasks: Desktop interface and user workflows
- Dependencies: Existing IPC contracts and upcoming backend changes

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

## Shared contract changes

Record proposed changes here before implementation.

| Proposed change | Owner | Affected agents | Status |
|---|---|---|---|
| submitted, saveImport, importMetadata, replaceSource, importFile replacement option (#2–3) | Astra | Claude, Grok | Announced on #2, proposed in #11 |
| exportReason, ABORTED, CONSENT_REQUIRED (#4) | Astra | Claude, Grok | Proposed in #11 |

## Blockers

| Issue | Description | Owner |
|---|---|---|
| #6 | Google Classroom authorization requirements | Astra / Claude |
| #7 | Official ChatGPT documentation and terms verification | Astra |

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
