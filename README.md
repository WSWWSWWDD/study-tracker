# Steady

A quiet, mobile-first study stopwatch. Weekly goals are **6 hours total**, including **3 hours of ACT**. Weeks run Monday–Sunday in the browser’s local timezone.

## Run

Requires Node.js 22 or newer. No package installation or external services are needed.

```sh
node server.mjs
```

Open port 3000. Set `PORT` to use another port. This serves the production app directly; there is no build step.

```sh
node --test
node --check public/app.mjs
node --check public/model.mjs
node --check server.mjs
```

## Behavior

- Start, pause, resume and finish a General or ACT stopwatch. Switching categories saves the previous session. The new session starts immediately if the stopwatch was running, or waits for you to resume if it was paused.
- Edit any saved session (category, duration, or date), trim/discard a timer left running too long, or manually log study time done without the app.
- ACT counts once toward total study and toward its own ACT goal.
- An unfinished running timer is saved as a timestamp. It continues across reloads, background tabs and phone sleep. Pause explicitly to stop counting.
- If a running timer is reopened after Steady was out of sight (closed, backgrounded or phone asleep) for an hour or more, Steady asks whether that time counts. “I was studying” keeps it; the other choice pauses the session at the moment Steady was last open.
- A quick double tap on Start/Pause counts as one tap.
- Paused gaps do not count. Sessions crossing a week or day boundary are allocated to the correct local day/week.
- Previous weeks remain available. Progress updates live, including the active session. The journal shows only the time spent in the week you’re viewing.
- Data is local to one browser and device using `localStorage`; there is no server-side study data or synchronization. Export downloads a JSON backup. Clearing browser data removes history. Private browsing may discard it.
- Focus view is a distraction-free view, **not a phone lock**. The help dialog explains iPhone Guided Access, controlled by iOS. The app cannot lock the phone, block apps or enable Guided Access automatically.

## Project

Built with browser-native HTML/CSS/JavaScript and Node’s HTTP server, without runtime dependencies. The server serves only the `public` directory. Use the same production start command for a Devin App deployment. No service worker is registered, to avoid conflicting with Devin preview routing.

## GitHub Pages

The `Verify and publish Steady` workflow tests changes and publishes `public/` on pushes to `main`. Enable **Settings → Pages → Source → GitHub Actions** once. All asset links are relative, so the app works beneath a repository path. Pull requests run checks without deploying. The Pages site is public; study data remains local to each visitor’s browser.
