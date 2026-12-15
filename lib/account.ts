/** Safe for client code. The signed-in owner as the bar's account menu shows them. */
export type OwnerAccount = {
  /** GitHub login; null only for a session from before logins were kept, without a GitHub name either. */
  login: string | null;
  /** GitHub's avatar link from `avatarSrc`, or null: then the menu shows the login's first letter. */
  image: string | null;
};

/** The only host avatars load from; next.config.ts's `img-src` allows it on signed-in pages, never on /signin. */
export const AVATAR_ORIGIN = "https://avatars.githubusercontent.com";

/** The first character of the login, upper-cased, for the avatar's fallback; null when there is no login. */
export function initial(login: string | null | undefined): string | null {
  const [first] = Array.from(login?.trim() ?? "");
  return first ? first.toLocaleUpperCase("en") : null;
}

/** The session's picture if it is on GitHub's avatar host, asking for 64 px (twice the bar's 32); else null. */
export function avatarSrc(image: unknown): string | null {
  if (typeof image !== "string" || !URL.canParse(image)) return null;
  const url = new URL(image);
  if (url.origin !== AVATAR_ORIGIN || url.username || url.password) return null;
  url.searchParams.set("s", "64");
  return url.href;
}
