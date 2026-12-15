import { CircleCheck, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { requireOwner } from "@/lib/auth";
import { getSnapshot } from "@/lib/github";
import { sharingEnabled } from "@/lib/share";
import { SignOutButton } from "../sign-out-button";

export const SETTINGS_PATH = "/settings";
/** The README's step that lists the environment variables. */
const SETTINGS_DOCS = "https://github.com/iprime2/docs-portal#7-add-the-settings-to-vercel";
export const list = "divide-y overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs";

/**
 * Read-only status, from what the app already knows: no secrets, no IDs, no repository or file names. Whether
 * GitHub can be reached comes from the pages' own cached snapshot, so it adds no GitHub call. Checks the session
 * itself.
 */
export async function Settings() {
  const account = await requireOwner(SETTINGS_PATH); // before anything else: its redirect must not be swallowed
  const reachable = await getSnapshot().then(
    () => true,
    () => false, // nothing logged, so no path can reach the logs
  );
  return (
    <div className="space-y-6">
      <dl className={list}>
        <Row term="Signed in as">{account.login ?? "Your GitHub account"}</Row>
        <Row term="Documents">
          <span className="block">GitHub repository</span>
          <span className="mt-0.5 flex items-center justify-end gap-1.5 text-xs font-normal text-muted-foreground">
            {reachable ? <CircleCheck className="size-3.5 text-brand" /> : <TriangleAlert className="size-3.5 text-destructive" />}
            {reachable ? "Reachable" : "Cannot be reached right now"}
          </span>
        </Row>
        <Row term="Share links">{sharingEnabled() ? "On" : "Off"}</Row>
        <Row term="Appearance">Follows your device (light or dark)</Row>
      </dl>
      <p className="px-1 text-sm text-muted-foreground">
        These are set in the app&apos;s environment variables, on Vercel, and change with a redeploy.{" "}
        <a href={SETTINGS_DOCS} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
          Which ones there are
        </a>
      </p>
      <SignOutButton variant="outline" className="w-full sm:w-auto" />
    </div>
  );
}

export function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-start justify-between gap-4 px-4 py-3 text-sm">
      <dt className="shrink-0 text-muted-foreground">{term}</dt>
      <dd className="min-w-0 text-right font-medium break-words">{children}</dd>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className={list}>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-4 py-3.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
    </div>
  );
}
