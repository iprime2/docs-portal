import { Suspense } from "react";
import { isOwnerSession } from "@/lib/auth";
import { getSnapshot } from "@/lib/github";
import { FileTree } from "./file-tree";

/**
 * On wide screens, the library's folders sit beside the previewed file. The layout stays put while the
 * owner moves between files, so the tree keeps its open folders and the list is sent once.
 */
export default function PreviewLayout({ children }: LayoutProps<"/preview">) {
  return (
    <div className="flex">
      <Suspense fallback={null}>
        <Sidebar />
      </Suspense>
      <div className="min-w-0 flex-1">{children}</div>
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
  return (
    <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 flex-col border-r bg-muted/30 lg:flex">
      <FileTree files={files} />
    </aside>
  );
}
