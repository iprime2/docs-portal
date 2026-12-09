"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { clearPinnedFiles, clearPins } from "@/lib/pins";
import { clearRecent } from "@/lib/recent";

export function SignOutButton() {
  return (
    <Button variant="ghost" size="icon" onClick={() => {
        clearRecent(); // these lists stay on this device only while signed in
        clearPins();
        clearPinnedFiles();
        signOut({ redirectTo: "/signin" });
      }} aria-label="Sign out" title="Sign out" className="text-muted-foreground">
      <LogOut className="size-5" />
    </Button>
  );
}
