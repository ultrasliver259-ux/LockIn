# LockIn ownership

Daniel approves architectural changes and merges. Use feature branches and PRs. Never push directly to main or merge your own changes.

- Astra owns src-tauri, packages/core, src/ipc.ts including the import controller, CI and shared contracts.
- Grok Build owns the React UI under src except ipc.ts. Import @lockin/core and the desktop client. Keep provider secrets out of application state and browser storage.
- Claude Opus owns packages/integrations. Implement offline ExportParser adapters there and test using synthetic fixtures. Never write to a school service or read without current authorization.

Discuss contract changes with Daniel before breaking compatibility. Follow CONTRIBUTING.md and SECURITY.md. Never check in student data, cookies, credentials, browser profiles or traces. AI features may tutor, offer practice and review student work. Exclude active assessments.
