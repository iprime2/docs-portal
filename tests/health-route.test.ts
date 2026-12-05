import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
const github = vi.hoisted(() => ({ getSnapshot: vi.fn() }));
vi.mock("@/lib/github", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github")>()),
  ...github,
}));

const { GET } = await import("@/app/api/health/route");
const { GitHubError } = await import("@/lib/github");

beforeEach(() => vi.resetAllMocks());

describe("GET /api/health", () => {
  it("answers 200 when the repository can be listed, without listing anything", async () => {
    github.getSnapshot.mockResolvedValue({ commit: "c".repeat(40), files: [{ path: "papers/a.pdf", size: 1 }] });
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 503 with no details when GitHub fails, e.g. an expired token", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    github.getSnapshot.mockRejectedValue(new GitHubError(401));
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("unavailable");
    expect(log).toHaveBeenCalledWith("health check failed", 401);
    log.mockRestore();
  });
});
