import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { avatarSrc, type OwnerAccount } from "./account";
import { audit } from "./audit";
import { isOwner } from "./owner";

// The secret comes from AUTH_SECRET (NEXTAUTH_SECRET is still read, so older deployments keep working).
export const { handlers, auth } = NextAuth({
  providers: [
    GitHub({
      clientId: process.env.GITHUB_ID,
      clientSecret: process.env.GITHUB_SECRET,
      // identity only: no access to repositories or email
      authorization: { params: { scope: "read:user" } },
    }),
  ],
  session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    signIn: ({ account, profile }) => {
      const allowed = account?.provider === "github" && isOwner(profile?.id);
      // nothing about the owner; a refused account only by the public login GitHub's profile already holds
      if (allowed) audit("signin");
      else audit("signin_refused", { login: profile?.login });
      return allowed;
    },
    // the login is for the account menu; Auth.js itself keeps the GitHub avatar as `picture` (session.user.image)
    jwt: ({ token, profile }) => {
      if (profile) {
        token.githubId = String(profile.id);
        token.login = typeof profile.login === "string" ? profile.login : undefined;
      }
      return token;
    },
    session: ({ session, token }) => ({ ...session, githubId: token.githubId, login: token.login }),
  },
});

/** Checks the session against ALLOWED_GITHUB_ID on every call, so changing the variable revokes access. */
export async function isOwnerSession(): Promise<boolean> {
  await io(); // session decoding uses crypto: keep it at request time, out of the static shell
  const session = await auth();
  return isOwner(session?.githubId);
}

/**
 * The owner's login and avatar for the bar, or null for anyone else. Same check as `isOwnerSession`. A session
 * from before logins were kept falls back to its GitHub name (the login when the profile sets no name) until the
 * next sign-in. Pages pass the promise unawaited to `AppBar`, which shows the menu once it resolves.
 */
export async function ownerAccount(): Promise<OwnerAccount | null> {
  await io();
  const session = await auth();
  if (!session || !isOwner(session.githubId)) return null;
  const login = session.login ?? session.user?.name;
  return { login: typeof login === "string" && login ? login : null, image: avatarSrc(session.user?.image) };
}

/** For pages: sends anyone but the owner to sign in; returns the owner's account. */
export async function requireOwner(callbackUrl = "/browse"): Promise<OwnerAccount> {
  const account = await ownerAccount();
  if (!account) redirect(`/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  return account;
}
