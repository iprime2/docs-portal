# Plan

## What it is
A private web page where the owner signs in, browses the folders of their private documents repository (`DOCS_REPO`),
searches, previews and downloads files, without going through github.com. GitHub's own site can already
download single files, so the portal earns its place with: quick phone-friendly access, search across every
file, PDF and image previews, a folder as one zip, and later compress and convert tools.

## Constraints
- **The documents are sensitive** (identity papers, bank and tax records, for example). The portal is private and lets in one GitHub account.
- **The app never lives in the documents repository.** Deploying from that repository would copy every document
  into the hosting provider's build. This repository reads the documents repository through the GitHub API,
  read-only.
- **Credential files are never served.** A deny-list keeps them out of every listing and download: built-in
  patterns (hidden files, credential-like names) plus `DENY_PATTERNS`, an environment variable, so patterns
  that hint at real file names stay out of this repository. Symlinks and submodules are never listed. Rotating any credential ever committed to the documents repository is the owner's job, outside this app.
- **Large files.** Documents of 30 MB or more are expected, far more than the 4.5 MB a Vercel function can
  return. Milestone 0 settled it: downloads redirect to GitHub's short-lived download link, so
  the bytes never pass through the app (see "Spike result").
- **Compress and convert** run in this app (a server function or the browser), never through a third-party
  service, because that would send the documents out.

## Design
- **Sign-in:** Auth.js with the GitHub provider, identity only. The session is allowed only if the numeric
  GitHub user ID matches `ALLOWED_GITHUB_ID` (an environment variable). Checked server-side on every page and
  route handler.
- **Repository access:** a fine-grained token, read-only, `Contents` on the documents repository only, in `GITHUB_TOKEN`.
  Server code only; never sent to the browser.
- **Listing and search:** one Git Trees API call (recursive) per commit SHA, cached briefly on the server;
  search filters that list by name.
- **Download:** the requested path must be in that tree and not on the deny-list; the app asks the Contents
  API for the file at the listed commit and answers `302` to its `download_url` on
  `raw.githubusercontent.com`, with `Cache-Control: private, no-store` and `Referrer-Policy: no-referrer`.
  The link carries a short-lived token: it is never logged.
- **Privacy:** `noindex`, security headers, no file paths or names in logs.
- **Share links (optional, `SHARE_SECRET`):** the owner gives one file, at one version, for 1 h, 24 h or 7 d to
  someone without an account. The link is an AES-256-GCM token, nothing is stored, so links can be cancelled only
  all at once (change `SHARE_SECRET`). Opening one shows a page with one button, after checks that need no GitHub
  call, and logs no open, so chat apps' link previews and mail scanners never fetch the file. The button posts
  back; that checks the file against the snapshot and redirects like a download, so GitHub's link shows the
  owner's username, the repository's name and the file's path. Every link made and every tap is in the audit log.

## Spike result (milestone 0, 2026-12-04)
- The Contents API gives files over 1 MB no inline content, only a `download_url` with a short-lived token.
- Fetching that link for a 32 MB file needed no other credential and took about 1 s.
- So the app redirects instead of streaming: no function size or time limit applies, and Vercel's free plan is
  enough.
- GitHub's link answers `Access-Control-Allow-Origin: *`, so the browser can also fetch it through the
  redirect. Milestone 2 uses that for preview and zip, so they need no server bytes either.
- For share links (2026-12-14, a throwaway private repository with made-up files; measured with a GitHub App
  token, not the app's fine-grained token):
  - The `download_url` token worked only for the exact path at the exact commit it was issued for. The same
    token gave 404 for another path, for the same path at an older or a newer commit, for a branch name and for
    `HEAD`.
  - Lifetime: stops working about 5 minutes after it is issued (measured twice on 2026-12-14: 404 by 305 s and
    by 6 min 19 s).

## Milestones
| # | Scope |
|---|---|
| 0 | Spike: download the largest file through a Vercel function (or confirm the redirect fallback); the toolkit (done: redirect) |
| 1 | Sign-in with the allowlist, folder browsing, filename search, single-file download, the deny-list (built) |
| 2 | Inline PDF and image preview, phone layout, zip download of a folder (built: in the browser, zip up to 150 MB) |
| 3 | Compress and convert PDFs and images, in-app (built: in the browser; images to JPG/PNG/WebP and PDF, PDF compress and PDF to JPG, optional size limit) |
| 4 | Security review (`security-audit`, scoped), failure-path tests, launch on Vercel (built: review fixes, CSP, health check, failure-path tests; launched) |
| 5 | UI on shadcn/ui, landing page and home screen; a self-hosting guide so anyone can run their own copy (built) |
| 6 | Open source; uptime check; security checks on every pull request (built: `uptime.yml`, `security.yml`, SECURITY.md) |
| 7 | Everyday use after launch (built: sign-in on Auth.js v5; previews of Markdown, CSV/TSV, Word and Excel, PDF page thumbnails, image zoom; finding things: recent files, pinned folders and files, recently changed files, sort by size or type, the "/" shortcut, search inside small text files; file actions: copy link, share, print, previous or next file, compress and convert over a preview, merge into one PDF; library overview: storage page, duplicates page; phone app: installable manifest, folder sidebar and Files button, readable folder stats; tests: a fake GitHub for end-to-end tests, route and proxy integration tests) |
| 8 | Owner's "ask first" decisions (built: audit log in Vercel's logs, #41; expiring share links to one file. Uploads declined: the app stays read-only) |

Decided by the owner (they were "ask first" changes, see `security-and-hardening`): the audit log and share links
are built (milestone 8); uploads into the documents repository are declined, so the app stays read-only.

## Next step
Nothing planned: milestones 0 to 8 are built, and the "ask first" ideas are decided (above). The uptime
check is built (`.github/workflows/uptime.yml`; README, "Operate it") and each owner turns it on with the
`HEALTH_URL` secret.
