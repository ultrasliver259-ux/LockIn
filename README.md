# LockIn

**Your academics. Your data. Your AI.**

[![Foundation CI](https://github.com/ultrasliver259-ux/LockIn/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ultrasliver259-ux/LockIn/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Development status](https://img.shields.io/badge/status-early%20development-orange)](ROADMAP.md)
[![GitHub issues](https://img.shields.io/github/issues/ultrasliver259-ux/LockIn)](https://github.com/ultrasliver259-ux/LockIn/issues)

LockIn is an open-source, local-first desktop application for academic productivity. Its goal is to help students stay on top of assignments, understand their grades, plan grade recovery, and study independently with optional AI tutoring — without requiring a LockIn-operated cloud backend.

> **Development status:** The desktop foundation and an academic interface are in the tree. LockIn is not a production-ready student application. The schools screen imports normalized JSON only. Offline Jupiter class Grades parsing and some Infinite Campus text parsing exist in `packages/integrations` and are not wired into that screen yet. A packaged installer is not provided.

## Features

| Feature                    | Current status                                                                                                                                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Study queue                | The assignments screen ranks pending and missing work by grade impact, missing status, and due date. Turned-in `submitted` work stays out of the grade and out of that queue.                                          |
| Weighted grade calculation | Implemented: supports weighted categories, missing and pending work, and extra credit. `submitted` work is excluded from the grade.                                                                                    |
| Grade recovery             | The gradebook projects hypothetical scores for a course. It does not write them until you confirm, and the sample desk is never saved.                                                                                 |
| GPA calculation            | Implemented in the engine: credit-weighted 0–4 GPA with default grading thresholds; AP/IB honors adjustments and school-specific scales are not yet supported.                                                         |
| Local course storage       | SQLite backend supports validated course snapshots, atomic saves, and deletion. The interface reads saved courses in the desktop app.                                                                                  |
| School data imports        | Normalized JSON import is available in the desktop app. Offline parsers for a Jupiter class Grades page and some Infinite Campus text live in `packages/integrations` and are not connected to the schools screen yet. |
| AI tutoring                | The tutor screen can send text you choose for hints, review, and practice. Live provider verification is still pending, and active assessments are refused.                                                            |
| AI settings and usage      | The providers screen stores keys through the desktop credential commands, edits the local rate and lifetime ceiling, and shows usage and unbilled reservations.                                                        |
| Native Windows builds      | x64 and ARM64 executables targeted by CI; installation and runtime validation remain pending.                                                                                                                          |

The first screen asks for a synthetic sample desk or an empty saved desk. The sample desk stays in this browser profile and is not written to the database. In the desktop app, saved courses, authorized JSON import, provider keys, and tutor requests go through `src/ipc.ts`. The browser preview explains those actions and does not call them.

See [the interface](docs/frontend/UI.md) and [backend dependencies](docs/frontend/BACKEND.md).

## Getting started

### Prerequisites

- Git
- Node.js 24 and npm
- Stable Rust and Cargo
- [Tauri 2 system prerequisites](https://v2.tauri.app/start/prerequisites/) for your operating system
- On Windows: matching Visual Studio C++ build tools, the native MSVC Rust toolchain, and WebView2

### Run from source

```sh
git clone https://github.com/ultrasliver259-ux/LockIn.git
cd LockIn
npm ci
```

Run the browser demo:

```sh
npm run dev
```

Run the native desktop application:

```sh
npm run tauri dev
```

Compile the desktop executable without generating an installer:

```sh
npm run tauri build -- --no-bundle
```

Use a native ARM64 or x64 toolchain matching your Windows device. Installer generation is currently disabled in the Tauri configuration.

## Platform compatibility

| Platform      | Foundation support                                                                    |
| ------------- | ------------------------------------------------------------------------------------- |
| Windows x64   | Automated native desktop build and Rust tests                                         |
| Windows ARM64 | Automated native desktop build and Rust tests                                         |
| Linux         | Browser demo, TypeScript checks, and backend tests without desktop dependencies in CI |
| macOS         | Not currently validated by the CI workflow                                            |

Passing CI demonstrates compilation and automated test coverage, not a guarantee of desktop startup or hardware compatibility. See the [Foundation workflow](.github/workflows/ci.yml) and the [latest runs](https://github.com/ultrasliver259-ux/LockIn/actions/workflows/ci.yml).

## AI providers

AI assistance is optional and intended for learning: explanations, original practice exercises, and feedback on a student's own work. LockIn is not designed to complete active assessments or submit schoolwork.

The foundation contains backend routes for the following providers. A route is not a claim that every model or live provider account has been tested.

| Provider      | Backend interface                         |
| ------------- | ----------------------------------------- |
| OpenAI        | Chat Completions                          |
| Anthropic     | Messages                                  |
| Google Gemini | OpenAI-compatible API                     |
| xAI           | OpenAI-compatible API                     |
| OpenRouter    | OpenAI-compatible API                     |
| Ollama        | Local OpenAI-compatible API               |
| Custom        | Explicit HTTPS OpenAI-compatible endpoint |

Ollama is the local inference option; it uses the loopback service on the user's own computer. No API key is needed for the local route. Model performance depends on the computer and the chosen model.

Optional cloud requests may incur provider charges. LockIn's local budget estimates are not a guarantee of actual billing; provider-side limits should be used where available. The foundation uses non-streaming text responses with reported token usage. The provider settings and tutoring interfaces are not yet exposed in the demo. ChatGPT subscription sign-in is not implemented.

## School integrations

The current architecture supports **student-selected, authorized file imports**, not live school account synchronization.

The foundation validates normalized course data before saving it locally. `packages/integrations` can read an offline Jupiter class Grades page and some Infinite Campus report text. The schools screen does not call those parsers yet. Automatic synchronization is not supported.

LockIn does not collect school credentials, bypass access controls, or automate schoolwork submissions.

## Architecture

LockIn separates academic calculations, the desktop interface, integrations, and native persistence.

```mermaid
flowchart TD
    UI["React + TypeScript interface"] --> Core["Academic engine · packages/core"]
    Exports["Authorized file exports"] --> Imports["Offline parser and validation"]
    Imports --> Core
    UI --> IPC["Tauri IPC"]
    Imports --> IPC
    IPC --> Rust["Rust desktop backend"]
    Rust --> DB["Local SQLite database"]
    Rust --> Vault["OS credential storage"]
    Rust --> AI["Optional AI provider"]
```

| Layer                  | Technology / responsibility                                         |
| ---------------------- | ------------------------------------------------------------------- |
| Desktop shell          | Tauri 2                                                             |
| Frontend               | React 19, TypeScript, Vite 7                                        |
| Academic engine        | Pure TypeScript in `packages/core`                                  |
| Integration interfaces | `packages/integrations`; offline parser contract                    |
| Native backend         | Rust, Tauri commands, reqwest                                       |
| Persistent storage     | SQLite via rusqlite; schema version 2                               |
| Credential storage     | OS-native keyring integration                                       |
| Automated verification | Node test runner, Playwright, Rust tests and Clippy, GitHub Actions |

See [ARCHITECTURE.md](ARCHITECTURE.md) and [API_CONTRACTS.md](API_CONTRACTS.md) for the detailed component boundaries and data contracts.

## Privacy and security

- Course records and settings are stored in the application's local SQLite database. The database and its backups are **not encrypted by LockIn**; protect them using your OS account and appropriate device security.
- Provider credentials use OS-native credential storage rather than browser storage or plaintext configuration files. There is no command to retrieve a stored key into the frontend.
- The Rust backend owns AI network requests. School records are not automatically attached to prompts; only explicitly supplied tutoring text is sent.
- The intended workflow requires consent before sending content to a cloud provider. Never include unnecessary identifying details or private school records.
- School data imports must be authorized and read-only.
- AI tutoring safeguards are intended to discourage misuse but cannot independently determine whether a prompt is part of an active assessment.

Never commit credentials, API keys, real student data, or authenticated browser state. Report vulnerabilities privately using the process in [SECURITY.md](SECURITY.md).

## Roadmap

- [x] Establish the Tauri desktop foundation and academic calculation engine.
- [x] Implement local storage, validation, and native desktop commands.
- [x] Implement AI provider routing, credential handling, and budget accounting.
- [x] Establish automated Linux, Windows x64, and Windows ARM64 checks.
- [x] Build the dashboard, assignments, gradebook, calendar, planner, import, tutoring, and settings screens. Course editing beyond score confirmation is still limited.
- [ ] Connect the school-specific export parsers to the import screen. Parser fixtures already cover part of Jupiter Ed and Infinite Campus.
- [ ] Expand grading rules, recovery scenarios, and academic planning.
- [ ] Verify live provider behavior, credential persistence, and desktop startup.
- [ ] Validate Windows installers, accessibility, and upgrades before a public release.

See [ROADMAP.md](ROADMAP.md) for current limitations and implementation priorities.

## Development and contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](AGENTS.md), and [SECURITY.md](SECURITY.md) before starting.

Run the frontend checks from the repository root:

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Run the Rust checks:

```sh
cd src-tauri
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
```

On hosts without Tauri desktop libraries, use `--no-default-features` for backend-only Rust tests and Clippy, as described in the contributing guide.

Work on a dedicated branch and open a pull request against `main`. Keep changes scoped, include test results and remaining limitations, and use synthetic fixtures rather than real student records. The maintainer reviews and merges contributions.

## License

LockIn is released under the [MIT License](LICENSE).

Maintained by [ultrasliver259-ux](https://github.com/ultrasliver259-ux) and contributors.
