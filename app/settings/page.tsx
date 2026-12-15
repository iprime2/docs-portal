import { Suspense } from "react";
import { ownerAccount } from "@/lib/auth";
import { AppBar } from "../app-bar";
import { LibraryHealth, LibraryHealthSkeleton } from "./library-health";
import { DeviceSettings } from "./device-settings";
import { Settings, SettingsSkeleton } from "./settings";

export default function SettingsPage() {
  return (
    <>
      <AppBar title="Settings" back={{ href: "/browse", label: "Back to all files" }} account={ownerAccount()} />
      <main className="mx-auto w-full max-w-xl px-4 pt-5 pb-16 sm:pt-8">
        <Suspense fallback={<SettingsSkeleton />}>
          <Settings />
          <DeviceSettings />
        </Suspense>
        <Suspense fallback={<LibraryHealthSkeleton />}>
          <LibraryHealth />
        </Suspense>
      </main>
    </>
  );
}
