import { createHash } from "node:crypto";
import { denyPatterns, makeDenyMatcher } from "./paths";
import type { Snapshot } from "./source";
import type { Commit } from "./tree";

// Server only. The GitHub provider: the app reaches it through lib/source.ts, never directly.

const GITHUB_API = "https://api.github.com";
const DOWNLOAD_HOST = "raw.githubusercontent.com";
/** The one origin GitHub's download links are on (the CSP allows it: next.config.ts, through lib/source.ts). */
export const DOWNLOAD_ORIGIN = `https://${DOWNLOAD_HOST}`;
const TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 300;
const SNAPSHOT_TTL_MS = 60_000;
const CHANGES_TIMEOUT_MS = 3_000; // the home page streams them; a slow GitHub only leaves the section out
const CHANGES_COMMITS = 10;
const CHANGES_FAILURE_TTL_MS = 60_000; // after a failure, leave the section out for a minute instead of waiting on GitHub each load

/** A failed GitHub call. Carries only the status: never a URL, path or token, so it is safe to log. */
export class GitHubError extends Error {
  constructor(readonly status: number) {
    super(`GitHub API error ${status}`);
  }
}

/**
 * GitHub's answer header with an expiring token's expiry, such as `2027-01-31 12:00:00 UTC`; absent for one that does
 * not expire. Kept exactly as sent in the snapshot's `facts.tokenExpiration` (SnapshotFacts in lib/source.ts).
 */
export const TOKEN_EXPIRATION_HEADER = "github-authentication-token-expiration";

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);

/**
 * GitHub's API, or for tests only a fake GitHub on this machine (GITHUB_API_URL). The token goes with every
 * call, so only a plain-http loopback origin is accepted; anything else is ignored.
 */
export function apiBase(override = process.env.GITHUB_API_URL): string {
  if (!override) return GITHUB_API;
  try {
    const url = new URL(override);
    if (url.protocol === "http:" && LOOPBACK.has(url.hostname) && !url.username && !url.password) return url.origin;
  } catch {
    // not a URL: ignored
  }
  return GITHUB_API;
}

/**
 * A stable fingerprint of the configured repository, which the caches below are keyed by (lib/source.ts calls it the
 * source's `key`): a hash of the API's origin and DOCS_REPO. Never the token, and never the name in clear.
 */
export function githubKey(): string {
  return createHash("sha256").update(`github\n${apiBase()}\n${process.env.DOCS_REPO ?? ""}`).digest("hex").slice(0, 16);
}

function config() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.DOCS_REPO;
  // owner/name; "." or ".." would make the URL point at another API path
  if (!token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split("/").some((p) => p === "." || p === "..")) throw new GitHubError(500);
  return { token, repo };
}

