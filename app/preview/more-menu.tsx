import { EllipsisVertical } from "lucide-react";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MENU_ID = "file-actions";

/**
 * A preview action: an icon button in the bar from `sm` up, a labelled row in the More menu on phones. Put
 * the label in a `<span className="sm:sr-only">`.
 */
export const actionClass = cn(
  buttonVariants({ variant: "ghost", size: "icon" }),
  "text-muted-foreground max-sm:w-full max-sm:justify-start max-sm:px-3 max-sm:text-foreground",
);

/**
 * The preview's secondary actions. From `sm` up they sit in the bar (the menu box is `display: contents`);
 * on phones they fold into a native popover behind a More button, so the file name keeps its room. The
 * popover brings Esc, outside-tap closing and focus return without script.
 */
export function MoreMenu({ children }: { children: ReactNode }) {
  return (
    <>
      <button
        type="button"
        popoverTarget={MENU_ID}
        aria-label="More actions"
        title="More actions"
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "text-muted-foreground sm:hidden")}
      >
        <EllipsisVertical className="size-5" />
      </button>
      <div
        id={MENU_ID}
        popover="auto"
        role="group"
        aria-label="File actions"
        className="top-14 right-2 bottom-auto left-auto m-0 min-w-56 flex-col gap-0.5 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg max-sm:open:flex sm:contents"
      >
        {children}
      </div>
    </>
  );
}
