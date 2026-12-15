import { createElement, type ReactElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The settings page's library, sign-in and version sections, and the home page's token warning, with the real
// session check (lib/auth with Auth.js's `auth()` stubbed) and the real snapshot loader (lib/github with `fetch`
// stubbed, sending GitHub's token-expiry header). Made-up account, dates and files only.

const session = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: session.auth }) }));
vi.mock("next-auth/providers/github", () => ({ default: () => ({}) }));
vi.mock("next/cache", () => ({ io: async () => {} }));

const { LibraryHealth } = await import("@/app/settings/library-health");
const { default: SettingsPage } = await import("@/app/settings/page");
const { default: BrowsePage } = await import("@/app/browse/page");
const { clearChangesCache, clearSnapshotCache } = await import("@/lib/github");

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0); // 15 Dec 2026, 12:00 UTC
const OWNER = "1001";
const TOKEN = "made-up-token-value-1234";
const SHARE_SECRET = "made-up-share-link-key-0123456789abcdef";
const AUTH_SECRET = "made-up-auth-secret";
const COMMIT = "c".repeat(40);
const README = "https://github.com/iprime2/docs-portal";
const tree = (truncated = false) => ({
  truncated,
  tree: [
    { path: "letters", type: "tree", mode: "040000" },
    { path: "letters/one.pdf", type: "blob", mode: "100644", size: 1000 },
    { path: "letters/two.pdf", type: "blob", mode: "100644", size: 24 },
    { path: "notes.txt", type: "blob", mode: "100644", size: 0 },
    // hidden by the deny-list: counted, never named
    { path: ".hidden-file.txt", type: "blob", mode: "100644", size: 5 },
    { path: "letters/my-secret-plan.pdf", type: "blob", mode: "100644", size: 5 },
    { path: "private-area/diary.txt", type: "blob", mode: "100644", size: 5 },
    // not a regular file: neither listed nor counted as hidden
    { path: "letters/link.pdf", type: "blob", mode: "120000", size: 5 },
  ],
});
/** GitHub's format for the token-expiry header. */
const expiryHeader = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
function github({ status = 200, expiresIn = (30 * DAY + 3_600_000) as number | null, truncated = false } = {}) {
  const headers: Record<string, string> = expiresIn === null ? {} : { "GitHub-Authentication-Token-Expiration": expiryHeader(NOW + expiresIn) };
  return vi.fn<Fetch>(async (url) => {
    if (status !== 200) return new Response("nope", { status, headers });
    if (url.endsWith("/commits/HEAD")) return new Response(COMMIT, { headers });
    if (url.includes("/git/trees/")) return new Response(JSON.stringify(tree(truncated)), { headers });
    if (url.includes("/commits?")) return new Response("[]", { headers }); // the home page's "Recently changed"
    throw new Error("unexpected call");
  });
}

