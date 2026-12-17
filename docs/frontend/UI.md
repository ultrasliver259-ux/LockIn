# LockIn desktop UI

The interface is a Vite, React, and TypeScript app inside the Tauri window. In a browser it is a preview of the same screens. Desktop commands run only when Tauri reports that the page is inside the shell.

## First run

The setup screen offers two desks:

- **Use the sample desk** loads synthetic courses in this browser profile. Nothing is written to SQLite.
- **Start with an empty desk** shows the saved snapshot. In the desktop app that snapshot comes from the local database. In a browser the list stays empty and save actions explain that they belong to the desktop app.

Appearance, class colors, estimates, and the desk choice live in `localStorage` under `lockin.preferences.v1`. That store holds no API keys. Unknown fields, including anything named like a key, are dropped when preferences are read.

## Screens

| Screen        | What it shows                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Overview      | Current GPA, target GPA, today's work, missing work, upcoming assessments, open-work minutes, recent grade notes, and a daily briefing. |
| Assignments   | Priority queue, class filter, due dates, local time estimates, extra credit, makeup work, and a details drawer.                         |
| Gradebook     | Weighted categories, scores, hypothetical sliders, the score required for a target percent, and semester GPA projections.               |
| Calendar      | Month grid of due dates.                                                                                                                |
| Study planner | Session-sized blocks that fit a local minute budget.                                                                                    |
| Analytics     | GPA scenarios and per-course percent.                                                                                                   |
| Tutor         | Class threads, provider and model fields, practice, flashcards, and a usage pill. A connected ChatGPT account is a separate provider.   |
| Notices       | Local reminders derived from the courses on screen. These are not push notifications.                                                   |
| Schools       | Source cards, file import, preview, validation, duplicate ids, and a locally noted import time.                                         |
| Providers     | The seven routes, masked keys, presence checks, a billed connection probe, lifetime ceiling, rate, and usage.                           |
| Settings      | Theme, accent, motion, density, navigation, target GPA, and class colors.                                                               |
| Privacy       | What stays in the browser, what the desktop app stores, and how to forget session memory.                                               |

## Keyboard

| Shortcut             | Action                                                        |
| -------------------- | ------------------------------------------------------------- |
| Ctrl or Cmd K        | Open the command palette.                                     |
| Ctrl or Cmd B        | Collapse or expand the navigation.                            |
| `g` then a letter    | Jump to a screen. The letters are in the navigation tooltips. |
| `?`                  | Show the shortcut list.                                       |
| Escape               | Close a dialog or the palette.                                |
| Arrow keys and Enter | Move through palette results.                                 |

The skip link moves focus to the page heading.

## Appearance

Light and dark themes use warm paper and warm charcoal surfaces. The accent choices are teal, copper, blue, plum, olive, and brick, plus a custom color. Class colors are separate from the accent and are stored only as preferences.

Motion is 160ms by default. `Reduce motion` and the system `prefers-reduced-motion` setting set the motion token to 0ms. `Allow motion` keeps the short transitions even when the system asks for less motion. Focus rings use the ink color. Status is a dot plus a word.

## What is verified

Inside the desktop app, these actions call the existing client in `src/ipc.ts`:

- Load, replace, and delete course snapshots.
- Import an authorized normalized JSON file through `importExport`.
- Store or remove a provider key. The page can ask whether a key is present. It cannot read the key back.
- Save the lifetime microdollar ceiling and the per-token rate, then send a tutor request that omits those fields so the saved settings apply.
- Read cumulative usage and release an old reservation after you confirm it was not billed.

The Algebra II sample still projects `51%` to `91.0%` when Graphing lines receives full credit. That projection uses `grade` from `@lockin/core`.

## What is a preview

- The sample desk, including every name, score, and date on it.
- Class colors, completion estimates, planner session length, and the monthly spending reminder. The reminder is not enforced. The enforced control is the lifetime ceiling, and that ceiling is global across providers.
- Tutor threads, flashcards, and text attachments. They last for the page session.
- Grade notes. The database replaces a course snapshot, so the page can only compare snapshots it has seen. Optional notes stay in preferences when "Remember grade notes" is on.
- Import timestamps. They are the time this app noted a successful import, not a database audit log.
- Example model names for API-key and Ollama routes. The ChatGPT Account provider uses the models reported for the connected account.
- Connection testing. The button sends one short tutor request and spends the lifetime budget. There is no separate free connectivity check.
- Sign in with ChatGPT is in the OpenAI provider panel. The desktop flow asks for age eligibility and plan consent, then opens the system browser. Use the panel to check model availability and disconnect. Tutor can send on that account only while it is connected. Plan limits stay on the account route. Live account replies still need a desktop check.
- Google Classroom, Infinite Campus, and Jupiter Ed imports, and any automatic school sync. Those controls stay disabled until a parser is registered and verified.

## Tests

```sh
npm run lint
npm test
npm run build
npm run e2e
```

Set `CHROMIUM_PATH` when Playwright should use an installed Chrome or Chromium. Unit tests cover grading projections, provider validation, preference normalization, the import preview rules, tutor text limits, and accent contrast. Playwright covers the sample projection, navigation, assignment filters, the unavailable school sync, the ChatGPT panel, tutor gating, mocked ChatGPT account streaming, reduced motion, and serious accessibility violations on the main screens.
