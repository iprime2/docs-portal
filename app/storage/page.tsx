import { Suspense } from "react";
import { AppBar } from "../app-bar";
import { Storage, StorageSkeleton } from "./storage";

export default function StoragePage() {
  return (
    <>
      <AppBar title="Storage" back={{ href: "/browse", label: "Back to all files" }} />
      <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-16 sm:pt-8">
        <Suspense fallback={<StorageSkeleton />}>
          <Storage />
        </Suspense>
      </main>
    </>
  );
}
