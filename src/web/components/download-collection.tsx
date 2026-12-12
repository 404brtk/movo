import { Trans, useTranslation } from "react-i18next";
import { useEffect, useId, useRef, useState } from "react";
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  Playlist03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { YouTubeCollection } from "../../shared/download-sources.ts";
import { ApiError, collectionOptions, ytdlpOptions } from "../lib/api.ts";
import type { LinkRow } from "../lib/download-links.ts";
import { formatDuration } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { MediaThumbnail } from "./media-thumbnail.tsx";
import { Spinner } from "./spinner.tsx";
import { Button } from "./ui/button.tsx";
import { Checkbox } from "./ui/checkbox.tsx";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog.tsx";
import { YtdlpSetup } from "./ytdlp-setup.tsx";

export function CollectionSource({
  kind,
  title,
}: {
  kind: YouTubeCollection["kind"];
  title: string | null | undefined;
}) {
  const { t } = useTranslation("downloads");
  const type = kind === "playlist" ? t("playlist") : t("channel");
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-8 shrink-0 place-items-center text-muted-foreground">
        <HugeiconsIcon icon={Playlist03Icon} size={18} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span
          className="line-clamp-3 text-[13px]/[18px] font-medium wrap-anywhere text-foreground"
          title={title ?? undefined}
        >
          {title || type}
        </span>
        {title ? <span className="block text-xs/4 text-muted-foreground">{type}</span> : null}
      </span>
    </span>
  );
}

