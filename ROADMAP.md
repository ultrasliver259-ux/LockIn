# Foundation limits and next steps

1. Daniel should confirm grading thresholds, priority weights, late-work policies and school-specific exceptions. Recovery currently models one score at a time. Large queues recompute grades per item.
2. Grok Build can replace the demo with course editing, empty states, consent, model and rate settings, usage reporting and error recovery. The demo only reads saved courses and simulates a synthetic score.
3. Claude Opus can implement school-specific export parsers, format detection and fixture tests. No live school connector, login or background sync ships here.
4. Astra should add provider-specific prices for input, output, caching and reasoning, plus reconciliation of partially billed requests. Verify vendor compatibility and credential persistence on target systems. The router currently expects text-only nonstreaming replies with token usage.
5. Validate Windows x64 and ARM64 jobs, WebView2 startup, signed installers, accessibility and offline upgrades before release. Installer generation is disabled. CI builds executables only.
