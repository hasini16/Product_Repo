# Rebound

**Turns a JEE/NEET aspirant's mock-test mistakes into a daily re-attempt plan that wins the marks back.**

## The problem

A mock gives an aspirant a score and a rank. It does not say how many of the lost marks needed more study, and how many went to a misread question, an arithmetic slip or a bad guess. Those two need opposite responses. Students usually respond to both by taking another mock.

## What it does

1. **Diagnose.** Take a mini mock, or log a paper one with photos. For each lost question, Rebound suggests a reason from the option chosen and the time spent. The student confirms or changes it in one tap.
2. **See what was in reach.** "You scored 15. 5 more marks were in reach without learning anything new."
3. **Re-attempt.** Each mistake comes back at growing gaps (1, 3, then 7 days). In-app questions alternate with a *twin*: same concept, different values, shuffled options.
4. **Win it back.** Four on-time correct answers in a row mark a mistake as fixed. A mentor or parent can follow along through a private, revocable link.

**To try it:** open the app and choose **Try the live demo**. There is no sign-up. Every visitor gets a separate sandbox with three weeks of sample data.

## Product decisions

| Decision | Why |
|---|---|
| The student confirms every diagnosis | The suggestion is a guess. A wrong label that can't be changed would cost trust. |
| A bad guess counts as 1 mark in reach, not 5 | Skipping would only have saved the negative mark. Counting 5 would flatter the number. |
| Concept gaps first return the next day, slips the same day | A concept gap needs study first. A slip needs an immediate clean attempt. |
| Practising ahead never advances a mistake | Recall before the gap has passed shows little about retention. |
| Twin questions | Repeating the same question tests memory of the option letter. |
| Days roll over at midnight IST | Both exams are Indian; UTC days would break streaks at 5:30 am. |

## How it is built

One Node service (Express 5, TypeScript run natively) serves a React client and a JSON API, backed by Postgres.

```
shared/   types and rules used by both sides
server/   engine.ts (pure logic) · app.ts (API) · db.ts · auth.ts · demo.ts · content/ (question bank)
web/      React client
tests/    unit, answer-key and API tests (in-process Postgres)
e2e/      browser tests of the production build, desktop and mobile
```

- Grading happens on the server; answers never reach the browser before submission.
- Passwords are hashed with scrypt. Sessions are HTTP-only cookies, stored hashed.
- Submissions and re-attempts are safe against double clicks and second tabs.
- All tables live in a `rebound` schema, so the database can be shared with other projects.

## Run it

Needs Node 22.18 or newer.

```bash
npm ci
npm run build
MEMORY_DB=1 npm start     # no database needed; data is lost on exit
```

In PowerShell, use `$env:MEMORY_DB=1; npm start`. For a real database, copy `.env.example` to `.env`, set `DATABASE_URL` and run `npm start`. Tables are created on first boot.

## Test it

```bash
npm run check                             # types, unit and API tests, build
npx playwright install chromium           # once
npm run test:e2e                          # browser tests
BASE_URL=https://your-app.onrender.com npm run test:e2e   # the same tests against a deployment
```

On Windows, if Vitest reports that it "failed to find the runner", reopen the folder with a capital drive letter (`cd C:\...`).

## Deploy to Render

1. Render → **New → Blueprint** → choose this repository.
2. Paste the Postgres connection string when asked for `DATABASE_URL`.
3. Apply. The service is healthy when `/healthz` returns `{"ok":true}`.

To set up a Web Service by hand: build `npm ci --include=dev && npm run build`, start `npm start`, health check path `/healthz`, and environment variables `NODE_ENV=production`, `NODE_VERSION=22` and `DATABASE_URL`.

The free plan sleeps after 15 idle minutes, so the first visit can take about a minute.

## Known limits

- The bank has 24 questions, each with a twin. They were written for this demo and need expert review before real use.
- The reason suggestion is rule-based and has not been validated with students.
- There is no email, so no password reset and no reminders.
