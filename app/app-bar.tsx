import { ChevronLeft, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { OwnerAccount } from "@/lib/account";
import { cn } from "@/lib/utils";
import { AccountMenu } from "./account-menu";
import { Logo } from "./logo";

/**
 * The bar at the top of every signed-in page, the full width of the screen: the logo (home), a back link when
 * there is one, the page title, then actions, and the account menu last on every bar, whatever the actions.
 * `account` is the page's unawaited `ownerAccount()`, so the bar can sit in the static shell while the menu
 * streams in. `children` renders under it inside the same sticky header (search and breadcrumbs).
 */
export function AppBar({
  title,
  back,
  actions,
  account,
  children,
}: {
  title: string;
  back?: { href: string; label: string };
  actions?: ReactNode;
  account: Promise<OwnerAccount | null>;
  children?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-lg">
      <div className="flex h-14 w-full items-center gap-1 px-2 sm:px-4">
        <Link href="/browse" aria-label="Home" title="Home" className={buttonVariants({ variant: "ghost", size: "icon" })}>
          <Logo className="size-8" />
        </Link>
        {back && (
          <Link href={back.href} aria-label={back.label} className={buttonVariants({ variant: "ghost", size: "icon" })}>
            <ChevronLeft className="size-6" />
          </Link>
        )}
        <h1 className="min-w-0 flex-1 truncate px-1 text-base font-semibold tracking-tight" title={title}>
          {title}
        </h1>
        {actions ?? (
          <Link href="/tools" aria-label="Tools" title="Compress or convert" className={cn(buttonVariants({ variant: "ghost" }), "px-3 text-muted-foreground")}>
            <SlidersHorizontal className="size-5" />
            <span className="hidden sm:inline">Tools</span>
          </Link>
        )}
        <Suspense fallback={<AccountPlaceholder />}>
          <AccountMenu account={account} />
        </Suspense>
      </div>
      {children && <div className="mx-auto w-full max-w-5xl px-4 pb-3">{children}</div>}
    </header>
  );
}

function AccountPlaceholder() {
  return (
    <span aria-hidden className="flex size-11 shrink-0 items-center justify-center">
      <Skeleton className="size-8 rounded-full" />
    </span>
  );
}
