import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireOwner } from "@/lib/auth";
import { browseHref, parentDir, previewHref } from "@/lib/links";
import { isSafePath } from "@/lib/paths";
import { AppBar } from "../app-bar";
import { SignOutButton } from "../sign-out-button";
import { Tools } from "./tools";

export default function ToolsPage({ searchParams }: PageProps<"/tools">) {
  return (
    <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
      <ToolsFor searchParams={searchParams} />
    </Suspense>
  );
}

// The download route checks that a repository file is listed; this page only needs a well-formed path.
async function ToolsFor({ searchParams }: Pick<PageProps<"/tools">, "searchParams">) {
  const raw = (await searchParams).path;
  const path = Array.isArray(raw) ? raw[0] : raw;
  await requireOwner(path ? `/tools?path=${encodeURIComponent(path)}` : "/tools");
  if (path !== undefined && !isSafePath(path)) notFound();

  return (
    <>
      <AppBar
        title="Compress or convert"
        back={path ? { href: previewHref(path), label: "Back to file" } : { href: browseHref(""), label: "Back to files" }}
        actions={<SignOutButton />}
      />
      <main className="mx-auto w-full max-w-xl px-4 py-5 sm:py-8">
        <Tools key={path ?? ""} path={path} />
        {path && (
          <p className="mt-6 px-1 text-sm">
            <Link href={browseHref(parentDir(path))} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              Back to folder
            </Link>
          </p>
        )}
      </main>
    </>
  );
}
