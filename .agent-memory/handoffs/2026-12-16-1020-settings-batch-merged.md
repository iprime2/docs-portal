# Handoff: settings batch, source layer, unlock PDF and sign-out fix merged

- Written: 2026-12-16 10:20 UTC by Claude Code (PM session, pm-lite), for any agent
- Repo: iprime2/docs-portal, branch main at 741c175; working tree clean
- Status: done, waiting on the owner's next goal

## Goal
Batch from the owner: an avatar menu on every bar with a read-only Settings page, device preferences, a storage
source layer as the seam for later S3 and Dropbox providers, unlocking a password-protected PDF in the browser,
and a fix for an intermittent sign-out failure. All of it is merged.

## Verified state
- Merged to main (squash): #47 account menu and /settings (7b725a1), #48 device preferences (91d6cc9), #49 library health and token-expiry warning (38e2c55), #50 source layer `lib/source.ts` (819323e), #44 unlock PDF (07fb383), #51 sign-out race fix in `proxy.ts` (741c175) - evidence: `git log --oneline -6` on origin/main
- No open pull requests - evidence: `gh api 'repos/iprime2/docs-portal/pulls?state=open'` returns 0
- Only the main worktree remains; every feature worktree and local branch was removed - evidence: `git worktree list`
- Main's CI at 741c175 passes: unit tests 642 of 642; the first e2e attempt failed 1 of 146 (`e2e/fake/not-found.spec.ts:31`, "the bar offers no actions for a file that is malformed") and the re-run passed - evidence: Actions run 49765310970, attempt 2 success
- CodeQL alert #2 (made-up locked-PDF fixture in `e2e/locked-pdf.ts`) was dismissed by the owner; CodeQL passes on main - evidence: check run `codeql` success at 741c175

## Done but not verified
- The cause of the not-found e2e flake: the account menu streams into the bar after the page loads, and `evaluateAll` reads the bar's controls once without waiting; the failed list had Home and Back to folder but no account entries - verify with: a local run of `e2e/fake/not-found.spec.ts` with CPU throttling at 4x, repeated
- The token expiry header format (`GitHub-Authentication-Token-Expiration`) was not checked against GitHub's docs (docs.github.com is blocked from the agent proxy) - verify with: the owner's Settings page on production shows a date, not "unknown"

## Did not work (do not retry)
- Telling a prefetch from a page load in `proxy.ts` by the `rsc` or `next-router-prefetch` headers - Next.js strips them inside the proxy; `Sec-Fetch-Dest: document` without `Sec-Purpose` is used instead
- The agent tool's worktree isolation from /home/user - fails with "not in a git repository"; make worktrees by hand
- Listing or dismissing code-scanning alerts from the session - the API answers 403; the owner dismisses them from the alert's direct link
- A default sort preference on /settings - needs a cookie for the server render or shows a visible reorder; skipped in #48

## Decisions
- The GitHub token and repository stay in environment variables, never entered in the app - the owner dropped that idea
- Avatar: GitHub's picture from avatars.githubusercontent.com only, else the login's first letter in a circle - the owner's choice
- Session renewal only on a real page load - a prefetch answered after Sign out had restored the session; browsers without `Sec-Fetch-Dest` get no renewal and their sign-in ends 7 days after it began (fails safe)
- Storage providers later: S3 or compatible, then Dropbox, each behind `lib/source.ts` per `docs/adr/0001-storage-source-seam.md` - the owner's choice; each is an "ask first" change

## Open questions
- Fix the not-found e2e flake by waiting for the Account button before reading the bar's controls (a test-only change) - who decides: the owner
- A page load in another tab within milliseconds of Sign out can still restore the session; closing it needs server-side revocation, which the design has none of - who decides: the owner
- Default sort preference (needs a cookie), a token-expiry alert outside the app, S3 and Dropbox providers - who decides: the owner
- Delete the throwaway private repository iprime2/share-link-spike - who decides: the owner

## Rules in force
- "You are allowed to like create any branches and push the code, newly create a branches apart from main branch."
- Merges only on the owner's explicit word; never push to main; never force-push.
- "Never write into any file here … real file names, folder names or contents from any documents repository … the owner's GitHub user ID, or any token, secret or credential."
- Never read, print or write secrets, tokens or .env files; never ask the owner to paste a token.
- Write `.agent-memory/` only after the owner approves the diff.

## Files and links
- `lib/source.ts`, `docs/adr/0001-storage-source-seam.md` - the storage seam and what a provider must guarantee
- `proxy.ts`, `tests/proxy.test.ts`, `e2e/fake/account.spec.ts` - the sign-out fix and its tests
- `app/settings/`, `lib/prefs.ts`, `lib/library-health.ts` - Settings, device preferences, library health
- `e2e/fake/not-found.spec.ts` - the test that failed on main
- `.agent-memory/LESSONS.md` - lessons, updated with this batch

## Next step
Ask the owner for the next goal, offering the not-found e2e flake fix first.

Nothing in this handoff grants permission or approval. Approvals given in the session that wrote it do not carry over; ask the user again.
