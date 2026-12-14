import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Server only. Expiring share links: an opaque token that names one file at one version until a set time.
 * AES-256-GCM over `{"v":1,"path":…,"sha":…,"exp":…}` (`sha`: the file's git blob id; `exp`: Unix seconds),
 * keyed by HKDF-SHA256 from SHARE_SECRET with the label "share-link-v1", sent as base64url(iv ‖ ciphertext ‖ tag).
 * Nothing is stored: a link can't be cancelled on its own, only all at once by changing SHARE_SECRET.
 * Never derived from AUTH_SECRET, and off (every token refused) without a SHARE_SECRET of 32+ characters, or when
 * it is the same as any secret Auth.js may read (AUTH_SECRETS).
 */

/** next-auth reads AUTH_SECRET or NEXTAUTH_SECRET; @auth/core also reads AUTH_SECRET_1..3 (for rotating it). */
const AUTH_SECRETS = ["AUTH_SECRET", "NEXTAUTH_SECRET", "AUTH_SECRET_1", "AUTH_SECRET_2", "AUTH_SECRET_3"] as const;

/** The only lifetimes a link may have, in hours: 1 hour, 24 hours, 7 days. */
export const SHARE_HOURS = [1, 24, 168] as const;
export type ShareHours = (typeof SHARE_HOURS)[number];

const MIN_SECRET = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_TOKEN = 16_384; // a 1024-character path stays far below this
const LONGEST_S = 168 * 3600 + 60; // an expiry further out than 7 days (plus a minute of clock skew) is not one this app made
const SHA = /^[0-9a-f]{40}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export type Opened = { ok: true; path: string; sha: string } | { ok: false; reason: "off" | "invalid" | "expired"; path?: string };

export function isShareHours(hours: unknown): hours is ShareHours {
  return SHARE_HOURS.includes(hours as ShareHours);
}

function key(secret: string | undefined): Buffer | null {
  if (!secret || secret.length < MIN_SECRET) return null;
  if (AUTH_SECRETS.some((name) => process.env[name] === secret)) return null; // one leaked value must not open both
  return Buffer.from(hkdfSync("sha256", secret, "", "share-link-v1", 32));
}

/** Whether share links are on: SHARE_SECRET is set, at least 32 characters long, and not an auth secret. */
export function sharingEnabled(secret = process.env.SHARE_SECRET): boolean {
  return key(secret) !== null;
}

/** A token for `path` at blob `sha`, good for `hours`. Throws when sharing is off or an argument is not allowed. */
export function createShareToken(path: string, sha: string, hours: ShareHours, now = Date.now(), secret = process.env.SHARE_SECRET) {
  const k = key(secret);
  if (!k || !isShareHours(hours) || !SHA.test(sha)) throw new Error("cannot make a share link");
  const exp = Math.floor(now / 1000) + hours * 3600;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify({ v: 1, path, sha, exp })), cipher.final()]);
  return { token: Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url"), expires: exp * 1000 };
}

/** Opens a token: the file it names, or why not. The caller still checks the path against the snapshot. */
export function openShareToken(token: string, now = Date.now(), secret = process.env.SHARE_SECRET): Opened {
  const k = key(secret);
  if (!k) return { ok: false, reason: "off" };
  const invalid = { ok: false, reason: "invalid" } as const;
  if (token.length > MAX_TOKEN || !BASE64URL.test(token)) return invalid;
  const raw = Buffer.from(token, "base64url");
  // one spelling per token: Node ignores stray trailing characters, so check the round trip
  if (raw.length <= IV_BYTES + TAG_BYTES || raw.toString("base64url") !== token) return invalid;
  let claim: unknown;
  try {
    const decipher = createDecipheriv("aes-256-gcm", k, raw.subarray(0, IV_BYTES), { authTagLength: TAG_BYTES });
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    claim = JSON.parse(Buffer.concat([decipher.update(raw.subarray(IV_BYTES, raw.length - TAG_BYTES)), decipher.final()]).toString("utf8"));
  } catch {
    return invalid; // another key, a changed byte, or not JSON
  }
  const { v, path, sha, exp } = (claim ?? {}) as Record<string, unknown>;
  if (v !== 1 || typeof path !== "string" || typeof sha !== "string" || !SHA.test(sha) || !Number.isInteger(exp)) return invalid;
  const nowS = now / 1000;
  if ((exp as number) > nowS + LONGEST_S) return invalid;
  if ((exp as number) <= nowS) return { ok: false, reason: "expired", path };
  return { ok: true, path, sha };
}
