# LockIn ownership

## Roles

- **Claude Opus** leads implementation across the desktop frontend, Rust backend, shared contracts, CI and school integrations. The desktop frontend handoff takes effect after Cursor's existing diagnostic implementation is recovered and independently reviewed in [PR #37](https://github.com/ultrasliver259-ux/LockIn/pull/37), with Daniel's approval.
- **Astra** leads architecture, independent code review, security review and regression verification. Verify relevant CI and build provenance and report merge recommendations to Daniel.
- **Daniel** sets project direction, approves architectural and shared-contract changes, owns live testing and gives final approval for merges and public binary releases.

Base44 and website development are paused until Daniel resumes them. Prioritize Tutor functionality, security and Alpha 0.1.0 stabilization. Keep changes scoped to those priorities and coordinate shared-contract changes with Daniel before breaking compatibility.

## Review and coordination

Use feature branches and pull requests. Every PR needs review by someone independent of its implementation and Daniel's final merge approval. Never push directly to `main` or approve or merge your own PR. Public binary releases require Daniel's explicit approval.

Use GitHub Discussions for team coordination and PR comments for change-specific reviews. Use the relevant issue or PR if Discussions access is unavailable. Record decisions and outstanding verification where the team can find them.

## Security and privacy

Follow [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Keep provider secrets out of application state and browser storage. Never commit student data, cookies, credentials, browser profiles or traces.

School access must be read-only and currently authorized. Keep offline export parsers in `packages/integrations` and test them with synthetic fixtures. AI features may tutor, offer practice and review student work. Exclude active assessments.
