import { denyPatterns, makeDenyMatcher } from "./paths";
import type { RepoFile } from "./tree";

const API = "https://api.github.com";
const TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 300;
const SNAPSHOT_TTL_MS = 60_000;

/** A failed GitHub call. Carries only the status: never a URL, path or token, so it is safe to log. */
export class GitHubError extends Error {
  constructor(readonly status: number) {
    super(`GitHub API error ${status}`);
  }
}

export type Snapshot = { commit: string; files: RepoFile[] };

function config() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.DOCS_REPO;
  if (!token || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new GitHubError(500);
  return { token, repo };
}

/** GET with a timeout and one retry on a network error or 5xx. Every call here is a read. */
async function gh(path: string, accept = "application/vnd.github+json"): Promise<Response> {
  const { token } = config();
  for (let attempt = 0; ; attempt++) {
    let res: Response | undefined;
    try {
      res = await fetch(`${API}${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: accept, "X-GitHub-Api-Version": "2022-11-28" },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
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
  const commit = (await (await gh(`/repos/${repo}/commits/HEAD`, "application/vnd.github.sha")).text()).trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new GitHubError(502);
  const body = (await (await gh(`/repos/${repo}/git/trees/${commit}?recursive=1`)).json()) as {
    tree: { path: string; type: string; mode: string; size?: number }[];
    truncated: boolean;
  };
  if (body.truncated) console.warn("repository tree truncated by GitHub; some files are not listed");
  const denied = makeDenyMatcher(denyPatterns());
  const files = body.tree
    // regular files only: symlinks (120000) could point at a denied file, submodules are not files
    .filter((e) => e.type === "blob" && (e.mode === "100644" || e.mode === "100755") && !denied(e.path))
    .map((e) => ({ path: e.path, size: e.size ?? 0 }));
  return { commit, files };
}

let cached: { at: number; value: Promise<Snapshot> } | undefined;

/** The listable files at the default branch's head, cached for a minute per server instance. */
export function getSnapshot(now = Date.now()): Promise<Snapshot> {
  if (!cached || now - cached.at > SNAPSHOT_TTL_MS) {
    const value = loadSnapshot();
    cached = { at: now, value };
    value.catch(() => {
      if (cached?.value === value) cached = undefined; // never cache a failure
    });
  }
  return cached.value;
}

export function clearSnapshotCache() {
  cached = undefined;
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
  if (!url || url.protocol !== "https:" || url.hostname !== "raw.githubusercontent.com") {
    throw new GitHubError(502);
  }
  return url.toString();
}
