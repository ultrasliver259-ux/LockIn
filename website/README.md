# LockIn website

The public site for LockIn: a landing page, an interactive demo with fictional
academic data, a bug-report and feature-request portal, and an alpha status page.

This folder is a plain static site — HTML, CSS and a few small scripts, no build
step and no dependencies. It does not import or change the desktop app, and the
app does not import it.

**Status: draft for the maintainer's review.** Nothing here is deployed.

## Pages

| File          | Purpose                                                                                                                                                         |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`  | Landing page: what LockIn does, how it stays local, feature status, screenshots, next steps.                                                                    |
| `demo.html`   | Interactive demo. Three fictional courses, a what-if score per open assignment, live course percent, GPA scenarios, priority queue and study plan.              |
| `portal.html` | Bug-report and feature-request forms. The report is assembled in the page, previewed, then opened as a public GitHub issue (or copied as Markdown).             |
| `alpha.html`  | Alpha status: what works, what is a preview, known limitations, the open security investigation, no-download policy, how to run from source, platform coverage. |

## Viewing it

Any static file server works. With the repository's own dev server running:

```sh
npm run dev
# then open http://localhost:5173/website/
```

Or serve this folder on its own:

```sh
npx serve website
```

## Keeping it consistent with the app

- The design tokens in `assets/site.css` (`--bg`, `--surface`, `--ink`,
  `--accent`, the serif and sans stacks, `--motion`) are copied from
  `src/style.css`. When a token changes in the app, change it here too.
- Component patterns follow the app: `.panel`, `.button.primary`, `.pill`,
  `.dot`, `.meter`, `.banner`, `.alert`, `.checklist`, uppercase `.kicker`
  labels, and a dot-plus-word status.
- The two typefaces are vendored from the `@fontsource-variable` packages the app
  already depends on (Source Sans 3 and Source Serif 4, latin subset). They are
  licensed under the SIL Open Font License; the text is in
  `assets/fonts/OFL.txt`.
- Screenshots are the committed images in `docs/frontend/screenshots/`. They show
  the built-in fictional sample desk.

## What the site does not do

- No analytics, no cookies, no tracking pixels, no third-party scripts or fonts.
  `localStorage` holds one key, `lockin.site.theme`, for the appearance choice.
- No download links. Installer generation is disabled and build artifacts must
  not be distributed while the security investigation is open.
- No invented testimonials, user counts or benchmarks. Status claims mirror
  `README.md`, `ROADMAP.md`, `docs/frontend/UI.md` and `SECURITY.md`.
- The demo's grading, GPA, queue and planner rules are a small copy of the
  documented rules in `packages/core`. If a rule changes there, update
  `assets/demo.js`.

## Reviewing

`COORDINATING.md` is the project's coordination record; this work is listed
there. Before publishing, the maintainer decides where the site is hosted and
whether it should replace or sit beside the repository's existing docs.
