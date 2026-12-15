import { describe, expect, it } from "vitest";
import { deployedVersion, formatDay, inDays, libraryFacts, parseTokenExpiration, TOKEN_WARNING_DAYS, tokenExpiryText, tokenStatus } from "@/lib/library-health";

// Made-up dates and files only.

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 15, 12, 0, 0); // 15 Dec 2026, 12:00 UTC

describe("parseTokenExpiration (GitHub-Authentication-Token-Expiration)", () => {
  it.each([
    ["2027-01-31 12:00:00 UTC", Date.UTC(2027, 0, 31, 12)],
    ["2027-01-31 12:00:00 utc", Date.UTC(2027, 0, 31, 12)],
    ["2027-01-31 12:00:00 +0000", Date.UTC(2027, 0, 31, 12)],
    ["2027-01-31 12:00:00 -0700", Date.UTC(2027, 0, 31, 19)],
    ["2027-01-31 12:00:00 +05:30", Date.UTC(2027, 0, 31, 6, 30)],
    ["2027-01-31T12:00:00Z", Date.UTC(2027, 0, 31, 12)],
    ["  2027-01-31 12:00:00 UTC  ", Date.UTC(2027, 0, 31, 12)],
    ["2028-02-29 00:00:00 UTC", Date.UTC(2028, 1, 29)],
  ])("reads %j", (value, at) => {
    expect(parseTokenExpiration(value)).toBe(at);
  });

  it.each([
    "",
    "never",
    "2027-01-31",
    "2027-01-31 12:00:00", // no zone: which day it ends would be a guess
    "2027-01-31 12:00 UTC",
    "2027-02-31 12:00:00 UTC", // no such day
    "2027-02-29 12:00:00 UTC", // not a leap year
    "2027-13-01 12:00:00 UTC",
    "2027-01-31 24:00:00 UTC",
    "2027-01-31 12:60:00 UTC",
    "2027-01-31 12:00:00 +2400",
    "2027-01-31 12:00:00 PST",
    "Sun, 31 Jan 2027 12:00:00 GMT",
    "2027-01-31 12:00:00 UTC; extra",
    `${"9".repeat(300)}-01-31 12:00:00 UTC`,
  ])("refuses %j", (value) => {
    expect(parseTokenExpiration(value)).toBeNull();
  });
});

describe("tokenStatus", () => {
  const header = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace(/\.\d{3}Z$/, " UTC");

  it("says the token does not expire when GitHub sent no expiry", () => {
    expect(tokenStatus(null, NOW)).toEqual({ state: "none" });
  });

  it("says the expiry is unknown when GitHub sent one it cannot read", () => {
    expect(tokenStatus("soon", NOW)).toEqual({ state: "unknown" });
    expect(tokenStatus("", NOW)).toEqual({ state: "unknown" });
  });

  it("counts whole days left, and warns from the 14th", () => {
    expect(TOKEN_WARNING_DAYS).toBe(14);
    const at = NOW + 30 * DAY + 3_600_000;
    expect(tokenStatus(header(at), NOW)).toEqual({ state: "expires", at, days: 30, expired: false, soon: false });
    expect(tokenStatus(header(NOW + 15 * DAY), NOW)).toMatchObject({ days: 15, soon: false });
    expect(tokenStatus(header(NOW + 15 * DAY - 1000), NOW)).toMatchObject({ days: 14, soon: true });
    expect(tokenStatus(header(NOW + 14 * DAY), NOW)).toMatchObject({ days: 14, soon: true });
    expect(tokenStatus(header(NOW + DAY), NOW)).toMatchObject({ days: 1, soon: true, expired: false });
    expect(tokenStatus(header(NOW + 1000), NOW)).toMatchObject({ days: 0, soon: true, expired: false });
  });

  it("marks a date that has passed as expired (a snapshot read just before it), and warns", () => {
    expect(tokenStatus(header(NOW), NOW)).toMatchObject({ expired: true, soon: true });
    expect(tokenStatus(header(NOW - 3 * DAY), NOW)).toMatchObject({ state: "expires", expired: true, soon: true });
  });
});

describe("tokenExpiryText and inDays", () => {
  it.each([
    [{ state: "none" } as const, "Does not expire"],
    [{ state: "unknown" } as const, "Unknown"],
    [{ state: "expires", at: NOW + 30 * DAY, days: 30, expired: false, soon: false } as const, "Expires in 30 days"],
    [{ state: "expires", at: NOW + DAY, days: 1, expired: false, soon: true } as const, "Expires in 1 day"],
    [{ state: "expires", at: NOW + 1000, days: 0, expired: false, soon: true } as const, "Expires in less than a day"],
    [{ state: "expires", at: NOW - DAY, days: -1, expired: true, soon: true } as const, "Expired"],
  ])("%j reads %j", (status, text) => {
    expect(tokenExpiryText(status)).toBe(text);
  });

  it("says days the way people do", () => {
    expect([0, 1, 2, 14].map(inDays)).toEqual(["in less than a day", "in 1 day", "in 2 days", "in 14 days"]);
  });

  it("writes a day as day, short month and year, in UTC", () => {
    expect(formatDay(Date.UTC(2027, 0, 31, 23, 59))).toBe("31 Jan 2027");
    expect(formatDay(Date.UTC(2027, 0, 1, 0, 0))).toBe("1 Jan 2027");
  });
});

describe("libraryFacts", () => {
  const snapshot = (facts: Partial<{ loadedAt: number; truncated: boolean; hidden: number; tokenExpiration: string | null }> = {}) => ({
    files: [
      { path: "letters/one.pdf", size: 1000 },
      { path: "letters/two.pdf", size: 24 },
      { path: "notes.txt", size: 0 },
    ],
    facts: { loadedAt: NOW - 3 * 60_000, truncated: false, hidden: 2, tokenExpiration: null, ...facts },
  });

  it("counts the listed files and their size, says how old the snapshot is and how many files are hidden", () => {
    expect(libraryFacts(snapshot(), NOW)).toEqual({
      count: 3,
      size: 1024,
      updated: "3 min ago",
      truncated: false,
      hidden: 2,
      token: { state: "none" },
    });
  });

  it("passes on GitHub's truncated flag and the token's expiry", () => {
    const facts = libraryFacts(snapshot({ truncated: true, tokenExpiration: "2026-12-20 12:00:00 UTC", loadedAt: NOW }), NOW);
    expect(facts.truncated).toBe(true);
    expect(facts.updated).toBe("just now");
    expect(facts.token).toMatchObject({ state: "expires", days: 5, soon: true });
  });

  it("holds counts only, never a path", () => {
    expect(JSON.stringify(libraryFacts(snapshot(), NOW))).not.toMatch(/letters|notes|\.pdf|\.txt/);
  });

  it("handles an empty library", () => {
    expect(libraryFacts({ files: [], facts: { loadedAt: NOW, truncated: false, hidden: 0, tokenExpiration: null } }, NOW)).toMatchObject({ count: 0, size: 0, hidden: 0 });
  });
});

describe("deployedVersion", () => {
  it("is the deployed commit, short, from VERCEL_GIT_COMMIT_SHA", () => {
    expect(deployedVersion("0123456789ABCDEF0123456789abcdef01234567")).toBe("0123456");
    expect(deployedVersion("abcdef1")).toBe("abcdef1");
  });

  it("is local when unset, and unknown for anything that is not a commit id", () => {
    expect(deployedVersion(undefined)).toBe("local");
    expect(deployedVersion("")).toBe("local");
    expect(deployedVersion("<b>main</b>")).toBe("unknown");
    expect(deployedVersion("abc12")).toBe("unknown");
  });
});