/** GET with a timeout and one retry on a network error or 5xx. Every call here is a read. */
async function gh(path: string, accept = "application/vnd.github+json", timeout = TIMEOUT_MS): Promise<Response> {
  const { token } = config();
  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined;
    try {
      res = await fetch(`${apiBase()}${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28" },
        cache: "no-store",
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      // network error or timeout: retried below
    }
    if (res?.ok) return res;
    const status = res?.status ?? 504;
    if (attempt >= 1 || status < 500) throw new GitHubError(status);
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
  }
}

async function loadSnapshot(): Promise<Snapshot> {
  const { repo } = config();
  const head = await gh(`/repos/${repo}/commits/HEAD`, "application/vnd.github.sha");
  const commit = (await head.text()).trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new GitHubError(502);
  const body = (await (await gh(`/repos/${repo}/git/trees/${commit}?recursive=1`)).json()) as {
    tree: { path: string; type: string; mode: string; size?: number; sha?: string }[];
    truncated: boolean;
  };
  if (body.truncated) console.warn("repository tree truncated by GitHub; some files are not listed");
  const denied = makeDenyMatcher(denyPatterns());
  // regular files only: symlinks (120000) could point at a denied file, submodules are not files
  const regular = body.tree.filter((e) => e.type === "blob" && (e.mode === "100644" || e.mode === "100755"));
  const listed = regular.filter((e) => !denied(e.path));
  const files = listed.map((e) => ({ path: e.path, size: e.size ?? 0 }));
  const shas = new Map(listed.flatMap((e) => (typeof e.sha === "string" && /^[0-9a-f]{40}$/.test(e.sha) ? [[e.path, e.sha] as const] : [])));
  const facts = { loadedAt: Date.now(), truncated: body.truncated === true, hidden: regular.length - listed.length, tokenExpiration: head.headers.get(TOKEN_EXPIRATION_HEADER) };
  return { commit, files, shas, facts };
}

let cached: { key: string; at: number; value: Promise<Snapshot> } | undefined;

/** The listable files at the default branch's head, cached for a minute per server instance and repository. */
export function getSnapshot(now = Date.now()): Promise<Snapshot> {
  const key = githubKey();
  if (cached?.key !== key || now - cached.at > SNAPSHOT_TTL_MS) {
    const value = loadSnapshot();
    cached = { key, at: now, value };
    value.catch(() => {
      if (cached?.value === value) cached = undefined; // never cache a failure
    });
  }
  return cached.value;
}

export function clearSnapshotCache() {
  cached = undefined;
}

const SHA = /^[0-9a-f]{40}$/;
const json = "application/vnd.github+json";

async function loadChanges(commit: string): Promise<Commit[]> {
  const { repo } = config();
  if (!SHA.test(commit)) throw new GitHubError(502);
  const list = (await (await gh(`/repos/${repo}/commits?sha=${commit}&per_page=${CHANGES_COMMITS}`, json, CHANGES_TIMEOUT_MS)).json()) as { sha?: unknown }[];
  const shas = (Array.isArray(list) ? list : []).map((c) => c.sha).filter((s): s is string => typeof s === "string" && SHA.test(s));
  return Promise.all(
    shas.slice(0, CHANGES_COMMITS).map(async (sha) => {
      const body = (await (await gh(`/repos/${repo}/commits/${sha}`, json, CHANGES_TIMEOUT_MS)).json()) as {
        commit?: { committer?: { date?: unknown } };
        files?: { filename?: unknown; status?: unknown }[];
      };
      const date = body.commit?.committer?.date;
      return {
        date: typeof date === "string" ? date : "",
        paths: (body.files ?? []).filter((f) => f.status !== "removed" && typeof f.filename === "string").map((f) => f.filename as string),
      };
    }),
  );
}

let changes: { key: string; commit: string; value: Promise<Commit[]>; until: number } | undefined;

/**
 * The files touched by the last few commits up to `commit` (the snapshot's), newest first, removals left out.
 * At most 1 + 10 calls, made again only when the head commit (or the repository) changes, or a minute after a
 * failure (until then the failure is returned at once, so an outage doesn't hold every home page load). Paths are
 * unfiltered: callers keep only those in the snapshot.
 */
export function getRecentChanges(commit: string): Promise<Commit[]> {
  const key = githubKey();
  if (changes?.key !== key || changes.commit !== commit || Date.now() >= changes.until) {
    const value = loadChanges(commit);
    const entry = { key, commit, value, until: Infinity };
    changes = entry;
    value.catch(() => {
      entry.until = Date.now() + CHANGES_FAILURE_TTL_MS;
    });
  }
  return changes.value;
}

export function clearChangesCache() {
  changes = undefined;
}

/**
 * GitHub's short-lived download link for a file at `commit`. The link carries a token: never log it.
 * Callers must check the path against the snapshot first.
 */
export async function getDownloadUrl(path: string, commit: string): Promise<string> {
  const { repo } = config();
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const body = (await (await gh(`/repos/${repo}/contents/${encoded}?ref=${commit}`)).json()) as {
    type?: string;
    download_url?: string | null;
  };
  const url = body.type === "file" && body.download_url ? new URL(body.download_url) : null;
  const api = apiBase();
  const fromGitHub = url?.protocol === "https:" && url.hostname === DOWNLOAD_HOST;
  const fromFake = api !== GITHUB_API && url?.origin === api; // tests only: the fake serves the bytes too
  if (!url || !(fromGitHub || fromFake)) throw new GitHubError(502);
  return url.toString();
}
