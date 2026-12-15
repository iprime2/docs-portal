# 0001. One seam for the documents store

Status: Proposed (accepted when its pull request merges)
Date: 2026-12-15

## Context

- Twelve modules read the documents repository by calling `lib/github.ts` directly: the browse, duplicates, preview,
  storage and settings pages (its status and its library health), the recently-changed section, and the download,
  share and health route handlers; `lib/library-health.ts` took its `Snapshot` type from there too.
- The owner wants other stores later ("S3 or compatible, Dropbox"), not in this change, and settings stay in the
  environment only (the owner dropped taking the repository and token from the browser).
- Targets (AGENTS.md): security first; pages in under 2 s; downloads up to about 30 MB, whose bytes never pass
  through the app; about 99% availability; read-only; no backups (the store is the source of truth).
- Capacity: one owner, a few requests a minute. A listing costs 2 GitHub calls at most once a minute per server
  instance; recently changed costs 1 + 10 calls per new head commit; a download costs 1 call. Unchanged here.
- Constraints: no change a user can see (responses, URLs, audit lines, error pages, headers); share links bind
  a path to a git blob sha (`lib/share.ts`, token format v1) and links made before must keep opening; the CSP allows
  exactly one download host; without settings the app fails closed.

## Options

1. **Leave it.** Each new store adds a branch in every caller, including the share and download routes, which
   guard access. Costs nothing now; every store later touches twelve files.
2. **A `Source` interface in `lib/source.ts`.** `getSource()` returns the configured store, GitHub implements it,
   and pages and routes call only the seam. A few lines of mapping now; a store later is one file plus settings.
3. **A provider registry.** Self-registering providers, injected config objects, and caching in a generic layer.
   More parts than one provider needs, and it would change the GitHub code and its tests for no user-visible gain.

Option 2 is chosen. Sub-decisions:

