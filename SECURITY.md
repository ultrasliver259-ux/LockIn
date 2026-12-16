# Security and privacy

Report vulnerabilities privately to Daniel using GitHub private vulnerability reporting when available. Include a minimal synthetic reproduction. Do not post sensitive information in issues or logs.

- Keep secrets and real school data out of Git, screenshots, test traces and diagnostics. Treat local SQLite files and backups as sensitive. They are unencrypted and depend on OS account protection.
- Store provider secrets only through setKey. Rust uses Windows Credential Manager, macOS Keychain or the Linux kernel keyring, which may expire at logout. There is no key retrieval command or plaintext fallback. Each custom URL has a separate credential. Confirm endpoint ownership before sending any text or key. Redirects are disabled.
- Require explicit consent before cloud requests. Send only the minimum student-approved text. Render responses as untrusted plain text. The assessment flag and system instructions cannot reliably detect misleading prompts or enforce provider behavior.
- Budget checks use client-specified rates and limits. They cannot guarantee actual billing, account for hidden provider costs or prevent a modified client from raising the limit. Set provider-side quotas. Verify uncertain calls against provider records. Release a pending reservation only after confirming it was unbilled. The two-minute delay exceeds the request timeout. The local settings database stores custom endpoint URLs, so never include secrets in paths.
- Use only authorized read-only school access. Stop on revoked authorization. Never bypass access controls, automate submissions or persist browser state in this repository.
