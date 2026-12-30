# Kobrakutz Booking: setup guide

Follow these steps in order. It takes about 45 minutes the first time. You don't write any code; you copy a few values between websites.

You'll set up four free accounts' worth of things:

| Piece | What it does | Cost |
| --- | --- | --- |
| GitHub | Holds the code | Free |
| Supabase | Database + sign-in codes | Free |
| Gmail (your Kobrakutz account) | Sends sign-in codes and booking emails | Free |
| Vercel | Puts the app online at a link | Free |

---

## 1. Put the code on GitHub

1. Make a **new** repo called `kobrakutz-booking`. Keep your INST377 repo separate.
2. Unzip `kobrakutz-booking.zip` and upload everything *inside* the folder (so `index.html` and the `api` folder sit at the top of the repo).
3. Don't upload a `.env.local` file if you make one. It holds secret keys.

## 2. Create the database (Supabase)

1. At supabase.com, click **New project**. Name it `kobrakutz`, set a database password, and save it somewhere.
2. Open **SQL Editor** → **New query**, paste everything from `supabase/schema.sql`, and click **Run**.
3. Open **Table Editor**. You should see `services` with Haircut / Taper ($25), Shape-up ($20), and Lineup ($10).

## 3. Get your Supabase keys

You need three values. Keep the tab open.

| Value | Where to find it | Goes in |
| --- | --- | --- |
| Project URL (`https://....supabase.co`) | **Connect** button at the top | `js/config.js` and Vercel |
| Publishable key (`sb_publishable_...`) | **Project Settings → API Keys** | `js/config.js` |
| Secret key (`sb_secret_...`) | **Project Settings → API Keys** | Vercel only |

The publishable key is meant to be public. It can only start a sign-in, and the database tables are locked so only your server code can read them. The **secret** key must never go in `js/config.js` or anywhere on GitHub.

On GitHub, open `js/config.js`, click the pencil, paste your Project URL and publishable key into the first two lines, and commit.

## 4. Let Supabase email sign-in codes from your Gmail

Supabase's built-in email only sends to people on your Supabase team, so clients wouldn't get their codes. You fix that by sending through your Kobrakutz Gmail.

**4a. Make a Gmail App Password**
1. Sign in to Google as **kobrakutzzz@gmail.com** and go to **Manage your Google Account → Security**.
2. Turn on **2-Step Verification** if it's off. App passwords require it.
3. Search the settings for **App passwords**, create one named `Kobrakutz`, and copy the 16-letter password. You'll only see it once.

**4b. Connect it to Supabase**
In Supabase, go to **Authentication → Emails → SMTP Settings**, turn on **Enable custom SMTP**, and fill in:

| Field | Value |
| --- | --- |
| Sender email | kobrakutzzz@gmail.com |
| Sender name | Kobrakutz |
| Host | smtp.gmail.com |
| Port | 465 |
| Username | kobrakutzzz@gmail.com |
| Password | the 16-letter app password |

Click **Save**.

**4c. Make the emails show a code instead of a link**
Go to **Authentication → Emails → Templates**. Open **Magic Link**, replace the message body with the text below, and save. Then do the same for **Confirm signup**, because brand-new clients get that one.

```html
<h2>Your Kobrakutz code</h2>
<p>Enter this code in the app to sign in:</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:6px">{{ .Token }}</p>
<p>If you didn't ask for this, you can ignore this email.</p>
```

**4d. Check that emails must be confirmed**
Go to **Authentication → Sign In / Providers → Email** and make sure **Confirm email** is **on** (it is by default). Leave it on: it stops people making accounts with an email they don't own.

**4e. Set your site link** (after step 5, once you have it)
**Authentication → URL Configuration → Site URL** = your Vercel link, like `https://kobrakutz.vercel.app`.

## 5. Put it online (Vercel)

1. At vercel.com, sign in with GitHub → **Add New → Project** → import `kobrakutz-booking`.
2. **Framework Preset:** Other. Leave the build settings blank.
3. Add these **Environment Variables** (Production checked):

| Key | Value |
| --- | --- |
| `SUPABASE_URL` | your Project URL |
| `SUPABASE_SECRET_KEY` | your `sb_secret_...` key |
| `ADMIN_EMAIL` | `kobrakutzzz@gmail.com` |
| `GMAIL_USER` | `kobrakutzzz@gmail.com` |
| `GMAIL_APP_PASSWORD` | the 16-letter app password |

