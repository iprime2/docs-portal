# Docs

A private, phone-friendly portal for your own documents. You keep the files in a private GitHub repository;
this app lets you sign in and **browse, search, preview and download** them in seconds, **zip a whole folder**,
and **compress or convert** PDFs and photos, or **remove a PDF's password**, on your device. Only your GitHub
account can get in; the one exception is a file you choose to share by an expiring link (off unless you turn it
on).

You run your own copy: fork this repository, deploy it to Vercel's free plan, and point it at your documents
repository. Setup takes about 15 minutes and needs no server or database.

## How it works, and why it is safe
- **Your documents stay in your private GitHub repository.** The app reads it with a read-only token limited to
  that one repository. It never writes, uploads or deletes anything, and shares a file only when you make a share
  link for it.
- **Only you can sign in.** Sign-in is with GitHub, and the app lets in exactly one numeric GitHub user ID. Every
  other account is turned away, and every page and download checks again on the server. The one exception is a
  share link you make: it opens its one file for anyone who has it, without signing in, until it stops.
- **Files never pass through the app's server.** Your browser downloads each file straight from GitHub through a
  short-lived link. Previews, folder zips and compress/convert all happen in your browser; nothing is sent to any
  other service.
- **Secrets stay hidden.** Hidden files (names starting with `.`) and names that look like credentials (containing
  `secret`, `password`, `credential` or `recovery code`, or ending in `.pem`, `.key`, `.p12`, `.pfx`) are never
  listed or served. You can hide more with `DENY_PATTERNS`.
- **Share links are off unless you turn them on.** With `SHARE_SECRET` set, you can make a link to one file that
  anyone who has it can open, without signing in, for 1 hour, 24 hours or 7 days. The link is encrypted and names
  nothing; it opens only that version of the file, and only while the file is still listed. Opening it shows a
  page with one button; to keep the bytes out of the app, tapping it sends the person's browser to GitHub's own
  short-lived download link, **which shows your GitHub username, your documents repository's name and the file's
  path**. You can't cancel one link, only all of them at once. Every link made and every tap is in the audit log.
  See "Share a file".
- **The settings live in Vercel, not in the code.** Your token, secrets and user ID are environment variables
  that only your production deployment can read. Your GitHub picture at the top right of every page opens a menu
  with **Settings** (whether GitHub can be reached and whether share links are on, read-only), **Storage** and
  **Sign out**.

## Set it up for yourself

You need a GitHub account and a Vercel account (sign up at vercel.com with GitHub; the free Hobby plan is for
personal, non-commercial use). In the steps below, **SITE** means your app's address, such as
`https://your-docs.vercel.app`.

### 1. Put your documents in a private GitHub repository
1. Create a new repository at https://github.com/new, for example `my-documents`, and choose **Private**.
2. Add your files. Folders become the app's folders. In the browser, drag files onto the repository page
   ("Add file" → "Upload files", up to 25 MB each); with `git push`, up to 100 MB each.
3. Keep this repository for documents only: never put the app's code in it, and never deploy from it.

If you ever committed passwords or keys to it, change them; the app hides such files, but they are still in the
repository's history.

### 2. Copy the app
Click **Fork** at the top of this page. Your fork holds only code, no documents, so it can stay public. A fork is
the easiest way to get updates later (see "Keep your copy up to date").

### 3. Create the Vercel project
1. In Vercel: **Add New… → Project**, then **Import** your fork. Leave the detected settings (Next.js) as they are.
2. Pick a project name; it becomes your address: `https://<project-name>.vercel.app`.
3. Click **Deploy**. The site builds, but sign-in will not work until the next steps are done. That is expected.
4. Note your production address (the **Visit** button, or **Settings → Domains**). That is SITE.

### 4. Find your GitHub user ID
Open `https://api.github.com/users/<your-username>` and copy the number after `"id"` (a number like `1234567`,
not your username). Only this account will be able to sign in.

