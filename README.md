# NeonBytes business dashboard

Vue 3 + Vite frontend, Express 5 backend, and MongoDB. Built using the supplied NeonBytes Google Form responses and the reference dashboard's light, orange, and teal styling.

## চালু করুন

```sh
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. The API runs on port 3001. Node.js 24 is required.

- The supplied **9,258 records** are imported from `data/import.csv` on first launch only.
- Development starts a real local MongoDB server. Its WiredTiger database persists in `data/mongo`, including prices and newly entered orders. The MongoDB binary downloads on first installation/start. Stop the app cleanly before copying or backing up the local database.
- `.env` contains a generated local webhook secret. Neither `.env` nor customer data is tracked by Git.
- Development binds to `127.0.0.1` and allows local access without signing in. Set `ADMIN_PASSWORD` to enable login locally. Production requires a password of at least 12 characters and a MongoDB connection string.

## কী কী আছে

- Today, Yesterday, This month, Last month, Last 7 days, All time, and Custom range presets; package filters; and previous calendar month's corresponding dates. Custom range opens start/end date fields: Apply updates the report together, while Cancel, Escape, and clicking outside discard the pending edit. Invalid or reversed ranges are rejected before a request is sent; the existing API supports ranges of up to 367 days.
- Order count, distinct customers, repeat customers, and revenue after prices are set.
- Daily sales chart, package sales, acquisition sources, customer distribution. Six package sales cards appear directly below the main KPIs, showing order counts and changes against the previous month. The compact page heading contains search, refresh, export, and new-order controls.
- A single Dashboard includes hourly sales, the weekday/hour heatmap, and an expandable all-package comparison including packages with zero sales. The package chart’s View all control opens this comparison in the same page.
- Searchable, paginated order/customer lists and a customer's complete purchase history.
- Regular/renewal prices saved in MongoDB; safe filtered CSV export.
- Private new-order form: look up a phone number, fill returning customer details, select a package, and save a new order.
- Google Forms webhook with duplicate protection; server-sent events refresh open dashboards automatically.
- Updated Google Apps Script preserving the supplied Telegram behavior, with an independent durable retry queue.

## হিসাবের নিয়ম

**A response is treated as an order submission.** The CSV does not prove payment or contain amounts, refunds, quantities, or package durations. No payment-confirmation or expiry data is invented.

**Revenue:** Enter prices under **Packages & pricing → Save prices**. Imported/Google Form orders are estimated using the current configured regular or renewal price. The dashboard labels revenue as estimated when these estimates are included. A missing price or unknown price type stays unpriced; blank is different from zero. For new website orders with a configured price, the amount is captured when the order is created, so later price changes do not rewrite that order's amount. CSV rows with blank price type remain unknown; a repeat phone number does not prove the renewal price was charged.


**Customers:** Bangladeshi numbers with `01…`, `8801…`, `+8801…`, missing leading zero, and Bengali digits normalize to one international format. A customer profile uses the most recent nonempty name/email. Invalid historical numbers are retained and flagged for review; separate emails with the same invalid number are not merged into one customer. Customer count means phone identities, not independently verified people.

**Repeat customers:** A customer with an earlier order before the selected start date, or more than one matching order during the selected period. A customer whose first and second purchases both fall in the period can be both new and repeat. All metrics respect the package filter, with earlier history considered across packages.

**Dates:** Google CSV timestamps are interpreted as `Asia/Dhaka` (UTC+06); webhooks provide ISO timestamps with a timezone. All grouping and display use Dhaka time. Previous-month comparisons shift both boundaries one calendar month back and clamp dates such as March 31 to February 28. Shorter previous-month days are not duplicated in the trend line. The current day can be incomplete.

**Package names:** Whitespace and a small explicit list of known aliases are normalized. `ChatGPT Plus Shared (1)` and `Shared Standard` are one package, displayed as **ChatGPT Plus Shared Standard**. `ChatGPT Plus Shared (2)`, `Shared Lite`, and `Shared Light` are one discontinued package, displayed as **ChatGPT Plus Shared Light**. Its history, prices, filters, and analytics remain available, but the website order form and order API do not accept new Light orders. Imports and Google Form responses using legacy names are normalized automatically. Exclusive is unchanged. On database connection, an idempotent migration updates stored package labels without changing order IDs, source names (`rawPackage`), or captured amounts. Duplicate price records are archived in `catalog_history` before consolidation; existing Standard prices take priority, and Light inherits the former Lite prices (falling back to Shared (2) if needed). Unrecognized text and combined purchases remain separate source records; the app does not guess quantities or split combined orders.

## Calander comparisn

Open **Calander comparisn** in the menu and select a day in the calendar. The bar chart compares that day of the month from the first available source month through the selected month, including previous years. Bars are split by package; the table shows the package counts and regular/renewal/unknown price types. Click a month or its + button for every package's regular/renewal breakdown. Renewal orders are included in the package count, not added as another package.

Use the month control or arrow buttons to browse the calendar. Browsing a month does not change the chosen date until a day is clicked. The small count below a calendar day is that day's order count. Package filters also apply to the calendar and comparison. Closed Shared Light remains available for historical comparisons.

Months without the selected day (for example February when day 31 is chosen) show **—**, not February 28's sales. Dates outside the recorded source range and future dates also show **—**; dates within the recorded range with no orders show **0**. Today is marked as in progress. Historical regular/renewal fields left blank in the original CSV remain **Not recorded**.

The heading's **Export report** downloads this comparison as CSV when this page is open. Refresh and live updates keep the selected date/filter. The comparison API is protected by the same workspace authentication and returns aggregate counts, not contact details.

## Google Form + বর্তমান Telegram bot সংযোগ

Live Google Forms is **not connected merely by running the local dashboard**. Apps Script needs a publicly reachable HTTPS deployment and matching secrets.

The complete replacement script is [integrations/google-apps-script.gs](integrations/google-apps-script.gs). It is also downloadable under **Integrations**.

1. Deploy the dashboard using HTTPS. Set these server environment variables:

   ```dotenv
   NODE_ENV=production
   MONGODB_URI=mongodb+srv://YOUR_USER:YOUR_PASSWORD@YOUR_CLUSTER/
   MONGODB_DB=neonbytes
   ADMIN_PASSWORD=YOUR_STRONG_WORKSPACE_PASSWORD
   GOOGLE_WEBHOOK_SECRET=YOUR_RANDOM_SECRET_AT_LEAST_24_CHARACTERS
   APP_ORIGIN=https://your-dashboard.example
   TRUST_PROXY=1
   ```

   Copy the local generated `GOOGLE_WEBHOOK_SECRET` from `.env` or generate a new one. Set the appropriate reverse-proxy count. The proxy should preserve Host, forward protocol, support long-lived `/api/events` connections, and disable buffering for that endpoint. Serve the site only over HTTPS so the secure login cookie works.

2. In the responses Google Sheet, open **Extensions → Apps Script**. Replace the old code with the supplied `.gs` file.

3. In **Project Settings → Script Properties**, add:

   | Property | Value |
   | --- | --- |
   | `TELEGRAM_BOT_TOKEN` | New bot token from BotFather |
   | `DASHBOARD_URL` | `https://your-dashboard.example` without `/api` |
   | `DASHBOARD_WEBHOOK_SECRET` | Exactly the server's `GOOGLE_WEBHOOK_SECRET` |
   | `TELEGRAM_OWNER_ID` | Your owner chat ID |
   | `TELEGRAM_FULL_MOD_IDS` | Comma-separated full-detail moderator chat IDs |
   | `TELEGRAM_MASKED_MOD_IDS` | Comma-separated masked moderator chat IDs |

   The token shared in the conversation is deliberately absent from this repository. Rotate it in BotFather before using the integration.