async function renderElement(element: ReactElement): Promise<string> {
  const stream = await renderToReadableStream(element);
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}
const settingsPage = () => renderElement(createElement(SettingsPage));
const homePage = () => renderElement(createElement(BrowsePage, { searchParams: Promise.resolve({}), params: Promise.resolve({}) }));
const redirectTarget = (e: unknown) => String((e as { digest?: string }).digest ?? "");
/** The text of a status row's value, or null when the page has no such row. */
const row = (html: string, term: string) =>
  html.match(new RegExp(`>${term}</dt><dd[^>]*>(.*?)</dd>`))?.[1]?.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() ?? null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("GITHUB_TOKEN", TOKEN);
  vi.stubEnv("DOCS_REPO", "made-up-user/made-up-docs");
  vi.stubEnv("ALLOWED_GITHUB_ID", OWNER);
  vi.stubEnv("DENY_PATTERNS", "private-area/**");
  vi.stubEnv("SHARE_SECRET", SHARE_SECRET);
  vi.stubEnv("AUTH_SECRET", AUTH_SECRET);
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
  clearSnapshotCache();
  clearChangesCache();
  session.auth.mockReset().mockResolvedValue({ githubId: OWNER, login: "made-up-owner", user: { name: "Made Up" }, expires: new Date(NOW + 7 * DAY).toISOString() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("settings: library, sign-in and version", () => {
  it.each([
    ["no session", null],
    ["another account", { githubId: "2002", login: "made-up-stranger" }],
  ])("sends %s to sign in, before asking GitHub", async (_, s) => {
    session.auth.mockResolvedValue(s);
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    expect(redirectTarget(await LibraryHealth().catch((e: unknown) => e))).toContain("/signin?callbackUrl=%2Fsettings");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shows the file count and size, the snapshot's age, the token's expiry and the hidden count, from the page's one snapshot", async () => {
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    const html = await settingsPage();
    expect(html).toContain(">Library</h2>");
    expect(row(html, "Files")).toBe("3 files · 1 KB");
    expect(row(html, "Updated")).toBe("just now");
    expect(row(html, "GitHub token")).toBe("Expires in 30 days 14 Jan 2027");
    expect(html).toMatch(/<time dateTime="2027-01-14T13:00:00.000Z"/);
    expect(row(html, "Hidden by the deny-list")).toBe("3 files");
    expect(html).not.toContain("File list"); // the truncated warning
    expect(fetch).toHaveBeenCalledTimes(2); // head commit and tree, shared with the status above: no call of its own
  });

  it("says how old the cached snapshot is", async () => {
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    expect(row(await settingsPage(), "Updated")).toBe("just now");
    vi.setSystemTime(NOW + 60_000); // still within the snapshot's minute
    expect(row(await settingsPage(), "Updated")).toBe("1 min ago");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("warns, with how to fix it, when the token expires within 14 days", async () => {
    vi.stubGlobal("fetch", github({ expiresIn: 5 * DAY + 60_000 }));
    const html = await settingsPage();
    expect(row(html, "GitHub token")).toMatch(/Expires in 5 days.*20 Dec 2026/);
    expect(html).toContain(`href="${README}#6-create-a-read-only-token-for-your-documents"`);
  });

  it.each([
    ["sends no expiry", null, "Does not expire"],
    ["sends an expiry it cannot read", "unreadable", "Unknown"],
  ])("says what it can when GitHub %s", async (_, expiry, text) => {
    const fetch = vi.fn<Fetch>(async (url) => {
      const headers: Record<string, string> = expiry === null ? {} : { "GitHub-Authentication-Token-Expiration": expiry };
      return url.endsWith("/commits/HEAD") ? new Response(COMMIT, { headers }) : new Response(JSON.stringify(tree()), { headers });
    });
    vi.stubGlobal("fetch", fetch);
    expect(row(await settingsPage(), "GitHub token")).toBe(text);
  });

  it("warns when GitHub sent only part of the file list", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", github({ truncated: true }));
    const html = await settingsPage();
    expect(row(html, "File list")).toMatch(/^Incomplete .*some files are not listed/);
  });

  it("names no file, folder, repository, token or secret", async () => {
    vi.stubGlobal("fetch", github());
    const html = await settingsPage();
    for (const hidden of [TOKEN, SHARE_SECRET, AUTH_SECRET, OWNER, "made-up-user", "made-up-docs", "letters", "one.pdf", "notes", "hidden-file", "my-secret", "private-area", "diary"]) {
      expect(html, hidden).not.toContain(hidden);
    }
  });

  it.each([401, 404, 503])("says GitHub could not be reached, and still shows the sign-in and version, when it answers %i", async (status) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", github({ status }));
    const html = await settingsPage();
    expect(row(html, "GitHub")).toMatch(/Could not reach GitHub/);
    expect(html).toContain(`href="${README}#6-create-a-read-only-token-for-your-documents"`);
    for (const term of ["Files", "GitHub token", "Hidden by the deny-list"]) expect(row(html, term), term).toBeNull();
    expect(row(html, "Signed in until")).toMatch(/22 Dec 2026/);
    expect(row(html, "Version")).toMatch(/^local\b/);
    expect(log).not.toHaveBeenCalled();
  });

  it("says when this sign-in ends and that each visit renews it", async () => {
    vi.stubGlobal("fetch", github());
    const html = await settingsPage();
    expect(row(html, "Signed in until")).toBe("22 Dec 2026 Each visit renews it for 7 days");
    expect(html).toMatch(/<time dateTime="2026-12-22T12:00:00.000Z"/);
  });

  it("falls back to the rule when the session carries no readable expiry", async () => {
    session.auth.mockResolvedValue({ githubId: OWNER, login: "made-up-owner", expires: "not a date" });
    vi.stubGlobal("fetch", github());
    expect(row(await settingsPage(), "Signed in until")).toMatch(/^7 days after your last visit/);
  });

  it("explains how to sign out everywhere, in text only, with share links' own key when they are on", async () => {
    vi.stubGlobal("fetch", github());
    const on = await settingsPage();
    const howTo = on.slice(on.indexOf(">Sign-in</h2>"));
    expect(howTo).toMatch(/set a new .*AUTH_SECRET.* in Vercel and redeploy/);
    expect(howTo).toContain("SHARE_SECRET");
    expect(howTo).toContain(`href="${README}#operate-it"`);
    expect((howTo.slice(0, howTo.indexOf(">App</h2>")).match(/<button/g) ?? []).length).toBe(0);

    vi.stubEnv("SHARE_SECRET", "");
    const off = await settingsPage();
    expect(off.slice(off.indexOf(">Sign-in</h2>"))).not.toContain("SHARE_SECRET");
  });

  it("shows the deployed commit, short", async () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef0123456789abcdef0123456789abcdef01");
    vi.stubGlobal("fetch", github());
    expect(row(await settingsPage(), "Version")).toMatch(/^abcdef0\b/);
  });
});

describe("home page token warning", () => {
  const banner = (html: string) => html.match(/<div role="status"[^>]*>.*?<\/div>/)?.[0] ?? null;

  it.each([
    ["5 days", 5 * DAY + 60_000, /expires in 5 days \(20 Dec 2026\)/],
    ["14 days", 14 * DAY + 60_000, /expires in 14 days \(29 Dec 2026\)/],
    ["less than a day", 3_600_000, /expires in less than a day \(15 Dec 2026\)/],
  ])("shows when %s are left, linking to the README's token step", async (_, expiresIn, text) => {
    vi.stubGlobal("fetch", github({ expiresIn }));
    const html = await homePage();
    const note = banner(html);
    expect(note).toMatch(text);
    expect(note).toContain(`href="${README}#6-create-a-read-only-token-for-your-documents"`);
    expect(note).not.toContain(TOKEN);
    expect(html).toContain("Your documents"); // the rest of the home page is there
  });

  it.each([
    ["15 days are left", 15 * DAY + 60_000],
    ["the token does not expire", null],
  ])("stays away when %s", async (_, expiresIn) => {
    vi.stubGlobal("fetch", github({ expiresIn }));
    const html = await homePage();
    expect(banner(html)).toBeNull();
    expect(html).not.toContain("GitHub token");
  });

  it("is not shown when GitHub cannot be reached (the error says so)", async () => {
    vi.stubGlobal("fetch", github({ status: 503 }));
    const html = await homePage();
    expect(html).toContain("Could not reach GitHub");
    expect(banner(html)).toBeNull();
  });
});