### 5. Create a GitHub OAuth app, for sign-in
1. Go to https://github.com/settings/applications/new (GitHub → Settings → Developer settings → OAuth Apps →
   New OAuth App).
2. Fill in:
   - **Application name:** anything, for example `Docs`
   - **Homepage URL:** SITE
   - **Authorization callback URL:** SITE`/api/auth/callback/github`
   - Leave **Enable Device Flow** unticked.
3. Click **Register application**. Copy the **Client ID**, then click **Generate a new client secret** and copy it
   (GitHub shows it only once).

This app only confirms who you are; it gets no access to your repositories.

### 6. Create a read-only token for your documents
1. Go to https://github.com/settings/personal-access-tokens/new (GitHub → Settings → Developer settings →
   Personal access tokens → Fine-grained tokens → Generate new token).
2. Fill in:
   - **Token name:** for example `docs-portal read`
   - **Expiration:** up to a year. The app's Settings page shows when it expires, and the home page warns 14 days
     before; when it expires the app shows "Could not reach GitHub" until you make a new one.
   - **Repository access:** **Only select repositories** → your documents repository.
   - **Permissions → Repository permissions → Contents: Read-only.** (Metadata: Read-only is added for you.)
     Nothing else.
3. Click **Generate token** and copy it.

### 7. Add the settings to Vercel
In your Vercel project: **Settings → Environment Variables**. Add each variable below with the environment set to
**Production only**: untick Preview and Development. Mark the secret ones as **Sensitive**.

| Name | Value |
|---|---|
| `GITHUB_ID` | the OAuth app's Client ID (step 5) |
| `GITHUB_SECRET` | the OAuth app's client secret (step 5) |
| `AUTH_SECRET` | a long random string: run `openssl rand -base64 32`, or let a password manager make 32+ characters |
| `ALLOWED_GITHUB_ID` | your numeric GitHub user ID (step 4) |
| `GITHUB_TOKEN` | the fine-grained token (step 6) |
| `DOCS_REPO` | your documents repository as `owner/name`, for example `your-username/my-documents` |
| `DENY_PATTERNS` | optional: more files to hide, as comma-separated patterns, for example `**/old/**,*.kdbx` |
| `SHARE_SECRET` | optional, turns on share links (see "Share a file"): another long random string, made the same way as `AUTH_SECRET` but not the same value (if it equals `AUTH_SECRET`, `NEXTAUTH_SECRET` or `AUTH_SECRET_1` to `AUTH_SECRET_3`, sharing stays off). Leave it unset to keep sharing off |

Leave `AUTH_URL` unset on Vercel; it is only for running the app on your own computer. A deployment set up
before the move to Auth.js v5 may still use `NEXTAUTH_SECRET`; it keeps working.

Why Production only: Vercel builds a preview for every branch pushed to your fork, and previews must never hold
your token. A preview without settings simply cannot sign in or list files.

### 8. Redeploy and sign in
1. Settings only take effect on a new deployment: **Deployments** → the latest production deployment → **⋯** →
   **Redeploy**.
2. Open SITE, tap **Sign in with GitHub** and authorize the app. Your folders appear.
3. Check that it is locked: open SITE in a private window and sign in with a different GitHub account. You should
   see "That GitHub account is not allowed here."
4. On a phone, add it to your home screen (iPhone: Share → Add to Home Screen; Android: ⋮ → Add to Home screen).

## Troubleshooting

