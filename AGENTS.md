# LockIn ownership

Daniel sets project direction, does live testing, approves architectural changes and approves every merge and release. Use feature branches and PRs. Never push directly to main, merge your own changes or approve your own work.

- Claude leads implementation across the React UI under src (including src/ipc.ts and the import controller), src-tauri, packages/core and packages/integrations. Keep provider secrets in the Rust backend and out of application state and browser storage. Implement school integrations as offline ExportParser adapters in packages/integrations and test them using synthetic fixtures. Never write to a school service or read without current authorization.
- Astra owns architecture, independent code review, security review and regression verification. Changes to CI, shared contracts (src/ipc.ts, API_CONTRACTS.md, src-tauri/commands.rs and capabilities) or the security model need Astra's review before Daniel's approval.
- Every PR needs an independent review by an agent who did not write it, plus Daniel's approval. Claude's PRs are reviewed by Astra, and Astra's by Claude.

Cursor's frontend responsibilities transfer to Claude after Cursor's recovered diagnostic implementation (#37) has been reviewed. Base44 and website development are paused until Daniel resumes them.

Priorities are Tutor functionality, security and Alpha 0.1.0 stabilization. Do not expand features without Daniel's approval. Do not publish binaries or releases without Daniel's approval.

Discuss contract changes with Daniel before breaking compatibility. Follow CONTRIBUTING.md and SECURITY.md. Never check in student data, cookies, credentials, browser profiles or traces. AI features may tutor, offer practice and review student work. Exclude active assessments.