| Question | Chosen | Instead of | Why |
|---|---|---|---|
| What `downloadUrl` takes | `(path, snapshot)` | `(path, version)` | GitHub's link needs the listing's commit, not the blob sha (no download link exists for a blob sha); a store with per-file versions reads them from `snapshot.shas`; a listed file without a blob sha still downloads, as today; the route tests check the exact call `getDownloadUrl(path, commit)` |
| A missing or odd file | rejects with a `SourceError` | `Promise<string \| null>` | today that is a failure (502); `null` would need a new branch and a new response in each route |
| Keeping it off the browser | "Server only" comment, as in `lib/share.ts` and `lib/audit.ts`, and `tests/source-boundary.test.ts` | `import "server-only"` | `next.config.ts` imports `lib/source.ts` for the download host, and `server-only` throws there (outside React's server bundle) and is not installed for Vitest |
| Settings | read from the environment at each call, as before | injected config objects | env is the only settings source; the existing tests stub env and replace `lib/github.ts`'s functions, checking their exact arguments, so they pass unchanged |
| Caches | stay in the provider, keyed by `key` | one cache in the seam | GitHub's caching is pinned by its tests; a later store can copy it, or a second store can justify moving it |
| Deny-list | applied by the seam to every snapshot too, and by the routes before they ask the source | provider only | a store that forgets it must still list and serve no denied file; GitHub keeps filtering as well |

## Decision

```ts
// lib/source.ts (server only)
export type Snapshot = { commit: string; files: RepoFile[]; shas: Map<string, string>; facts: SnapshotFacts };
export type SnapshotFacts = { loadedAt: number; truncated: boolean; hidden: number; tokenExpiration: string | null };

export interface Source {
  readonly key: string;            // stable fingerprint of the settings; caches are keyed by it
  readonly downloadOrigin: string; // the one origin download links are on; the CSP allows exactly this
  snapshot(): Promise<Snapshot>;   // listable files, deny-list applied, cached briefly
  downloadUrl(path: string, snapshot: Snapshot): Promise<string>; // short-lived link to that version
  recentChanges?(snapshot: Snapshot): Promise<Commit[]>;          // optional; without it the section is left out
}

export type SourceError = GitHubError;                      // carries a status only
export const isSourceError = (err: unknown): err is SourceError => …;
export function getSource(): Source;                        // only GitHub; never throws
```

- `Snapshot.shas` is each file's content version (GitHub: its git blob sha). `commit` is the listing's own version
  (GitHub: the head commit), which the provider gets back with the snapshot. The names stay GitHub's to keep this
  change small.
- `Snapshot.facts` is what the settings page and the home page's token warning tell about the listing, from the same
  reads: counts and dates only, never a name. The seam adds the files it hides itself to the provider's `hidden`.
- `key` for GitHub: the first 16 hex of SHA-256 over `github`, the API's origin and `DOCS_REPO`. Never the token,
  never the name in clear; a new token keeps the cache. The snapshot and recent-changes caches are keyed by it.
- `getSource()` reads `GITHUB_TOKEN`, `DOCS_REPO` and `GITHUB_API_URL` exactly as before (`apiBase` still accepts
  only an http loopback override). Without them every read rejects with status 500 and makes no request.
- `next.config.ts` takes `connect-src` and the share page's `form-action` from `getSource().downloadOrigin` at
  build time. For GitHub every header is byte for byte as before (`tests/source.test.ts`).
- Share links still bind a path to a git blob sha; a link made before this change opens after it
  (`tests/source.test.ts` keeps one).
- `tests/source-boundary.test.ts` fails if a module other than `lib/source.ts` imports a provider (a type-only import
  too), or if a client module reaches the seam or a provider through any chain of imports.

### What a provider must guarantee

1. **Read-only.** It only reads, with a credential that can only read the documents.
2. **Fail closed.** Missing or malformed settings make every read reject with a `SourceError` (status 500) before
   any request; `getSource()` never throws, and nothing falls back to another store or to anonymous access.
3. **Listing.** Regular files only (nothing that points elsewhere, such as symlinks), each path a form
   `isSafePath` accepts. The seam applies the deny-list again, so a provider may rely on it; listing denied files
   is still wrong.
4. **Versions.** `shas` maps each listed path to a content version: the same version means the same bytes. The
   duplicates page and share links rely on it. `lib/share.ts` accepts only 40-hex versions (git blob shas); a
   provider with other versions widens that check, and v1 links stay valid.
5. **Download links.** Short-lived (GitHub's last about 5 minutes), bound to the version the snapshot lists (or
   checked against it just before the link is made, with that window written down), only on `downloadOrigin`,
   readable cross-origin by the app's pages (previews and zips fetch them), carrying their own credential, and never
   logged. The bytes never pass through the app.
6. **Errors.** A failure carries only a status: no URL, path, file name or token in its message.
7. **Remote calls.** Each has a timeout and at most one retry, on a network error or 5xx (GitHub: 10 s; 3 s for
   recent changes). The listing is cached for about a minute per server instance, keyed by `key`.
8. **Settings.** From the environment only, listed in `.env.example`; no secret in `key` or in a log line.
9. **Facts.** `loadedAt`: when it read the listing (ms). `truncated`: true when it listed only part of the store.
   `hidden`: the regular files its own deny-list filter left out (0 if it relies on the seam's). `tokenExpiration`:
   its credential's expiry exactly as the store sent it, in a form `parseTokenExpiration` (`lib/library-health.ts`)
   reads (GitHub's header format or ISO 8601 without fractions), or null when it has none. Read in the same calls as
   the listing, never in calls of their own.

### Adding a provider (S3-compatible or Dropbox)

One new file, `lib/<store>.ts`, plus its settings. In `lib/source.ts`: choose it in `getSource()` from the
environment, map it onto the interface, and add its error class to `SourceError` and `isSourceError`. Add the file
to `tests/source-boundary.test.ts`'s providers and to the security workflow's list. Also, outside the interface: widen
`lib/share.ts`'s version check if the versions are not 40-hex, and make the text that names GitHub neutral (the
"Could not reach GitHub" notices and 502 body, Settings' "GitHub repository" and "GitHub token", and the home
page's token warning). Pages and the share and download
routes do not change.

## Consequences

- Easier: a new store is one file plus settings; the two tests keep every caller behind the seam and keep it off
  the browser.
- Costs: one indirection; for GitHub the deny-list runs twice, the second time once per cached snapshot (about
  15 to 25 ms for 5,000 paths, so about once a minute); the key's hash, a few microseconds a call.
- Accepted: `Snapshot` keeps GitHub's names (`commit`, `shas`), and the text still says GitHub. Rename them when a
  second store makes it worth touching every caller and test.
- Behaviour: none a user can see. One internal difference: the snapshot and recent-changes caches are keyed by the
  repository, so changing `DOCS_REPO` without a restart (only `next dev` reloads settings) no longer answers from
  the old repository's cache for up to a minute.

## Rollback

Revert the pull request. Nothing is stored or migrated: share links keep their format and blob shas, so links
made before, during or after keep opening across a revert, and the headers are identical. No point of no return.
