import type { ComponentProps, ReactNode, Ref } from "react";
import { Link } from "@tanstack/react-router";
import type { LibraryItem } from "../../shared/contracts/library.ts";
import { cn } from "../lib/utils.ts";
import { MediaThumbnail } from "./media-thumbnail.tsx";

export function MediaRow({
  item,
  title,
  titleSuffix,
  details,
  status,
  leading,
  editor,
  linkRef,
  className,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  item: LibraryItem;
  title: ReactNode;
  titleSuffix?: ReactNode;
  details: ReactNode;
  status: ReactNode;
  leading?: ReactNode;
  editor?: ReactNode;
  linkRef?: Ref<HTMLAnchorElement>;
}) {
  return (
    <div
      {...props}
      className={cn(
        "group relative flex items-center gap-3.5 rounded-[10px] px-2.5 has-[[data-row-link]:focus-visible]:ring-2 has-[[data-row-link]:focus-visible]:ring-ring/50",
        className,
      )}
    >
      {leading ?? <MediaThumbnail item={item} />}
      <div className="min-w-0 flex-1">
        {editor ?? (
          <>
            <Link
              ref={linkRef}
              to="/media/$mediaId"
              params={{ mediaId: item.id }}
              aria-label={`Open ${item.title}${item.pinnedAt === null ? "" : ", pinned"}`}
              data-row-link={item.id}
              className="flex items-center gap-1.5 text-sm/5 font-medium outline-none after:absolute after:inset-0 after:rounded-[10px]"
            >
              <span className="truncate">{title}</span>
              {titleSuffix}
            </Link>
            <div className="-my-0.5 truncate py-0.5 text-xs/[normal] text-muted-foreground tabular-nums">
              {details}
            </div>
          </>
        )}
      </div>
      <div className="pointer-events-none relative flex shrink-0 items-center gap-1.5 [&_a,&_button]:pointer-events-auto">
        {status}
      </div>
    </div>
  );
}
