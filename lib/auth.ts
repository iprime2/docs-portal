import { getServerSession, type NextAuthOptions } from "next-auth";
import GitHubProvider from "next-auth/providers/github";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { isOwner } from "./owner";

export const authOptions: NextAuthOptions = {
  providers: [
    GitHubProvider({
      clientId: process.env.GITHUB_ID ?? "",
      clientSecret: process.env.GITHUB_SECRET ?? "",
      // identity only: no access to repositories or email
      authorization: { params: { scope: "read:user" } },
    }),
  ],
  session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    signIn: ({ account, profile }) =>
      account?.provider === "github" && isOwner((profile as { id?: unknown } | undefined)?.id),
    jwt: ({ token, profile }) => {
      if (profile) token.githubId = String((profile as { id?: unknown }).id);
      return token;
    },
    session: ({ session, token }) => ({ ...session, githubId: token.githubId }),
  },
};

/** Checks the session against ALLOWED_GITHUB_ID on every call, so changing the variable revokes access. */
export async function isOwnerSession(): Promise<boolean> {
  await io(); // session decoding uses crypto: keep it at request time, out of the static shell
  const session = await getServerSession(authOptions);
  return isOwner(session?.githubId);
}

/** For pages: sends anyone but the owner to sign in. */
export async function requireOwner(callbackUrl = "/browse"): Promise<void> {
  if (!(await isOwnerSession())) {
    redirect(`/signin?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }
}
