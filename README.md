# Don't Forget

Share a WhatsApp message or voice note (English, Hindi or Hinglish) to this web app. It summarizes the message, decides whether it is a task, adds a due date and reminders, and sends a push notification when the task is due.

It is an installable web app (PWA) built with Next.js. On Android, once installed from Chrome, it appears in WhatsApp's Share list. On iPhone, Safari cannot receive shares, so use the **+ Add a message** button to paste text or upload a voice note.

## What is in this repo

| Path | What it does |
| --- | --- |
| `public/manifest.webmanifest` | Makes the site installable and registers it as a share target for text and audio |
| `public/sw.js` | Receives push reminders and handles the Done and Snooze buttons |
| `app/share-target/route.ts` | Receives what Android's share sheet sends, runs the AI, redirects to the review screen |
| `app/page.tsx` | Task list (Today, Upcoming, Notes, Done) and the paste/upload box |
| `app/draft/[id]/page.tsx` | Review screen: summary, task, due date, reminders, date-conflict question, keep/discard |
| `app/task/[id]/page.tsx` | Edit a task and its reminders |
| `app/settings/page.tsx`, `app/limit/page.tsx` | Reminder defaults and notifications; free-limit screen with a waitlist |
| `app/api/*` | Backend routes (process, draft, tasks, reminders, push, settings, waitlist, cron) |
| `lib/gemini.ts` | Sends text or audio to Gemini 2.5 Flash in one call and returns summary and tasks |
| `lib/normalize.ts`, `lib/time.ts`, `lib/reminders.ts` | Date logic, weekday-versus-date conflict check, default reminder times |
| `supabase/schema.sql` | Database tables |
| `tests/logic.test.ts` | 14 tests for the date and reminder logic (`npm test`) |

## Setup

### 1. Supabase (database)

1. Create a free project at supabase.com.
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql`, and run it.
3. Open **Project Settings > API** and copy the **Project URL** and the **service_role** key. Never put the service_role key in browser code.

### 2. Gemini API key

Create a key at https://aistudio.google.com/apikey.

### 3. Push keys

```bash
npm install
npm run gen-vapid
```

Copy the two printed lines. Also choose any long random string for `CRON_SECRET`.

### 4. Run locally

```bash
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open http://localhost:3000. Push notifications and the share target need HTTPS, so test those on the deployed site.

## Put it on GitHub

```bash
git init
git add .
git commit -m "WhatsApp message to task"
git branch -M main
git remote add origin https://github.com/YOUR-USER/YOUR-REPO.git
git push -u origin main
```

`.env.local` is in `.gitignore`, so your keys are not uploaded. Never commit real keys.

## Deploy on Vercel

1. In Vercel, **Add New > Project**, import the GitHub repo. The Next.js settings are detected automatically.
2. Under **Environment Variables**, add everything from `.env.example`:
   `GEMINI_API_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`. (`GEMINI_MODEL`, `FREE_MESSAGES` and `FREE_DAYS` are optional.)
3. Click **Deploy**. Your app is at `https://YOUR-PROJECT.vercel.app`.

If a deploy complains about function duration on the free plan, lower `maxDuration` from 60 to 30 in `app/share-target/route.ts`, `app/api/process/route.ts` and `app/api/cron/remind/route.ts`.

## Turn on reminders (scheduler)

Reminders are sent by `GET /api/cron/remind`, which must be called every minute. Vercel's free plan only runs scheduled jobs once a day, so use a free external scheduler such as cron-job.org:

- URL: `https://YOUR-PROJECT.vercel.app/api/cron/remind?key=YOUR_CRON_SECRET`
- Schedule: every 1 minute

Without this, tasks are saved but no reminders are sent.

## Test it

**Android (Chrome):** open your Vercel link, tap the menu, tap **Install app**. Open the app once, tap **Turn on reminders** and allow notifications. Then in WhatsApp, press and hold a text message, tap Forward or Share, and pick **Don't Forget**. Repeat with a voice note. Voice notes are the part to check first: confirm the app appears in the Share list for a voice note.

**iPhone (Safari):** open the link, tap Share, then **Add to Home Screen**. Open the app from the Home Screen, tap **Turn on reminders** (iOS 16.4 or later). Use **+ Add a message** to paste text or upload a saved voice note. Sharing from WhatsApp does not work on iPhone.

## Limits in this version

- No sign-in: each browser gets an anonymous id (cookie). Clearing cookies starts a new free trial.
- Free tier: 10 free messages (`FREE_MESSAGES`), no time limit unless you set `FREE_DAYS` above 0. An **Upgrade** link on the home screen opens a "paid plans coming soon" page with an email waitlist. Payments are not built.
- No sign-in yet, on purpose, so people can start using it right away. Reminder permission is asked when someone saves their first task.
- Time zone is read from the phone; default Asia/Kolkata.
- Voice notes are limited to about 4 MB (Vercel's request size limit), roughly 4 minutes.
- Check Gemini's current pricing and the Hinglish accuracy on about 50 real voice notes before a wide launch.
