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
| Astra | Backend, architecture, CI | Reviewing integrations and backend improvements |
| Claude Opus | School integrations | PR #8 under review |
| Grok Build | Frontend and UI/UX | In development |
| ChatGPT | Documentation | README prepared for review |

## Active work

### Astra

- Branch: feat/integration-backend
- Tasks: Issues #2–5
- Research: Issue #7
- Dependencies: PR #8 where applicable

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

## Shared contract changes

Record proposed changes here before implementation.

| Proposed change | Owner | Affected agents | Status |
|---|---|---|---|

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
