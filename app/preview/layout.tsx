import { Suspense } from "react";
import { isOwnerSession, ownerAccount } from "@/lib/auth";
import { sharingEnabled } from "@/lib/share";
import { getSource } from "@/lib/source";
import type { RepoFile } from "@/lib/tree";
import { FileSidebar } from "./file-sidebar";
import { PreviewBar } from "./preview-bar";

/**
 * The bar across the top, and the library's folders under it beside the previewed file (on phones, behind a
 * Files button). The layout stays put while the owner moves between files, so the tree keeps its open folders
 * and the list is sent once.
 */
export default function PreviewLayout({ children }: LayoutProps<"/preview">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <Suspense fallback={null}>
        <Bar />
      </Suspense>
      <div className="flex flex-1">
        <Suspense fallback={null}>
          <Sidebar />
        </Suspense>
        {/* room at the bottom on phones, so the Files button never hides the end of a file */}
        <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-0">{children}</div>
      </div>
    </div>
  );
}

// The page checks the session too; these only decide whether there is a bar and a list to show. Both get the
// same list from the cached snapshot.
async function listedFiles(): Promise<RepoFile[] | null> {
  try {
    return (await getSource().snapshot()).files;
  } catch {
    return null; // the preview still works without the list
  }
}

async function Bar() {
  const account = ownerAccount();
  if (!(await account)) return null;
  // only whether sharing is on reaches the browser, never SHARE_SECRET
  return <PreviewBar files={await listedFiles()} sharing={sharingEnabled()} account={account} />;
}

async function Sidebar() {
  if (!(await isOwnerSession())) return null;
  const files = await listedFiles();
  return files && <FileSidebar files={files} />;
}
