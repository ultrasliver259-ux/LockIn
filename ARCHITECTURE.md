# Local desktop architecture

The root npm workspace hosts Vite and React. The core workspace exports pure TypeScript calculations for both the web demo and desktop UI. The school workspace depends only on core types. The Astra-owned desktop.importFile controller reads a user-selected export, invokes an offline parser and validates its source and courses before calling desktop.save. The UI reloads desktop.list after success. Adapters need no SQLite or Tauri access.

The Tauri process owns all durable writes and AI traffic. Commands in src-tauri/src/main.rs delegate to the independently testable library. SQLite lives in the OS app-local directory as lockin.sqlite. A mutex serializes access to one connection. No database lock spans network I/O.

Schema v3 stores one validated JSON snapshot per course to match whole-course refreshes. An import transaction replaces supplied IDs and leaves unrelated courses intact. The additive v1 upgrade adds a global budget and per-route model rates. Newer schema versions fail closed. Add transactional migrations before changing the snapshot format. Usage rows record provider, model, timestamp, estimated microdollars and optional token count. A null count denotes a pending or uncertain request.

Rust resolves fixed endpoints or an explicit HTTPS custom URL. Anthropic uses Messages. Other routes use OpenAI-compatible chat APIs, including Gemini and loopback Ollama. A single request never falls back to another provider. Only explicit tutor input is sent. No course data is automatically attached.

## Command isolation and import consistency

The build manifest in src-tauri/commands.rs generates allow permissions. Only main-local is loaded. It names one local webview, with no remote allowlist. A runtime check requires both its window and webview labels to be main. Register new commands in the manifest, handler and capability together. The permission test checks the effective configuration before packaging.

SQLite enables foreign keys on open. An immediate transaction checks the version, applies the baseline through v2 as needed, then creates v3 provenance and attendance tables. A failed migration rolls back schema and user_version together. v3 retains the course JSON layout. Opening the upgraded database with older binaries is unsupported.

The write transaction deletes stale IDs using a literal case-sensitive prefix and a bound JSON list of retained IDs. Normal upserts update rows in place to preserve linked data. Foreign keys remove linked metadata for deleted courses. Attendance has no platform event ID, so exact duplicate records collapse and changed labels can coexist until a full replacement. The UI must establish completeness before replacing a source. There is no automatic sync or undo.

See [API contracts](API_CONTRACTS.md) and [provider decisions](PROVIDER_REVIEW.md).
