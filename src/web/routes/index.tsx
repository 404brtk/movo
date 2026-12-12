import { jobError } from "../lib/errors.ts";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type LibraryItem, LibraryQuery, librarySort } from "../../shared/contracts/library.ts";
import type { MeaningIndex } from "../../shared/contracts/search-by-meaning.ts";
import { searchTerms } from "../../shared/search-text.ts";
import { LibraryActions } from "../components/library-actions.tsx";
import { LibraryFilters } from "../components/library-filters.tsx";
import { LibraryList } from "../components/library-list.tsx";
import { LibraryManagement, useLibraryManagement } from "../components/library-management.tsx";
import { LibraryNoMatches } from "../components/library-no-matches.tsx";
import { LibrarySearch } from "../components/library-search.tsx";
import { LibrarySearchResults } from "../components/library-search-results.tsx";
import { LibrarySelectionBar } from "../components/library-selection-bar.tsx";
import { ListSkeleton } from "../components/list-skeleton.tsx";
import { LibrarySort } from "../components/library-sort.tsx";
import { LibraryFacts, LibraryWelcome } from "../components/library-welcome.tsx";
import { Button } from "../components/ui/button.tsx";
import { mediaListOptions } from "../lib/api.ts";
import { recordingCount } from "../lib/library-selection.ts";
import { searchParams } from "../lib/search-params.ts";
import { cn } from "../lib/utils.ts";

export const Route = createFileRoute("/")({
  validateSearch: searchParams(LibraryQuery),
  component: Library,
});

function Library() {
  const { t } = useTranslation("library");
  const search = Route.useSearch();
  const library = useQuery(mediaListOptions(search));
  const items = library.data?.items;
  const filtered = Boolean(search.q?.trim() || search.kind || search.transcript || search.tags);
  const searching = searchTerms(search.q ?? "").length > 0;
  const sort = librarySort(search);
  const firstRun = items?.length === 0 && !filtered;
  return (
    <main className="mx-auto flex max-w-[800px] flex-wrap items-end gap-x-4 px-5 pt-9 pb-16">
      <LibraryManagement items={items ?? []} scope={JSON.stringify(search)}>
        <h1 className="text-[28px]/[34px] font-semibold tracking-[-0.025em] text-balance">
          {t("title")}
        </h1>
        {firstRun ? <LibraryWelcome /> : null}
        <div
          className={
            firstRun
              ? "mt-[22px] flex w-full justify-center"
              : "max-sm:mt-3 max-sm:basis-full sm:ml-auto"
          }
        >
          <LibraryActions />
        </div>
        {firstRun ? (
          <LibraryFacts />
        ) : (
          <div className="w-full">
            <LibraryControls search={search} items={items} searching={searching} />
            {searching && library.data?.searchByMeaning ? (
              <MeaningIndexNote index={library.data.searchByMeaning} />
            ) : null}
            {library.isPending ? <ListSkeleton /> : null}
            {library.isError ? (
              <div role="alert" className="mt-8 space-y-4 rounded-lg border p-6">
                <p className="text-sm">{library.error.message}</p>
                <Button variant="outline" onClick={() => void library.refetch()}>
                  {t("tryAgain")}
                </Button>
              </div>
            ) : null}
            {items?.length === 0 && filtered ? <LibraryNoMatches search={search} /> : null}
            {items && items.length > 0 ? (
              <div aria-busy={library.isPlaceholderData}>
                {searching ? (
                  <LibrarySearchResults items={items} query={search.q ?? ""} />
                ) : (
                  <LibraryList items={items} sort={sort} />
                )}
              </div>
            ) : null}
          </div>
        )}
      </LibraryManagement>
    </main>
  );
}

function MeaningIndexNote({ index }: { index: MeaningIndex }) {
  const { t } = useTranslation("library");
  if (index.error === null && index.indexed === index.total) return null;
  return (
    <p
      role={index.error ? "alert" : undefined}
      className={cn(
        "mt-3 text-xs/[18px] text-pretty",
        index.error ? "wrap-anywhere text-destructive" : "text-muted-foreground tabular-nums",
      )}
    >
      {index.error
        ? t("searchStopped", { error: jobError(index.error) })
        : t("indexProgress", { indexed: index.indexed, total: index.total })}{" "}
      <Link
        to="/settings"
        className="font-medium text-primary-strong hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {t("settings")}
      </Link>
    </p>
  );
}

function LibraryControls({
  search,
  items,
  searching,
}: {
  search: LibraryQuery;
  items: readonly LibraryItem[] | undefined;
  searching: boolean;
}) {
  const { t } = useTranslation("library");
  const selecting = useLibraryManagement().selected.size > 0;
  return (
    <>
      <search aria-label={t("title")}>
        <LibrarySearch search={search} />
        {items && !selecting ? (
          <LibraryFilters search={search}>
            {items.length > 0 ? (
              <span className="flex items-center gap-1">
                {searching ? (
                  <output className="text-xs text-muted-foreground">
                    {recordingCount(items.length)}
                    <span aria-hidden="true"> ·</span>
                  </output>
                ) : null}
                <LibrarySort search={search} />
              </span>
            ) : null}
          </LibraryFilters>
        ) : null}
      </search>
      {selecting ? <LibrarySelectionBar /> : null}
    </>
  );
}
