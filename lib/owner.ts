/** True only when `githubId` is the numeric GitHub user ID in ALLOWED_GITHUB_ID. Fails closed. */
export function isOwner(githubId: unknown, allowed = process.env.ALLOWED_GITHUB_ID): boolean {
  const expected = allowed?.trim();
  if (!expected || !/^\d+$/.test(expected)) return false;
  if (typeof githubId !== "string" && typeof githubId !== "number") return false;
  return String(githubId) === expected;
}
