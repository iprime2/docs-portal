"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { clearPinnedFiles, clearPins } from "@/lib/pins";
import { clearRecent } from "@/lib/recent";

/** The one way to sign out: in the account menu (app/account-menu.tsx) and on /settings. */
export function SignOutButton({ className, variant = "ghost" }: { className?: string; variant?: "ghost" | "outline" }) {
  return (
    <Button
      variant={variant}
      onClick={() => {
        clearRecent(); // these lists stay on this device only while signed in
        clearPins();
        clearPinnedFiles();
        signOut({ redirectTo: "/signin" });
      }}
      className={className}
    >
      <LogOut />
      Sign out
    </Button>
  );
}