| What you see | Likely cause | Fix |
|---|---|---|
| GitHub says "The redirect_uri is not associated with this application" | The callback URL does not match the address you opened | Set it to exactly SITE`/api/auth/callback/github`, and sign in on that address (not a preview URL) |
| "That GitHub account is not allowed here." with your own account | `ALLOWED_GITHUB_ID` holds your username, a wrong number, or was added after the last deploy | Use the number from step 4, then redeploy |
| "Sign-in failed. Try again." | `GITHUB_ID`, `GITHUB_SECRET` or `AUTH_SECRET` is missing or wrong | Check them in Vercel, then redeploy |
| "Could not reach GitHub" | The token expired, lacks access to the repository, or `DOCS_REPO` has a typo | Make a new token (step 6) or fix `DOCS_REPO`, then redeploy |
| A file is missing from the list | It is hidden by the built-in rules or `DENY_PATTERNS` | Rename it, or change `DENY_PATTERNS` |
| A preview deployment cannot sign in | Expected: settings are for Production only | Use your production address |
| A share link answers "Not found" | It expired; the file was changed, renamed, moved, deleted or hidden since; or `SHARE_SECRET` was changed or removed | Make a new link. The audit log's `share_refused` line says which (`reason`) |
| No "Share a link" in a file's menu | `SHARE_SECRET` is unset, shorter than 32 characters, the same as `AUTH_SECRET` (or another Auth.js secret, step 7), or was added after the last deploy | Set it (step 7), then redeploy |

## Share a file (optional)
Give someone without an account one file, for a while.

1. **Turn it on once:** add `SHARE_SECRET` in Vercel (step 7; for example the output of `openssl rand -base64 32`),
   then redeploy. Check that deploy, and each later update: `curl -sI https://your-docs.vercel.app/api/share/x` (with
   your SITE) should show exactly one `content-security-policy` header, starting `default-src 'none'`.
2. **Make a link:** open the file, then **Share a link** (on a phone, behind **⋮**), and choose **1 hour**,
   **24 hours** or **7 days**. The link is copied; paste it into a message. The app says until when it works.
3. **What they get:** a page that says "A file was shared with you." and nothing else, with one button, **Open
   the file**. Tapping it downloads the file. On the way it goes to GitHub's own download link, which shows your
   GitHub username, your documents repository's name and the file's path (GitHub's link works only for that one
   file at that one version, and stops working about 5 minutes after it is issued). Don't share a file whose name
   or folder you would not show them.
4. **When it stops:** at the time shown. It also stops if the file is changed, renamed, moved, deleted or hidden
   (the link opens only the version you shared), though that can take up to about a minute: each server instance
   reads your file list at most once a minute. It then answers "Not found", whatever the reason (for a changed or
   removed file, when the button is tapped).
5. **Cancel links:** one link can't be cancelled on its own. To cancel **every** link at once, change
   `SHARE_SECRET` in Vercel (or remove it, which also turns sharing off) and redeploy.

Anyone who gets the link, from the person you sent it to or from their chat history, can open the file until it
stops. Chat apps and mail scanners that open a link to preview or check it get only the page: they never reach the
file, and nothing is logged as an open.

**GitHub's rate limit.** Each tap asks GitHub for a download link, out of the same allowance your own browsing uses
(about 5,000 requests an hour for your token). Someone who has a valid link and taps it over and over, or scripts
it, can use that up, and the app then answers "Could not reach GitHub" until the hour is over. To guard against it,
add a rate-limit rule in Vercel's Firewall (the project → **Firewall** → new rule) for requests whose path starts
with `/api/share/`, generous enough for a person (for example 20 requests a minute per IP) and blocking the rest.
If it happens anyway, changing `SHARE_SECRET` and redeploying stops it at once, and cancels every link.

## Custom domain (optional)
In Vercel: **Settings → Domains → Add**. Then change the OAuth app's Homepage URL and callback URL to the new
domain (an OAuth app has one callback URL) and sign in on that domain.

## Keep your copy up to date
On your fork's GitHub page, click **Sync fork → Update branch**. Vercel deploys the update by itself, and your
settings stay in Vercel. Glance at the new commits first.

