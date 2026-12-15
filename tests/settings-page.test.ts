import { createElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The settings page and the bar's account menu with the real session check (lib/auth with Auth.js's `auth()`
// stubbed) and the real snapshot loader (lib/github with `fetch` stubbed). Made-up account and files only.

const session = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, auth: session.auth }) }));
vi.mock("next-auth/providers/github", () => ({ default: () => ({}) }));
vi.mock("next/cache", () => ({ io: async () => {} }));

const { Settings } = await import("@/app/settings/settings");
const { default: SettingsPage } = await import("@/app/settings/page");
const { clearSnapshotCache } = await import("@/lib/github");

const OWNER = "1001";
const LOGIN = "made-up-owner";
const AVATAR = "https://avatars.githubusercontent.com/u/1001?v=4";
const SHARE_SECRET = "made-up-share-link-key-0123456789abcdef";
const COMMIT = "c".repeat(40);
const tree = { truncated: false, tree: [{ path: "letters/one.pdf", type: "blob", mode: "100644", size: 10 }] };
const owner = (extra: Record<string, unknown> = {}) => ({ githubId: OWNER, login: LOGIN, user: { name: "Made Up", image: AVATAR }, ...extra });

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const respond = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const github = (status = 200) =>
  vi.fn<Fetch>(async (url) => {
    if (status !== 200) return respond("nope", status);
    if (url.endsWith("/commits/HEAD")) return respond(COMMIT);
    if (url.includes("/git/trees/")) return respond(tree);
    throw new Error("unexpected call");
  });
const render = async () => renderToStaticMarkup(await Settings());
/** The whole page with its bar, as Next streams it to the owner. */
async function renderPage(): Promise<string> {
  const stream = await renderToReadableStream(createElement(SettingsPage));
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}
const redirectTarget = (e: unknown) => String((e as { digest?: string }).digest ?? "");

