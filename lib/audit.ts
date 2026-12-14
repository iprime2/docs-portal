import { createHmac } from "node:crypto";

/**
 * Server only. The audit log: one JSON line per event in Vercel's logs, found by searching for `"audit":1`.
 * A line never holds a file or folder name or path, a query string, a token, GitHub's link, a GitHub ID, an email
 * address, a cookie or session contents: a file is named only by `ref`, a short keyed hash of its path.
 * README, "Operate it", explains each event and how to look up a ref.
 */
export type AuditEvent =
  | "signin" // the owner signed in
  | "signin_refused" // another GitHub account finished GitHub's sign-in and was turned away
  | "download" // the owner was sent to GitHub's link for a listed file
  | "download_refused" // the download route got no owner's session (the proxy usually stops those first)
  | "download_denied" // no path, an unsafe path or a deny-listed one
  | "download_missing" // a safe path that is not a listed file
  | "download_failed" // GitHub failed or could not be reached: its status only
  | "share_created" // the owner made a share link: the file's ref and the link's lifetime in hours
  | "share_opened" // someone opened a share link and was sent to GitHub's link (a chat app's preview counts)
  | "share_refused" // a share link was refused: a coarse reason, and the file's ref when the link named one
  | "share_failed"; // a good share link, but GitHub failed or could not be reached: its status only

/** Only these are written, each checked; anything else passed in is dropped. */
export type AuditFields = {
  /** Never written: becomes `ref`. */
  path?: string | null;
  /** GitHub's HTTP status, for `download_failed`. */
  status?: number;
  /** A refused account's public GitHub login, as GitHub's profile gives it; dropped unless it looks like one. */
  login?: unknown;
  /** A share link's lifetime in hours, for `share_created`. */
  hours?: number;
  /** Why a share link was refused, for `share_refused`; never more than one of these words. */
  reason?: ShareRefusal;
};

/** `invalid`: not a token this app made with the current SHARE_SECRET; `expired`; `missing`: the file is no
 * longer listed; `changed`: the file's content changed since the link was made; `off`: no SHARE_SECRET. */
export type ShareRefusal = "invalid" | "expired" | "missing" | "changed" | "off";
const REASONS: readonly unknown[] = ["invalid", "expired", "missing", "changed", "off"] satisfies ShareRefusal[];

const GITHUB_LOGIN = /^[A-Za-z0-9-]{1,39}$/;

/**
 * First 16 hex of HMAC-SHA256(key, path), the key being HMAC-SHA256(secret, "audit-ref"): the same path gives
 * the same ref, and a list of likely names cannot be matched without the secret. The secret is Auth.js's own.
 * Undefined without one: never an unkeyed hash.
 */
export function auditRef(path: string): string | undefined {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) return undefined;
  const key = createHmac("sha256", secret).update("audit-ref").digest();
  return createHmac("sha256", key).update(path).digest("hex").slice(0, 16);
}

/** Writes one audit line. Never throws: a logging failure must not change a response. */
export function audit(event: AuditEvent, fields: AuditFields = {}): void {
  try {
    const line: Record<string, unknown> = { audit: 1, event, at: new Date().toISOString() };
    const ref = fields.path ? auditRef(fields.path) : undefined;
    if (ref) line.ref = ref;
    if (Number.isInteger(fields.status)) line.status = fields.status;
    if (typeof fields.login === "string" && GITHUB_LOGIN.test(fields.login)) line.login = fields.login;
    if (Number.isInteger(fields.hours)) line.hours = fields.hours;
    if (REASONS.includes(fields.reason)) line.reason = fields.reason;
    console.info(JSON.stringify(line));
  } catch {
    // swallowed on purpose
  }
}