4. Run **`setupNeonBytesTriggers()`** once and grant the required permissions. It sets the spreadsheet timezone to Dhaka, installs one form-submit trigger and a five-minute retry trigger, and creates `_NeonBytesSync`.

5. Submit a real test Google Form. Check **Integrations → Last webhook received** and the new order. Refresh is automatic.

6. If you use Telegram `/count`, keep the existing Apps Script web-app deployment URL and deploy a new version of the script. The handler is preserved. Only the configured owner/moderator chat IDs can use it. The supplied empty daily report behavior is retained.

Owner and full-detail moderator messages contain the full contact information. Masked moderators retain the original masking behavior. Telegram delivery and dashboard synchronization run independently. The sync queue stores sheet IDs/row references and outcomes, not a second copy of all customer details. Do not sort/delete source rows while there are pending queue entries. Errors appear in `_NeonBytesSync`; correct the cause and the retry trigger will try again.

Identical form responses use a deterministic identity based on second-level timestamp, normalized phone, original package, and email. Repeated webhook deliveries and re-imports do not create another order. Two source responses with all four fields identical in the same second are treated as the same event. New website orders have a separate unique ID per saved order.

`clearAllStates()` intentionally preserves configuration and the retry queue, because deleting Script Properties would erase your connection settings.

## নিজস্ব ফর্ম