beforeEach(() => {
  vi.stubEnv("GITHUB_TOKEN", "test-token");
  vi.stubEnv("DOCS_REPO", "made-up-user/made-up-docs");
  vi.stubEnv("ALLOWED_GITHUB_ID", OWNER);
  vi.stubEnv("SHARE_SECRET", SHARE_SECRET);
  vi.stubEnv("AUTH_SECRET", "made-up-auth-secret");
  clearSnapshotCache();
  session.auth.mockReset().mockResolvedValue(owner());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("settings page", () => {
  it.each([
    ["no session", null],
    ["another account", { githubId: "2002", login: "made-up-stranger" }],
    ["a session without an ID", { login: LOGIN }],
  ])("sends %s to sign in, before asking GitHub", async (_, s) => {
    session.auth.mockResolvedValue(s);
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    const error = await render().catch((e: unknown) => e);
    expect(redirectTarget(error)).toContain("/signin?callbackUrl=%2Fsettings");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses everyone when no owner is configured", async () => {
    vi.stubEnv("ALLOWED_GITHUB_ID", "");
    vi.stubGlobal("fetch", github());
    expect(redirectTarget(await render().catch((e: unknown) => e))).toContain("/signin?");
  });

  it("shows who is signed in, a reachable repository and share links on, from the one snapshot", async () => {
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    const html = await render();
    expect(html).toMatch(/Signed in as<\/dt><dd[^>]*>made-up-owner/);
    expect(html).toContain("GitHub repository");
    expect(html).toContain("Reachable");
    expect(html).toMatch(/Share links<\/dt><dd[^>]*>On</);
    expect(html).toContain("environment variables");
    expect(html).toContain('href="https://github.com/iprime2/docs-portal#7-add-the-settings-to-vercel"');
    expect(html).toMatch(/<button[^>]*>.*Sign out<\/button>/);
    expect(fetch).toHaveBeenCalledTimes(2); // head commit and tree: the snapshot pages already use
    await render();
    expect(fetch).toHaveBeenCalledTimes(2); // and its one-minute cache
  });

  it("shows no secret, ID, repository or file name", async () => {
    vi.stubGlobal("fetch", github());
    const html = await render();
    for (const hidden of [SHARE_SECRET, "made-up-auth-secret", "test-token", "made-up-user", "made-up-docs", "letters", "one.pdf", OWNER]) {
      expect(html, hidden).not.toContain(hidden);
    }
  });

  it.each([401, 404, 503])("says GitHub cannot be reached, and logs nothing, when it answers %i", async (status) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", github(status));
    const html = await render();
    expect(html).toContain("Cannot be reached right now");
    expect(html).not.toContain("Reachable");
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("says GitHub cannot be reached when it is not configured", async () => {
    vi.stubEnv("GITHUB_TOKEN", "");
    const fetch = github();
    vi.stubGlobal("fetch", fetch);
    expect(await render()).toContain("Cannot be reached right now");
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["unset", ""],
    ["too short", "short"],
    ["the same as AUTH_SECRET", "made-up-auth-secret"],
  ])("shows share links off when SHARE_SECRET is %s", async (_, secret) => {
    vi.stubEnv("SHARE_SECRET", secret);
    vi.stubEnv("AUTH_SECRET", secret === "made-up-auth-secret" ? secret : "another-made-up-auth-secret");
    vi.stubGlobal("fetch", github());
    expect(await render()).toMatch(/Share links<\/dt><dd[^>]*>Off</);
  });

  it("names the account by its GitHub name for a session from before logins were kept", async () => {
    session.auth.mockResolvedValue(owner({ login: undefined }));
    vi.stubGlobal("fetch", github());
    expect(await render()).toMatch(/Signed in as<\/dt><dd[^>]*>Made Up/);
  });
});

describe("this device's section", () => {
  beforeEach(() => vi.stubGlobal("fetch", github()));

  it("renders on the server with nothing stored: no counts, System chosen, and says clearing keeps you signed in", async () => {
    const html = await renderPage();
    expect(html).toContain(">This device</h2>");
    expect(html.match(/<input type="radio"[^>]*name="theme"/g)).toHaveLength(3);
    expect(html).toMatch(/<input type="radio"[^>]*name="theme" checked="" value="system"/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Clear recent<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Clear pins<\/button>/);
    expect(html).toContain("It does not sign you out.");
  });

  it("is not rendered for anyone but the owner", async () => {
    session.auth.mockResolvedValue(null);
    const error = await renderPage().catch((e: unknown) => e);
    expect(typeof error === "string" ? error : "").not.toContain("This device");
  });
});

describe("account menu in the bar", () => {
  beforeEach(() => vi.stubGlobal("fetch", github()));

  it("offers the login, Settings, Storage and Sign out behind an Account button", async () => {
    const html = await renderPage();
    expect(html).toMatch(/<button[^>]*popoverTarget="account-menu"[^>]*aria-label="Account"/i);
    const menu = html.slice(html.indexOf('id="account-menu"'));
    expect(menu).toMatch(/^id="account-menu" popover="auto"/);
    expect(menu).toContain(LOGIN);
    expect(menu).toContain('href="/settings"');
    expect(menu).toContain('href="/storage"');
    expect(menu).toMatch(/<button[^>]*>.*Sign out<\/button>/);
  });

  it("shows GitHub's avatar, sized for the bar, over the login's first letter", async () => {
    const html = await renderPage();
    expect(html).toContain(`src="${AVATAR}&amp;s=64"`);
    expect(html).toMatch(/>M<img/);
  });

  it.each([
    ["no picture", { user: { name: "Made Up" } }],
    ["a picture from another host", { user: { name: "Made Up", image: "https://example.com/me.png" } }],
  ])("shows only the letter with %s, loading nothing", async (_, extra) => {
    session.auth.mockResolvedValue(owner(extra));
    const html = await renderPage();
    expect(html).not.toContain("<img");
    expect(html).not.toContain("example.com");
    expect(html).toMatch(/aria-label="Account"[^>]*>(<[^>]+>)*M</);
  });
});
