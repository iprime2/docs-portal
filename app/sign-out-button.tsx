"use client";

import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";

export function SignOutButton() {
  return (
    <Button variant="ghost" size="icon" onClick={() => signOut({ callbackUrl: "/signin" })} aria-label="Sign out" title="Sign out" className="text-muted-foreground">
      <LogOut className="size-5" />
    </Button>
  );
}