**New order** is a working private workspace form. Returning details are filled after **Find customer** or leaving the phone field. New customers provide their name and email. Orders are saved to MongoDB and appear immediately across open dashboard tabs. This is suitable for your team's order entry now.

A public self-service customer website is a later deployment step: it should verify phone ownership before returning stored contact details. The current lookup API is behind the same workspace login in production. The app does not expose customer email/name to anonymous phone lookups.

Optional website-order Telegram notifications use server-side `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`; these are independent of Apps Script. The script already notifies Telegram for Google Form orders, so the server does not send duplicate Google-order notifications.

## CSV import / MongoDB Atlas

Set `MONGODB_URI` to your Atlas URI to use a hosted database. Use your own Atlas project and cluster. Deployment credentials are configured separately from source code. On an empty database, the bundled private `data/import.csv` is imported if present. The CSV is not included in a production build or Docker image.

```sh
npm run import -- '/absolute/path/to/responses.csv'
```

For local MongoDB, **stop the development API before running the import command**, because the CLI starts MongoDB using the same disk directory. With Atlas, imports may run while the API is running; refresh the dashboard afterwards. Re-imports are idempotent. To move existing local records and saved prices together, stop the development API and run `npm run migrate:atlas`. It copies orders, prices, settings, and catalog history without dropping collections; sessions are not copied.

`AUTO_IMPORT_CSV=false` disables automatic first-start imports. Customer data stays in `data/` and is not served as a static asset. Export and source CSV files contain contact information and should stay private.

## Production

```sh
npm ci
npm run build
npm start
```

Express serves the built frontend and API from one origin on port 3001. Production uses the configured MongoDB server, not the automatic local MongoDB launcher. Login sessions last 24 hours and persist across restarts in MongoDB. Session tokens are stored only as hashes. MongoDB also shares login rate limits and live-update revisions across API instances. Each SSE connection checks revisions every 1.5 seconds and reconnects after 50 seconds, so Vercel function lifetimes do not stop updates.

A Dockerfile is included. Build with `docker build -t neonbytes-dashboard .` and run with the required environment variables. Import private CSV data separately; the Docker image excludes local data and secrets. `.env.example` documents the environment variables.

## Verification

```sh
npm test
npm run build
npm audit
```

The automated tests use a separate temporary MongoDB and cover same-date calendar comparisons across months/years, missing dates and leap years, package/renewal counts, phone normalization, timestamp/timezone equivalence, duplicate prevention, short-month comparison, missing-price behavior, immutable website-order prices, authentication, origin checks, customer lookup, and CSV formula escaping.

With the development app running and Playwright Chromium installed:

```sh
npx playwright install chromium
node tests/browser-check.js
```

The browser check is tailored to the supplied December 2026 dataset. It verifies filters, search, customer history, returning-customer autofill, price-save interaction, chart rendering, CSV download, and mobile layouts. It resaves the existing prices without changing them. Screenshots go to the ignored `data/` directory.

The calendar page has a read-only browser check against the supplied CSV (with the development app running):

```sh
node tests/calendar-browser-check.js
```

It verifies the actual source counts, date selection, month navigation, package filtering, per-month details, unavailable dates, CSV export, refresh behavior, and mobile layouts.

## Vercel deployment

The Vite frontend and `api/index.js` Express handler deploy in one project using `vercel.json` and Node.js 24. Set `MONGODB_URI`, `MONGODB_DB`, `ADMIN_PASSWORD`, `GOOGLE_WEBHOOK_SECRET`, `APP_ORIGIN`, and `AUTO_IMPORT_CSV=false` as **production** environment variables. Do not share the production database or secrets with preview deployments. An unconfigured API returns 503 without exposing customer data.

Vercel deployment protection must allow the public Google Form webhook to reach the site. The app itself requires login for customer data and a separate shared secret for the webhook. The database must allow connections from the deployment environment.

The repository and deployment exclude `data/`, `.env*` (except the blank example), local MongoDB files, and export artifacts. Keep any generated production credentials in the ignored `.env.production.local` file.
