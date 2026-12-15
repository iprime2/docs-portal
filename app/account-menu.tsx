"use client";

import { HardDrive, Settings, UserRound } from "lucide-react";
import Link from "next/link";
import { use, useRef, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { initial, type OwnerAccount } from "@/lib/account";
import { cn } from "@/lib/utils";
import { SignOutButton } from "./sign-out-button";

const MENU_ID = "account-menu"; // the preview's More menu is "file-actions"
const item = cn(buttonVariants({ variant: "ghost" }), "w-full justify-start px-3 font-normal");

/**
 * The avatar at the far right of every signed-in bar, opening the account menu: the login, Settings, Storage
 * and Sign out. A native popover, like the preview's More menu: Esc, outside-tap closing and focus return come
 * without script. `account` is the page's unawaited `ownerAccount()`; AppBar shows a placeholder until it resolves.
 */
export function AccountMenu({ account }: { account: Promise<OwnerAccount | null> }) {
  const owner = use(account);
  const menu = useRef<HTMLDivElement>(null);
  if (!owner) return null;
  const close = () => menu.current?.hidePopover(); // also when the link is the page already open

  return (
    <>
      <button
        type="button"
        popoverTarget={MENU_ID}
        aria-label="Account"
        title="Account"
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "rounded-full")}
      >
        <Avatar {...owner} />
      </button>
      <div
        id={MENU_ID}
        popover="auto"
        ref={menu}
        role="group"
        aria-label="Account"
        className="top-14 right-2 bottom-auto left-auto m-0 max-w-72 min-w-56 flex-col gap-0.5 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg open:flex"
      >
        <p className="mb-1 border-b px-3 pt-2 pb-2.5 text-sm">
          <span className="block text-xs text-muted-foreground">Signed in with GitHub as</span>
          <span className="block truncate font-medium" title={owner.login ?? undefined}>
            {owner.login ?? "your account"}
          </span>
        </p>
        <Link href="/settings" className={item} onClick={close}>
          <Settings />
          Settings
        </Link>
        <Link href="/storage" className={item} onClick={close}>
          <HardDrive />
          Storage
        </Link>
        <SignOutButton className={item} />
      </div>
    </>
  );
}

/** GitHub's picture over the login's first letter: the letter shows while it loads, and stays if it fails. */
function Avatar({ login, image }: OwnerAccount) {
  const [failed, setFailed] = useState(false);
  return (
    <span aria-hidden className="relative flex size-8 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-sm font-semibold text-brand">
      {initial(login) ?? <UserRound className="size-5" />}
      {image && !failed && (
        // eslint-disable-next-line @next/next/no-img-element -- 32 px from GitHub's avatar host; next/image would fetch it through this app
        <img
          src={image}
          alt=""
          width={32}
          height={32}
          // an error before hydration fires no onError: check once the element is attached
          ref={(img) => {
            if (img?.complete && img.naturalWidth === 0) setFailed(true);
          }}
          onError={() => setFailed(true)}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  );
}