## Operate it
- **Uptime:** the `Uptime` workflow (`.github/workflows/uptime.yml`) checks SITE`/api/health` every 15 minutes
  and fails when the site is down, so GitHub emails you (GitHub → Settings → Notifications → Actions). To turn it
  on, in your repository: **Settings → Secrets and variables → Actions → New repository secret**, name
  `HEALTH_URL`, value SITE`/api/health`. Then **Actions → Uptime → Run workflow** once to see it pass. In a fork,
  first enable workflows in the **Actions** tab.
  `/api/health` answers `200 ok` when the documents repository can be listed and `503` otherwise, and says
  nothing else. The usual cause of a 503 is an expired `GITHUB_TOKEN`: make a new token, update it in Vercel and
  redeploy. GitHub may run the check late at busy times, and pauses it after 60 days without a commit (it emails
  you first; turn it back on under **Actions → Uptime**). For checks every minute, also point a free monitor such
  as UptimeRobot at the same address.
- **Check the speed targets:** now and then, on your own phone on mobile data, sign in to the live site and time
  opening the home page, then a folder, then downloading a file of about 30 MB (the biggest files are listed on
  the Storage page, linked from the home page and the account menu). Expect each page in under 2 s and the document in about 10 s. The
  e2e tests check the 2 s on every pull request, against a fake GitHub on the same machine; only this check
  covers a real phone and network. If it is slow, look at Vercel → the project → Logs for slow or failing
  requests, and try again on Wi-Fi to tell your network from the site.
- **Logs:** Vercel → the project → Logs. The app's own log lines hold only status codes, and the audit lines
  below, which name a file only by a keyed hash. Vercel's request log also records each request's URL, and file
  paths are in the URL (`?path=`), as are share links, which work until they expire; so keep log drains and
  third-party log integrations off.
