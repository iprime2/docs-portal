import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { ownerSessionExpiry, requireOwner, SESSION_DAYS } from "@/lib/auth";
import { deployedVersion, formatDay, libraryFacts, OPERATE_DOCS, TOKEN_DOCS, tokenExpiryText, type TokenStatus } from "@/lib/library-health";
import { sharingEnabled } from "@/lib/share";
import { getSource } from "@/lib/source";
import { formatSize } from "@/lib/tree";
import { list, Row, SETTINGS_PATH } from "./settings";

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;
const detail = "mt-0.5 block text-xs font-normal text-muted-foreground";
const link = "underline underline-offset-4 hover:text-foreground";

/**
 * The library's health, this sign-in and the deployed version, read-only. The library's facts come from the
 * snapshot the pages already read (no GitHub call of its own): counts and dates only, never a name, the token or a
 * secret. Checks the session itself.
 */
export async function LibraryHealth() {
  await requireOwner(SETTINGS_PATH); // before anything else: its redirect must not be swallowed
  const [snapshot, expires] = await Promise.all([
    getSource().snapshot().catch(() => null), // nothing logged, so no path can reach the logs
    ownerSessionExpiry(),
  ]);
  const facts = snapshot && libraryFacts(snapshot);
  const version = deployedVersion();

  return (
    <div className="mt-10 space-y-8">
      <Section title="Library">
        <dl className={list}>
          {facts ? (
            <>
              <Row term="Files">
                {plural(facts.count, "file")} · {formatSize(facts.size)}
              </Row>
              <Row term="Updated">{facts.updated}</Row>
              <Row term="GitHub token">
                <Token token={facts.token} />
              </Row>
              <Row term="Hidden by the deny-list">{facts.hidden ? plural(facts.hidden, "file") : "None"}</Row>
              {facts.truncated && (
                <Row term="File list">
                  <Warning>Incomplete</Warning>
                  <span className={detail}>GitHub sent only part of it, so some files are not listed.</span>
                </Row>
              )}
            </>
          ) : (
            <Row term="GitHub">
              <Warning>Could not reach GitHub</Warning>
              <span className={detail}>
                Try again in a minute. An expired token is the usual cause:{" "}
                <a href={TOKEN_DOCS} target="_blank" rel="noreferrer" className={link}>
                  make a new one
                </a>
              </span>
            </Row>
          )}
        </dl>
      </Section>

      <Section title="Sign-in">
        <dl className={list}>
          <Row term="Signed in until">
            {expires ? (
              <>
                <time dateTime={expires.toISOString()}>{formatDay(expires.getTime())}</time>
                <span className={detail}>Each visit renews it for {SESSION_DAYS} days</span>
              </>
            ) : (
              `${SESSION_DAYS} days after your last visit`
            )}
          </Row>
        </dl>
        <p className="px-1 text-sm text-muted-foreground">
          Sign out ends the session in this browser only. To sign out everywhere, set a new <code>AUTH_SECRET</code> in Vercel and redeploy: every
          session ends, this one too.
          {sharingEnabled() && (
            <>
              {" "}
              Share links use <code>SHARE_SECRET</code> instead, so they keep working until they expire; change it too to cancel them.
            </>
          )}{" "}
          <a href={OPERATE_DOCS} target="_blank" rel="noreferrer" className={link}>
            How
          </a>
        </p>
      </Section>

      <Section title="App">
        <dl className={list}>
          <Row term="Version">
            <span className="font-mono">{version}</span>
            <span className={detail}>{version === "local" ? "Not deployed on Vercel" : "The deployed commit"}</span>
          </Row>
        </dl>
      </Section>
    </div>
  );
}

function Token({ token }: { token: TokenStatus }) {
  const text = tokenExpiryText(token);
  if (token.state !== "expires") return text;
  return (
    <>
      {token.soon ? <Warning>{text}</Warning> : <span className="block">{text}</span>}
      <span className={detail}>
        <time dateTime={new Date(token.at).toISOString()}>{formatDay(token.at)}</time>
        {token.soon && (
          <>
            {" · "}
            <a href={TOKEN_DOCS} target="_blank" rel="noreferrer" className={link}>
              Make a new one
            </a>
          </>
        )}
      </span>
    </>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center justify-end gap-1.5">
      <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-destructive" />
      {children}
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="px-1 text-sm font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function LibraryHealthSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className={`mt-10 ${list}`}>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-4 py-3.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
    </div>
  );
}
