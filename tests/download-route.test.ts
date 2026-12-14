import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ isOwnerSession: vi.fn() }));
const github = vi.hoisted(() => ({ getSnapshot: vi.fn(), getDownloadUrl: vi.fn() }));

vi.mock("@/lib/auth", () => auth);
vi.mock("@/lib/github", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github")>()),
  ...github,
}));

const { GET } = await import("@/app/api/download/route");
const { GitHubError } = await import("@/lib/github");

const COMMIT = "b".repeat(40);
const get = (path?: string) =>
  GET(new NextRequest(`http://localhost/api/download${path === undefined ? "" : `?path=${encodeURIComponent(path)}`}`));

beforeEach(() => {
  vi.resetAllMocks();
  auth.isOwnerSession.mockResolvedValue(true);
  github.getSnapshot.mockResolvedValue({ commit: COMMIT, files: [{ path: "papers/a b.pdf", size: 1 }] });
  github.getDownloadUrl.mockResolvedValue("https://raw.githubusercontent.com/x?token=t");
});

describe("GET /api/download", () => {
  it("refuses anyone but the owner, before touching GitHub", async () => {
    auth.isOwnerSession.mockResolvedValue(false);
    const res = await get("papers/a b.pdf");
    expect(res.status).toBe(401);
    expect(github.getSnapshot).not.toHaveBeenCalled();
  });

  it("redirects the owner to GitHub's link for a listed file", async () => {
    const res = await get("papers/a b.pdf");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://raw.githubusercontent.com/x?token=t");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(github.getDownloadUrl).toHaveBeenCalledWith("papers/a b.pdf", COMMIT);
  });

  it.each([undefined, "", "../secret", "/papers/a b.pdf", "papers/missing.pdf", ".env"])(
    "answers 404 for %j without asking GitHub for a link",
    async (path) => {
      const res = await get(path);
      expect(res.status).toBe(404);
      expect(github.getDownloadUrl).not.toHaveBeenCalled();
    },
  );

  it("answers 502 and logs GitHub's status, but no path, when GitHub fails", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    github.getDownloadUrl.mockRejectedValue(new GitHubError(503));
    const res = await get("papers/a b.pdf");
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(log.mock.calls[0][0] as string)).toMatchObject({ audit: 1, event: "download_failed", status: 503 });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/papers|a b|pdf/);
    log.mockRestore();
  });

  it("answers 502 and logs no status, and no error text, for an error in the app", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    github.getSnapshot.mockRejectedValue(new TypeError("cannot read papers/a b.pdf"));
    expect((await get("papers/a b.pdf")).status).toBe(502);
    expect(log.mock.calls.map(([line]) => Object.keys(JSON.parse(line as string)))).toEqual([["audit", "event", "at"]]);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/papers|a b|pdf|cannot/);
    log.mockRestore();
  });
});