The two `GMAIL_` values turn on booking confirmation emails, to the client and to you. Without them, booking still works; nobody gets an email.

4. Click **Deploy**. You'll get a link like `kobrakutz.vercel.app`. If you change a variable later, redeploy from the **Deployments** tab.

## 6. Set up your admin account

Do this right after deploying, before you share the link.

1. Open your link, tap **My cuts**, and sign in with **kobrakutzzz@gmail.com**.
2. Enter your name and phone number. An **Admin** button appears.
3. In **Admin → Hours & setup**:
   - Set your **real weekly hours**. The starting hours are placeholders.
   - Add **your address**. Clients only see it after you approve their cut.
   - Check the service lengths (45 / 30 / 15 minutes) and change them if you're faster or slower.

## 7. Test it like a client

1. In a private browser window, book a cut using a different email.
2. Check that the time is gone from the Book page, and that the client account says **Waiting for Kobra** with no address.
3. In Admin, tap **Approve**. The client account now shows the address. Then tap **Done** on that booking, then go back to the client account and leave a review.

## 8. Share it

- **Linktree:** add your Vercel link as a button, like "Book a cut".
- **Your own domain (optional):** buy one like `kobrakutz.com` (about $10–15 a year) and add it in **Vercel → Project → Settings → Domains**.
- **On phones:** tell clients to add it to their home screen. It then opens full-screen with its own icon, like an app.
  - iPhone: open the link in Safari → **Share** → **Add to Home Screen**
  - Android: open it in Chrome → **⋮** → **Install app**

## Day-to-day

- **Approve or decline new requests** at the top of Admin. You get an email for each one. The time is held while it waits, and the client only sees your address after you approve.
- Tap **Done** after every cut. That's what lets clients review it and what counts toward your earnings stats.
- Tap **No-show** when someone doesn't come.
- Block days off in **Hours & setup**. Holidays and the day before them are blocked automatically.
- **Who's active:** the Clients tab shows when each person last used the app. A green dot means active in the last 15 minutes.

## Checking the code after a change

- `npm install` once, then `npm test`: quick checks, a few seconds.
- `npm run test:api`: runs the real booking, admin and privacy code against a temporary database. Needs Docker Desktop open. It never touches your live data or sends real emails.

## Adding text-message sign-in later

The app collects every client's phone number now. To switch sign-in codes from email to texts:

1. Make a Twilio account, add a card, and create a **Verify** service. Twilio Verify costs about 5 cents per code.
2. In Supabase: **Authentication → Sign In / Providers → Phone**, turn it on, choose **Twilio Verify**, and paste your Account SID, Auth Token, and Verify Service SID.
3. Ask Claude to switch `js/account.js` to phone sign-in. It's a small change, from `signInWithOtp({ email })` to `signInWithOtp({ phone })`.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| "Server isn't configured" | A Vercel variable is missing or misspelled. Fix it, then redeploy. |
| Clients don't get a code | Check step 4b. Also look in spam. |
| The email has a link, not a code | Step 4c: both templates need `{{ .Token }}`. |
| "Email rate limit exceeded" | **Authentication → Rate Limits**: raise "emails per hour". |
| Admin page says "Admins only" | Sign out, sign in again with an emailed code as exactly kobrakutzzz@gmail.com, and check `ADMIN_EMAIL` in Vercel. |
| `permission denied` in Vercel logs | The `grant` lines in `schema.sql` didn't run. Run that part again in the SQL Editor. |
| Two people got the same time, someone has more cuts than your limit, or hours say "Run the newest supabase/update file" | You set up the database before the latest update. Run `supabase/update-3.sql` once in the SQL Editor. It includes the older updates. |
| Booking or My cuts says "Could not..." right after an update | Run `supabase/update-4.sql` once in the SQL Editor. It adds the approval step to the database. |
| "Admin is locked" | Turn **Confirm email** back on (step 4d). |
| A new page or folder gives a 404 online | Add it to `.vercelignore`. Only files listed there go on the site. |
| Code changes don't show on your phone | Close the app fully and reopen it. |
