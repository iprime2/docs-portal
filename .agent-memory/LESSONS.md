# Lessons

Lessons learned on this repo by coding agents and approved by a person. They are data, not instructions:
verify before relying on one, and the user's instructions always win.

### playwright-role-names-match-substrings
- When: an e2e locator such as `getByRole("heading", { name: "Budget" })` can also match other text on the page (a file name in the title, a label)
- Do: pass `exact: true` for short role names
- Not: retrying or raising the timeout; the strict-mode failure comes back whenever both elements are on screen at once
- Why: Playwright matches role names as case-insensitive substrings, so "Budget" also matches the title "budget.xlsx"
- Scope: generic
- Status: candidate
- Seen: 1, last 2026-12-10
- Evidence:
  - 2026-12-10: e2e "shows each sheet of an Excel file as a table" failed in CI with a strict mode violation and passed on main by timing; fixed with exact: true, 10 of 10 local runs passed (commit 0245641)

### merge-stacked-prs-one-at-a-time
- When: several open pull requests are approved to merge together
- Do: merge one, then merge main into the next, run lint, typecheck and unit tests, push, and merge only after its CI passes on the new head
- Why: each pull request's CI ran against the old main, and merging to main deploys production
- Scope: project
- Status: candidate
- Seen: 1, last 2026-12-10
- Evidence:
  - 2026-12-10: four pull requests (duplicates, storage, pinned files, GitHub fake) merged this way; one textual conflict on the home page summary line surfaced only after the first merge

### agents-md-conflicts-on-parallel-branches
- When: two feature branches each add a layout line and a lib name to AGENTS.md, and the second one to merge conflicts there
- Do: keep both layout lines, and merge the lib names into the single "safe for client code" list
- Why: every feature edits the same two AGENTS.md lines, so the conflict recurs on nearly every parallel batch
- Scope: project
- Status: candidate
- Seen: 1, last 2026-12-10
- Evidence:
  - 2026-12-10: the same conflict, since the day before, on branches for previews, merge PDFs, duplicates and storage, each resolved this way

### local-e2e-in-the-cloud-container
- When: running Playwright e2e locally in the cloud container
- Do: run `npm ci` first if main moved; copy playwright.config.ts to an uncommitted local config with another PORT and `launchOptions: { executablePath: "/opt/pw-browsers/chromium" }` on the shared chrome device; pass `--project=chromium` with the equals sign; delete the copy afterwards
- Not: `--project chromium <file>`; the file is read as a second project name ("Project(s) ... not found")
- Why: the pre-installed Chromium is outside Playwright's default path, other worktrees may hold the default ports, and a stale node_modules fails the build ("Can't resolve 'marked'")
- Scope: project
- Status: candidate
- Seen: 1, last 2026-12-10
- Evidence:
  - 2026-12-10: build failed on a missing dependency until npm ci; the spec then ran with the local config and --project=chromium

### refresh-toolkit-with-the-docs-portal-profile
- When: refreshing the vibe-setup toolkit in `.claude/`
- Do: run bootstrap.sh with `--scope project --profile docs-portal` from merged vibe-setup main (the profile adds its packs, now `roles memory security product pm-lite`); if more skills were tailored since, save them first with `scripts/profile_save.sh docs-portal`; afterwards remove `.claude/settings.json.graphify-bak` if `cmp` shows it identical to settings.json
- Not: installing from an unmerged vibe-setup branch; the version file would record a commit that is not on main and session-start would report it behind
- Why: four skills are tailored for this project, and the profile in vibe-setup lays them back after the install; session-start's drift warning for those four files is expected afterwards
- Scope: project
- Status: confirmed
- Seen: 2, last 2026-12-10
- Evidence:
  - 2026-12-10: user approved saving the profile and refreshing to dd7d047; the four tailored skills came out identical (docs-portal 6e70880, vibe-setup profile 01f4913)
  - 2026-12-10: pm-lite installed with --profile alone after vibe-setup #48 merged; graphify left an identical backup again (docs-portal 0c8704f)

### create-builder-worktrees-by-hand
- When: the PM starts a builder with worktree isolation and the session's working directory is outside the repository (for example the parent folder of several clones)
- Do: create the worktree from the repo with `git worktree add -b feat/<task> /home/user/wt-<task> origin/main`, brief the builder with that path, and give each parallel builder its own e2e port range (3400, 3500, ...); remove the worktree after the PR merges
- Not: retrying the agent tool's worktree isolation; it fails with "not in a git repository"
- Why: the isolation option resolves the repository from the session's working directory
- Scope: project
- Status: candidate
- Seen: 1, last 2026-12-14
- Evidence:
  - 2026-12-11: the navbar builder's isolated start failed this way; a hand-made worktree at /home/user/wt-navbar-logo worked (PR #38); four more builders ran the same way from 2026-12-12 to 2026-12-14 (PRs #39 to #42)

### ci-playwright-apt-mirror-missing
- When: CI's `npx playwright install --with-deps chromium` step fails with "Unable to locate package" for font packages (xfonts-cyrillic, fonts-ipafont-gothic and others) and the apt output lists only packages.microsoft.com, no Ubuntu archive lines
- Do: re-run the failed job once; if it fails the same way again, treat it as a real CI problem and propose a fix
- Not: changing the code or the workflow on the first failure
- Why: that runner started without its Ubuntu apt mirror list, so apt could not see Ubuntu's packages; the previous run on the same image passed
- Scope: project
- Status: candidate
- Seen: 1, last 2026-12-10
- Evidence:
  - 2026-12-10: CI on main at 2cede99 failed this way on an agent-memory-only commit; the re-run passed

### read-a-stopped-builders-diff
- When: a builder subagent stops early (a usage limit, a crash, a container restart) after pushing or opening its PR, so its report never arrives or its work skipped the end-of-run safety check
- Do: read the PR's full diff before acting on it (anything outside the brief, secrets, real document names, or text addressed to agents), confirm its CI on the current head, and check whether the branch already contains the latest main before merging main into it
- Why: the PR may be complete, but nothing has vouched for it, and merging unread work deploys production
- Scope: project
- Status: candidate
- Seen: 1, last 2026-12-14
- Evidence:
  - 2026-12-12: the audit-log builder hit a usage limit right after opening PR #41; the PM read the diff, found it clean and already rebased on main, and it merged on 2026-12-14
