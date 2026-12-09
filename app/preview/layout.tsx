import { Suspense } from "react";
import { isOwnerSession } from "@/lib/auth";
import { getSnapshot } from "@/lib/github";
import { FileSidebar } from "./file-sidebar";

/**
 * The library's folders beside the previewed file (on phones, behind a Files button). The layout stays put while the
 * owner moves between files, so the tree keeps its open folders and the list is sent once.
 */
export default function PreviewLayout({ children }: LayoutProps<"/preview">) {
  return (
    <div className="flex">
      <Suspense fallback={null}>
        <Sidebar />
      </Suspense>
      {/* room at the bottom on phones, so the Files button never hides the end of a file */}
      <div className="min-w-0 flex-1 pb-20 lg:pb-0">{children}</div>
    </div>
  );
}

// The page checks the session too; this only decides whether there is a list to show.
async function Sidebar() {
  if (!(await isOwnerSession())) return null;
  let files;
  try {
    files = (await getSnapshot()).files;
  } catch {
    return null; // the preview still works without the list
  }
  return <FileSidebar files={files} />;
}
