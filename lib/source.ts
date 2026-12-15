import { DOWNLOAD_ORIGIN, getDownloadUrl, getRecentChanges, getSnapshot, githubKey, GitHubError } from "./github";
import { denyPatterns, makeDenyMatcher } from "./paths";
import type { Commit, RepoFile } from "./tree";

/**
 * Server only. The one way the app reads the documents store: pages and route handlers call `getSource()`, never a
 * provider (tests/source-boundary.test.ts). Only GitHub exists (lib/github.ts). What a provider must guarantee, and
 * how to add one: docs/adr/0001-storage-source-seam.md.
 */

/**
 * The listable files at one moment, deny-list applied. `shas`: each listed file's content version (GitHub: its git
 * blob id; the same version is the same bytes), kept beside `files` so it is never sent to the browser; share links
 * and the duplicates page rely on it. `commit`: the listing's own version (GitHub: the head commit), which the
 * provider gets back with the snapshot. `facts`: what the settings page tells about it.
 */
export type Snapshot = { commit: string; files: RepoFile[]; shas: Map<string, string>; facts: SnapshotFacts };

/**
 * About a snapshot, from the same reads (lib/library-health.ts shows them; counts and dates only): when the provider
 * read it (ms), whether the store cut the listing short, how many regular files the deny-list hides (a count, never a
 * name; the seam adds those it hides itself), and the store's token's expiry exactly as the store sent it (GitHub:
 * its `GitHub-Authentication-Token-Expiration` header), in a form `parseTokenExpiration` reads, else the settings
 * page calls it unknown; null when the store sent none or its credential does not expire.
 */
export type SnapshotFacts = { loadedAt: number; truncated: boolean; hidden: number; tokenExpiration: string | null };

/** The configured documents store. Read-only: nothing here writes to it. */
export interface Source {
  /** A stable fingerprint of the store's settings, which its caches are keyed by: a hash, never a secret or a name. */
  readonly key: string;
  /** The one origin its download links are on; next.config.ts allows exactly this in the CSP. */
  readonly downloadOrigin: string;
  /** The listable files, cached briefly. Rejects with a SourceError when the store fails or is not configured. */
  snapshot(): Promise<Snapshot>;
  /**
   * A short-lived link on `downloadOrigin` to the bytes of `path` at the version `snapshot` lists for it; the bytes
   * never pass through the app. The link carries a credential: never log it. Callers check `path` against the
   * deny-list and `snapshot` first.
   */
  downloadUrl(path: string, snapshot: Snapshot): Promise<string>;
  /** Optional: the paths the newest changes touched, newest first, unfiltered. Without it the home page leaves that out. */
  recentChanges?(snapshot: Snapshot): Promise<Commit[]>;
}

/** A provider's failure: it carries the store's status (an HTTP status), and its message names no file, link or token. */
export type SourceError = GitHubError;

export const isSourceError = (err: unknown): err is SourceError => err instanceof GitHubError;

let checked: { raw: Snapshot; deny: string | undefined; safe: Snapshot } | undefined;

/**
 * The deny-list again, above the provider, so no provider can list or serve a denied file; worked out once per
 * provider snapshot. The routes check a requested path against it too, before asking the source. What it hides is
 * counted in `facts.hidden` with what the provider hid, so the count stays true for a provider that relies on it.
 */
function withoutDenied(raw: Snapshot): Snapshot {
  const deny = process.env.DENY_PATTERNS;
  if (checked?.raw !== raw || checked.deny !== deny) {
    const denied = makeDenyMatcher(denyPatterns(deny));
    const files = raw.files.filter((f) => !denied(f.path));
    const hidden = raw.files.length - files.length;
    const safe =
      hidden === 0
        ? raw
        : {
            ...raw,
            files,
            shas: new Map([...raw.shas].filter(([path]) => !denied(path))),
            facts: { ...raw.facts, hidden: raw.facts.hidden + hidden },
          };
    checked = { raw, deny, safe };
  }
  return checked.safe;
}

/**
 * The configured store. Only GitHub exists, so there is nothing to choose yet; a second provider is chosen here, from
 * the environment. Never throws: without its settings, every read fails closed with status 500, as before.
 */
export function getSource(): Source {
  return {
    key: githubKey(),
    downloadOrigin: DOWNLOAD_ORIGIN,
    snapshot: async () => withoutDenied(await getSnapshot()),
    downloadUrl: (path, snapshot) => getDownloadUrl(path, snapshot.commit),
    recentChanges: (snapshot) => getRecentChanges(snapshot.commit),
  };
}
