// Safe for client and server code. The settings page's health facts, from the snapshot the pages already read:
// counts and dates only, never a path, name or token.
import type { Snapshot } from "./source";
import { formatAge } from "./tree";

const DAY = 24 * 60 * 60 * 1000;

/** The home page warns once the token's days left, as the settings page counts them, are this many or fewer. */
export const TOKEN_WARNING_DAYS = 14;

/** The README's step that makes the token, and its "Operate it" section (signing everyone out). */
export const TOKEN_DOCS = "https://github.com/iprime2/docs-portal#6-create-a-read-only-token-for-your-documents";
export const OPERATE_DOCS = "https://github.com/iprime2/docs-portal#operate-it";

// GitHub writes `2027-01-31 12:00:00 UTC`; a numeric offset (`-0700`, `+05:30`) and ISO's `T…Z` are read too.
const EXPIRATION = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2}) ?(?:UTC|Z|([+-])(\d{2}):?(\d{2}))$/i;

/** The instant (ms) in a GitHub-Authentication-Token-Expiration value, or null for anything else. */
export function parseTokenExpiration(value: string): number | null {
  const m = value.trim().match(EXPIRATION);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  const wall = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  // Date.UTC rolls 31 Feb over to March and 24:00 to the next day: refuse what does not come back the same
  const same = wall.getUTCFullYear() === y && wall.getUTCMonth() === mo - 1 && wall.getUTCDate() === d && wall.getUTCHours() === h && wall.getUTCMinutes() === mi;
  const [oh, om] = [Number(m[8] ?? 0), Number(m[9] ?? 0)];
  if (!same || s > 59 || oh > 23 || om > 59) return null;
  return wall.getTime() - (m[7] === "-" ? -1 : 1) * (oh * 60 + om) * 60_000;
}

export type TokenStatus =
  /** GitHub sent no expiry: it sends one for every token that expires. */
  | { state: "none" }
  /** GitHub sent an expiry this app cannot read. */
  | { state: "unknown" }
  /** `days`: whole days left (0: less than one). `soon`: at most TOKEN_WARNING_DAYS, or expired. */
  | { state: "expires"; at: number; days: number; expired: boolean; soon: boolean };

/** The token's expiry from the header value the snapshot kept (null: GitHub sent none). */
export function tokenStatus(value: string | null, now = Date.now()): TokenStatus {
  if (value === null) return { state: "none" };
  const at = parseTokenExpiration(value);
  if (at === null) return { state: "unknown" };
  const days = Math.floor((at - now) / DAY);
  return { state: "expires", at, days, expired: at <= now, soon: days <= TOKEN_WARNING_DAYS };
}

/** "in 3 days", "in 1 day", "in less than a day". */
export function inDays(days: number): string {
  return days < 1 ? "in less than a day" : `in ${days} day${days === 1 ? "" : "s"}`;
}

export function tokenExpiryText(token: TokenStatus): string {
  if (token.state === "none") return "Does not expire";
  if (token.state === "unknown") return "Unknown";
  return token.expired ? "Expired" : `Expires ${inDays(token.days)}`;
}

/** "31 Jan 2027", in UTC (the server's day; a day either side of the reader's at most). */
export function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export type LibraryFacts = { count: number; size: number; updated: string; truncated: boolean; hidden: number; token: TokenStatus };

/** The listed files' count and size, the snapshot's age ("just now", "1 min ago"), and its facts. */
export function libraryFacts({ files, facts }: Pick<Snapshot, "files" | "facts">, now = Date.now()): LibraryFacts {
  return {
    count: files.length,
    size: files.reduce((sum, f) => sum + f.size, 0),
    updated: formatAge(new Date(facts.loadedAt).toISOString(), now),
    truncated: facts.truncated,
    hidden: facts.hidden,
    token: tokenStatus(facts.tokenExpiration, now),
  };
}

/** The deployed commit, short, from Vercel's VERCEL_GIT_COMMIT_SHA: "local" when unset, "unknown" if not a commit id. */
export function deployedVersion(sha = process.env.VERCEL_GIT_COMMIT_SHA): string {
  if (!sha) return "local";
  return /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7).toLowerCase() : "unknown";
}
