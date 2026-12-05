# Security

## Report a vulnerability
Please report it privately: open this repository's **Security** tab and click **Report a vulnerability**. Don't open
a public issue. You'll get a reply within a week.

## What protects this code
- Only the owner can merge into `main`, and every change arrives as a pull request.
- Every pull request runs CI (lint, types, unit and end-to-end tests, build) and the `Security` workflow:
  - **dependencies:** the lockfile may pull only from the npm registry, each package with a sha512 hash; install
    scripts stay off (`.npmrc`); `npm audit signatures` checks registry signatures; `npm audit` fails on high or
    critical advisories; new dependencies in the pull request are checked for vulnerabilities and known malware.
  - **codeql:** GitHub's code scanning with the security-extended queries.
  - **sensitive-files:** lists changes to files that guard sign-in, served files, the build, CI or coding agents
    (`.claude/`, `AGENTS.md`, `CLAUDE.md`) for a line-by-line review.
- GitHub Actions are pinned to full commit SHAs with least-privilege tokens; Dependabot proposes updates monthly,
  holding back releases younger than a week.

These checks catch known-bad dependencies, common vulnerabilities and leaked secrets. They cannot prove a change is
harmless, so the owner reads every pull request before merging it.
