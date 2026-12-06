# Personal Workspace PWA

A modern, offline-first **Personal Workspace** Progressive Web App (PWA) hosted on **GitHub Pages** and backed by a **Google Apps Script** API managed via **clasp**.

## Features

- **Overview Dashboard**: Live clock, daily greeting, quick-capture task input, Bento KPI summary, pinned notes, habits, upcoming Calendar events, and Gmail digest.
- **Tasks & Kanban**: Switch between 3-column Kanban (`To Do`, `In Progress`, `Done`) and List view, with priorities, categories, due dates, and search.
- **Markdown Notes**: Clean note cards with color accents, pinning, and safe Markdown rendering.
- **Bookmarks Vault**: Categorized quick-launch cards with host badges and pinning.
- **Focus Timer & Habit Tracker**: Pomodoro timer (`25m` / `5m` / `15m`) with chime + session logging and a 7-day interactive habit grid.
- **Google Hub**: Read-only Google Calendar (7-day upcoming schedule) and Gmail Inbox digest.
- **Offline Queue & PWA**: Installable standalone app with service worker caching and automatic offline mutation sync (`syncBatch`).

## Architecture

- `pwa/`: Static ES Module PWA deployed automatically to GitHub Pages via `.github/workflows/deploy-pages.yml`.
- `gas/`: Google Apps Script Web App (`doGet` / `doPost`) that auto-provisions a `Personal Workspace DB` Google Spreadsheet (`Tasks`, `Notes`, `Bookmarks`, `Habits`, `FocusLogs`) and fetches Calendar & Gmail summaries.
- `tests/`: Automated Node test suite (`npm test`).

## Setup & Deployment

1. **Configure Apps Script secret** (never commit `gas/Secrets.gs`):
   ```sh
   cp gas/Secrets.gs.example gas/Secrets.gs
   # Edit gas/Secrets.gs to return your secret Workspace Access Key
   ```
2. **Push & Deploy with `clasp`**:
   ```sh
   npm run gas:push
   npm run gas:deploy
   ```
3. **Connect the PWA**:
   - Open your GitHub Pages URL -> **Settings & Sync**.
   - Paste your Apps Script Web App `/exec` URL and Workspace Access Key, then click **Test & Sync Connection**.

## Local Development & Tests

```sh
npm test
npm run dev
```
