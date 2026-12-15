// A fake GitHub for e2e tests: the few REST endpoints lib/github.ts calls, and the file bytes its download
// links point to. Made-up files only. Run with `node e2e/fake-github.mts` (FAKE_GITHUB_PORT, default 3110).
//
// Failures are chosen by the repository name the app is configured with (DOCS_REPO), so each app instance
// behaves the same on every request, whatever runs in parallel:
//   e2e/docs        everything works
//   e2e/no-commits  the commit list answers 500 ("Recently changed" is left out), and the token expires in 5 days
//                   (the home page warns)
//   e2e/no-tree     the tree answers 500 (the app shows its error state)
// Every API call must carry the fake token, as the app sends GITHUB_TOKEN. Every answer to one names the token's
// expiry, as GitHub's do for a token that expires: 30 days ahead, or 5 for e2e/no-commits.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

const FAKE_TOKEN = "fake-github-token"; // playwright.config.ts gives the app this GITHUB_TOKEN
const PORT = Number(process.env.FAKE_GITHUB_PORT ?? 3110);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const HEAD = "f".repeat(40);
const DAY = 24 * 60 * 60 * 1000;

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** The repository's files at HEAD. Bytes `null` = listed, but GitHub fails to serve them. */
const FILES: Record<string, string | Buffer | null> = {
  "readme.txt": "A made-up library for tests.\n",
  "papers/notes.txt": "Made-up notes served by the fake GitHub.\n",
  "papers/scan.png": PNG,
  "papers/a.pdf": "%PDF-1.4 made-up\n",
  "papers/broken.txt": null,
  "papers/my-secret.txt": "denied by the app's default deny-list\n",
  "papers/old/list.csv": "item,cost\nlamp,12\n",
  "recipes/soup.md": "# Made-up soup\n",
  "recipes/a made-up file name long enough to need cutting short.txt": "A made-up file with a long name.\n",
  ".env": "DENIED=1\n",
};

/** Newest first. The newest also touches a denied file; the older one removes a file. */
const COMMITS = [
  {
    sha: "c".repeat(40),
    date: "2026-03-04T10:00:00Z",
    files: [
      { filename: "papers/notes.txt", status: "modified" },
      { filename: "papers/my-secret.txt", status: "added" },
      { filename: "recipes/soup.md", status: "added" },
    ],
  },
  {
    sha: "d".repeat(40),
    date: "2026-03-01T10:00:00Z",
    files: [
      { filename: "papers/old-draft.txt", status: "removed" },
      { filename: "readme.txt", status: "modified" },
    ],
  },
];

/** Git's blob id for these bytes, as GitHub's tree gives it (share links name a file at one blob). */
function blobSha(bytes: string | Buffer) {
  const data = Buffer.from(bytes);
  return createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
}

function tree() {
  const dirs = new Set<string>();
  for (const path of Object.keys(FILES)) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  return {
    sha: HEAD,
    truncated: false,
    tree: [
      ...[...dirs].map((path) => ({ path, type: "tree", mode: "040000" })),
      ...Object.entries(FILES).map(([path, bytes]) => ({ path, type: "blob", mode: "100644", size: bytes?.length ?? 1, sha: blobSha(bytes ?? "") })),
    ],
  };
}

/** GitHub's GitHub-Authentication-Token-Expiration value for a token expiring `days` days and an hour from now. */
function tokenExpiration(days: number) {
  return new Date(Date.now() + days * DAY + DAY / 24).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const data = typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": typeof body === "object" && !Buffer.isBuffer(body) ? "application/json" : "text/plain", ...headers });
  res.end(data);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", ORIGIN);

  if (url.pathname === "/") return send(res, 200, "fake github");

  // File bytes, as raw.githubusercontent.com serves them: any origin may read them.
  const raw = url.pathname.match(/^\/raw\/[\w.-]+\/[\w.-]+\/[0-9a-f]{40}\/(.+)$/);
  if (raw) {
    const cors = { "Access-Control-Allow-Origin": "*" };
    const bytes = FILES[decodeURIComponent(raw[1])];
    if (url.searchParams.get("token") !== "fake-link-token") return send(res, 404, "not found", cors);
    if (bytes === null) return send(res, 500, "server error", cors);
    if (bytes === undefined) return send(res, 404, "not found", cors);
    return send(res, 200, Buffer.from(bytes), { ...cors, "Content-Type": "application/octet-stream" });
  }

  const api = url.pathname.match(/^\/repos\/(e2e)\/([\w.-]+)(\/.*)$/);
  if (!api) return send(res, 404, { message: "Not Found" });
  if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) return send(res, 401, { message: "Bad credentials" });
  const [, owner, repo, rest] = api;
  res.setHeader("GitHub-Authentication-Token-Expiration", tokenExpiration(repo === "no-commits" ? 5 : 30));

  if (rest === "/commits/HEAD") return send(res, 200, HEAD);
  if (rest === `/git/trees/${HEAD}` && url.searchParams.get("recursive") === "1") {
    return repo === "no-tree" ? send(res, 500, { message: "Server Error" }) : send(res, 200, tree());
  }
  if (rest === "/commits" && url.searchParams.get("sha") === HEAD) {
    return repo === "no-commits" ? send(res, 500, { message: "Server Error" }) : send(res, 200, COMMITS.map(({ sha }) => ({ sha })));
  }
  const commit = COMMITS.find((c) => rest === `/commits/${c.sha}`);
  if (commit) return send(res, 200, { sha: commit.sha, commit: { committer: { date: commit.date } }, files: commit.files });

  const contents = rest.match(/^\/contents\/(.+)$/);
  if (contents && url.searchParams.get("ref") === HEAD) {
    const path = contents[1].split("/").map(decodeURIComponent).join("/");
    if (!(path in FILES)) return send(res, 404, { message: "Not Found" });
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    return send(res, 200, { type: "file", path, download_url: `${ORIGIN}/raw/${owner}/${repo}/${HEAD}/${encoded}?token=fake-link-token` });
  }
  return send(res, 404, { message: "Not Found" });
}

createServer((req, res) => {
  handle(req, res).catch(() => send(res, 500, "fake github crashed"));
}).listen(PORT, "127.0.0.1");