export function DownloadCollection({
  source,
  rows,
  onBack,
  onAdd,
}: {
  source: YouTubeCollection;
  rows: readonly LinkRow[];
  onBack: (title?: string | null) => void;
  onAdd: (urls: readonly string[], title?: string | null) => void;
}) {
  const { t } = useTranslation("downloads");
  const id = useId();
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const loadMore = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const ytdlp = useQuery(ytdlpOptions);
  const ready = ytdlp.data?.ytdlp.state === "ready";
  const queryClient = useQueryClient();
  const options = collectionOptions(source.url);
  const collection = useInfiniteQuery({ ...options, enabled: ready });
  const seen = new Set<string>();
  const videos =
    collection.data?.pages.flatMap((page) =>
      page.videos.filter((video) => {
        if (seen.has(video.url)) return false;
        seen.add(video.url);
        return true;
      }),
    ) ?? [];
  const title = collection.data?.pages[0]?.title;
  const existing = new Set(rows.map((row) => row.key));
  const selectable = videos.filter((video) => !existing.has(video.url));
  const allSelected = selectable.length > 0 && selected.size === selectable.length;
  const selectAllId = `${id}-all`;
  const error = ytdlp.error ?? collection.error;
  const loadingMore = collection.isFetchingNextPage;
  const pageError = collection.isFetchNextPageError ? collection.error : null;
  const restartNeeded = pageError instanceof ApiError && pageError.status === 409;
  useEffect(() => back.current?.focus(), []);

  const loadNextPage = async () => {
    const button = loadMore.current;
    const result = await collection.fetchNextPage();
    if (
      !result.hasNextPage &&
      !result.isError &&
      (document.activeElement === button || document.activeElement === document.body)
    )
      (list.current ?? back.current)?.focus({ preventScroll: true });
  };

  return (
    <>
      <DialogHeader className="shrink-0 flex-row items-center justify-start gap-1.5 pl-3">
        <Button
          ref={back}
          variant="ghost"
          size="icon-sm"
          aria-label={t("back")}
          onClick={() => onBack(title)}
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} aria-hidden="true" />
        </Button>
        <DialogTitle>{t("chooseVideos")}</DialogTitle>
      </DialogHeader>
      <div className="flex min-h-0 flex-col gap-3 px-5 pt-2.5 pb-4 max-sm:px-4">
        <DialogDescription className="shrink-0">
          <CollectionSource kind={source.kind} title={title} />
        </DialogDescription>
        {ytdlp.data && !ready ? (
          <div className="overflow-y-auto overscroll-contain scroll-shadow-y">
            <YtdlpSetup
              className="rounded-xl p-4 shadow-[inset_0_0_0_1px_var(--color-border)]"
              onClose={() => onBack()}
            />
          </div>
        ) : !collection.data ? (
          error ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p role="alert" className="text-xs/[17px] wrap-anywhere text-destructive">
                {error.message}
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void (ytdlp.error ? ytdlp.refetch() : collection.refetch())}
              >
                {t("tryAgain")}
              </Button>
            </div>
          ) : (
            <output className="flex items-center gap-2 text-xs/[17px] text-muted-foreground">
              <Spinner /> {t("loading")}
            </output>
          )
        ) : (
          <div
            className={cn(
              "flex min-h-0 flex-col",
              pageError ? "gap-2" : "overflow-hidden rounded-xl border bg-background",
            )}
          >
            {videos.length > 0 ? (
              <div
                className={cn(
                  "flex min-h-0 flex-col",
                  pageError && "overflow-hidden rounded-xl border bg-background",
                )}
              >
                {selectable.length > 0 ? (
                  <fieldset
                    aria-label={t("loaded")}
                    className="m-0 flex min-w-0 shrink-0 items-center gap-2.5 border-0 border-b px-3 py-2 max-sm:px-2.5"
                  >
                    <Checkbox
                      id={selectAllId}
                      checked={allSelected}
                      indeterminate={selected.size > 0 && !allSelected}
                      onCheckedChange={(checked) =>
                        setSelected(new Set(checked ? selectable.map((video) => video.url) : []))
                      }
                    />
                    <label
                      htmlFor={selectAllId}
                      className="text-[13px] font-medium whitespace-nowrap"
                    >
                      {t("selectAll")}
                    </label>
                    <output
                      aria-live="polite"
                      className="text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums"
                    >
                      <Trans
                        t={t}
                        i18nKey="selected"
                        values={{ count: selected.size, total: selectable.length }}
                        components={{ label: <span className="max-sm:sr-only" /> }}
                      />
                    </output>
                  </fieldset>
                ) : null}
                <ul
                  ref={list}
                  tabIndex={-1}
                  aria-label={t("collection")}
                  className="max-h-72 min-h-0 overflow-y-auto overscroll-contain outline-none scroll-shadow-y"
                >
                  {videos.map((video, index) => {
                    const checkboxId = `${id}-${index}`;
                    const checked = selected.has(video.url);
                    const duplicate = existing.has(video.url);
                    return (
                      <li
                        key={video.url}
                        className={cn(
                          "flex items-center gap-2.5 border-t bg-background px-3 first:border-t-0 max-sm:px-2.5",
                          !duplicate && "hover:bg-subtle",
                          checked && "bg-tint hover:bg-highlight",
                        )}
                      >
                        <Checkbox
                          id={checkboxId}
                          checked={checked}
                          disabled={duplicate}
                          onCheckedChange={(value) =>
                            setSelected((current) => {
                              const next = new Set(current);
                              if (value) next.add(video.url);
                              else next.delete(video.url);
                              return next;
                            })
                          }
                        />
                        <label
                          htmlFor={checkboxId}
                          className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 py-2"
                        >
                          <MediaThumbnail
                            item={{ id: video.url, kind: "video" }}
                            className="max-[360px]:hidden"
                          />
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                "block text-[13px]/[18px] font-medium wrap-anywhere",
                                duplicate && "text-muted-foreground",
                              )}
                            >
                              {video.title}
                            </span>
                            {duplicate ? (
                              <span className="block text-xs/4 text-muted-foreground">
                                {t("inDraft")}
                              </span>
                            ) : null}
                          </span>
                          {video.durationSeconds !== null ? (
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {formatDuration(video.durationSeconds)}
                            </span>
                          ) : null}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <p className="px-3 py-2.5 text-xs/[17px] text-muted-foreground">{t("emptyPage")}</p>
            )}
            {collection.hasNextPage ? (
              <div
                className={cn(
                  "flex shrink-0 flex-wrap items-center gap-2 bg-subtle px-3 py-2",
                  pageError ? "justify-end rounded-xl border" : "justify-center border-t",
                )}
              >
                {pageError ? (
                  <div className="flex min-w-0 flex-1 basis-36 items-start gap-2">
                    <HugeiconsIcon
                      icon={AlertCircleIcon}
                      className="mt-px size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <p
                      role="alert"
                      className="min-w-0 text-xs/[17px] wrap-anywhere text-muted-foreground"
                    >
                      {pageError.message}
                      {restartNeeded && selected.size > 0 ? " " + t("addBeforeRestart") : null}
                    </p>
                  </div>
                ) : null}
                <Button
                  ref={loadMore}
                  variant="outline"
                  size="sm"
                  focusableWhenDisabled
                  disabled={loadingMore}
                  aria-busy={loadingMore}
                  onClick={() => {
                    if (restartNeeded) {
                      setSelected(new Set());
                      back.current?.focus();
                      void queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
                    } else void loadNextPage();
                  }}
                >
                  {loadingMore ? (
                    <>
                      <Spinner /> {t("loadingMore")}
                    </>
                  ) : restartNeeded ? (
                    t("restart")
                  ) : collection.isFetchNextPageError ? (
                    t("retryLoad")
                  ) : (
                    <>
                      {t("loadMore")}
                      <HugeiconsIcon
                        icon={ArrowDown01Icon}
                        className="size-3.5"
                        aria-hidden="true"
                      />
                    </>
                  )}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </div>
      <DialogFooter className="mt-0 shrink-0 flex-row justify-end max-sm:px-4">
        <Button
          disabled={!ready || selected.size === 0}
          onClick={() =>
            onAdd(
              videos.filter((video) => selected.has(video.url)).map((video) => video.url),
              title,
            )
          }
        >
          {selected.size === 0 ? t("addVideos") : t("addCount", { count: selected.size })}
        </Button>
      </DialogFooter>
    </>
  );
}