- **Audit log:** every sign-in, refused sign-in and download, and every share link made, opened, refused or failed,
  writes one line to those logs, such as
  `{"audit":1,"event":"download","at":"2026-01-02T03:04:05.006Z","ref":"5d1e9b07c3a24f86"}`. To see them, open
  Vercel → the project → Logs and search for `"audit":1`, or for one event's name. Vercel keeps logs only as long
  as your plan does (a short time on the free plan; see Vercel's docs on log retention), and the app keeps no
  other copy, no database and no backup: read it as recent activity, not an archive.

  | Event | What happened |
  |---|---|
  | `signin` | You signed in. |
  | `signin_refused` | A GitHub account finished GitHub's sign-in and was turned away; `login` is its public GitHub username. Your own username here means `ALLOWED_GITHUB_ID` is wrong (see Troubleshooting). |
  | `download` | You opened a file's bytes: a download, a preview, share or print, compress or convert, each file of a folder zip, and each file read by "search inside files". |
  | `download_refused` | The download route got a request without your session. The first gate answers those, so this should not appear: if it does, look at Vercel's request log around that time and update your copy. |
  | `download_denied` | No path, an unsafe path (such as `..` or `//`), or a hidden or deny-listed file. |
  | `download_missing` | A path that is not a listed file: renamed, deleted, or a guess. |
  | `download_failed` | GitHub failed or did not answer; `status` is GitHub's HTTP status (504: no answer in time), or absent for an error in the app. |
  | `share_created` | You made a share link; `hours` is how long it works (1, 24 or 168). |
  | `share_opened` | Someone tapped **Open the file** on a share link's page and was sent to the file. Only opening the page (a chat app's preview, a mail scanner) logs nothing. |
  | `share_refused` | A share link was refused with "Not found". `reason`: `expired`; `changed` (the file's content changed); `missing` (renamed, moved, deleted or hidden); `invalid` (not a link this app made with the current `SHARE_SECRET`: mistyped, cut short, guessed, or from before a change of it); `off` (no usable `SHARE_SECRET`: unset, shorter than 32 characters, or the same as `AUTH_SECRET` or another Auth.js secret). A `ref` is there when the link named a file. |
  | `share_failed` | A good share link, but GitHub failed or did not answer; `status` as for `download_failed`. |

  **Which file is a `ref`?** The first 16 hex characters of an HMAC-SHA256 of the file's path, keyed from
  `AUTH_SECRET`, so nobody without that secret can match a list of likely names to it. The same path always gives
  the same ref until you rotate `AUTH_SECRET` (lines from before that need the old secret). To get the ref of a
  path, on your own computer, paste the `AUTH_SECRET` your deployment uses (Vercel cannot show a Sensitive value
  again: use your saved copy) at the first line's silent prompt, then run the second with the path exactly as in
  your documents repository (case matters, no leading `/`), and search the logs for what it prints:

  ```sh
  read -rs AUTH_SECRET && export AUTH_SECRET
  node -e 'const c=require("node:crypto"),k=c.createHmac("sha256",process.env.AUTH_SECRET).update("audit-ref").digest();console.log(c.createHmac("sha256",k).update(process.argv[1]).digest("hex").slice(0,16))' "Folder/file name.pdf"
  ```
- **Cancel every share link:** change `SHARE_SECRET` in Vercel (or remove it to turn sharing off) and redeploy.
  A deployment keeps the settings it was built with, so promoting or rolling back to one built before the change
  brings the old `SHARE_SECRET` back, and every link it cancelled works again (see Rollback).
- **Sign everyone out:** rotate `AUTH_SECRET` (or `NEXTAUTH_SECRET`, if that is the one set) in Vercel and redeploy; every session ends at once. If your
  GitHub account itself is compromised, also change `ALLOWED_GITHUB_ID` or revoke the OAuth app. As with
  `SHARE_SECRET`, promoting or rolling back to a deployment built before the change brings the old value back, and
  every session it ended works again (see Rollback).
- **Rollback:** Vercel → Deployments → the previous production deployment → **Promote**. If you changed
  `SHARE_SECRET` to cancel share links, or `AUTH_SECRET` (or `ALLOWED_GITHUB_ID`) to sign everyone out, promote only
  a deployment built after that change. If you must roll back past it, then change that setting again (or remove
  `SHARE_SECRET`) and redeploy.

## Security checks
Every pull request runs the `Security` workflow next to CI: dependency checks (registry, hashes, signatures, known
vulnerabilities and malware), CodeQL code scanning, and a list of changed security-sensitive files to review line by
line. Dependency install scripts are off (`.npmrc`). [SECURITY.md](SECURITY.md) has the details and how to report a
vulnerability.

On your own copy, switch on GitHub's free protections once:
1. **Settings → Advanced Security:** turn on **Dependency graph** (Dependabot needs it), **Private
   vulnerability reporting**, **Dependabot alerts**, **Dependabot security updates**, **Secret Protection** and
   **Push protection**. Leave CodeQL's default setup off: the workflow
   already runs it.
2. **Settings → Rules → Rulesets → New branch ruleset:** name `main`, status **Active**, target the default branch;
   tick **Restrict deletions**, **Block force pushes**, **Require a pull request before merging** (0 approvals, since
   you can't approve your own) and **Require status checks to pass** with `check`, `dependencies` and `codeql`.
3. **Settings → Actions → General:** under **Fork pull request workflows**, choose **Require approval for all external
   contributors**; under **Actions permissions**, allow only actions created by GitHub, and tick **Require actions to
   be pinned to a full-length commit SHA**.

## Develop
1. Node.js 26 (the version in `package.json` `engines`; CI and Vercel use it too), then `npm ci`
2. Copy `.env.example` to `.env.local` and fill it in (never commit it). Sign-in on your computer needs a second
   OAuth app with the callback URL `http://localhost:3000/api/auth/callback/github`.
3. `npm run dev`, then open http://localhost:3000.

Checks, all run by CI on every pull request: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`,
`npm run e2e` (needs the build; uses made-up settings and no GitHub access).

**Release:** CI green on the pull request → check the Vercel preview → merge, which deploys production → smoke
check: sign in, open a folder, preview a PDF, download a file.

See [docs/PLAN.md](docs/PLAN.md) for the design and [AGENTS.md](AGENTS.md) for the rules coding agents follow.

## Licence
[MIT](LICENSE): use, change and share it freely, with no warranty.
