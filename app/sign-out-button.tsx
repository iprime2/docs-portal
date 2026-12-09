"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { clearRecent } from "@/lib/recent";

export function SignOutButton() {
  return (
    <Button variant="ghost" size="icon" onClick={() => {
        clearRecent(); // the recent list stays on this device only while signed in
        signOut({ redirectTo: "/signin" });
      }} aria-label="Sign out" title="Sign out" className="text-muted-foreground">
      <LogOut className="size-5" />
    </Button>
  );
}
