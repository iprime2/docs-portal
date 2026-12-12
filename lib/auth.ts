import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { io } from "next/cache";
import { redirect } from "next/navigation";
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
    jwt: ({ token, profile }) => {
      if (profile) token.githubId = String(profile.id);
      return token;
    },
    session: ({ session, token }) => ({ ...session, githubId: token.githubId }),
  },
});

/** Checks the session against ALLOWED_GITHUB_ID on every call, so changing the variable revokes access. */
export async function isOwnerSession(): Promise<boolean> {
  await io(); // session decoding uses crypto: keep it at request time, out of the static shell
  const session = await auth();
  return isOwner(session?.githubId);
}

/** For pages: sends anyone but the owner to sign in. */
export async function requireOwner(callbackUrl = "/browse"): Promise<void> {
  if (!(await isOwnerSession())) {
    redirect(`/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }
}
