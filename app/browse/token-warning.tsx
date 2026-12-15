import { TriangleAlert } from "lucide-react";
import { formatDay, inDays, TOKEN_DOCS, tokenStatus } from "@/lib/library-health";

/**
 * A note at the top of the home page once the GitHub token has TOKEN_WARNING_DAYS days or fewer left, from the
 * expiry GitHub sent with the snapshot (no call of its own). Says when, and links to the README's token step; never
 * shows the token.
 */
export function TokenWarning({ expiration }: { expiration: string | null }) {
  const token = tokenStatus(expiration);
  if (token.state !== "expires" || !token.soon) return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
      <p>
        {token.expired ? "Your GitHub token has expired" : `Your GitHub token expires ${inDays(token.days)}`} ({formatDay(token.at)}). Make a new one and
        put it in Vercel as <code>GITHUB_TOKEN</code>, or your documents stop loading.{" "}
        <a href={TOKEN_DOCS} target="_blank" rel="noreferrer" className="font-medium whitespace-nowrap underline underline-offset-4">
          How to make one
        </a>
      </p>
    </div>
  );
}
