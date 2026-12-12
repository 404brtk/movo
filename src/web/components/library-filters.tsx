import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { LibraryQuery } from "../../shared/contracts/library.ts";
import { SegmentedChoice } from "./segmented-choice.tsx";

export function LibraryFilters({
  search,
  children,
}: {
  search: LibraryQuery;
  children?: ReactNode;
}) {
  const { t } = useTranslation("library");
  const navigate = useNavigate({ from: "/" });
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2.5">
      <SegmentedChoice
        label={t("type")}
        size="sm"
        options={[
          ["any", t("all")],
          ["audio", t("audio")],
          ["video", t("video")],
        ]}
        value={search.kind ?? "any"}
        onValueChange={(kind) =>
          void navigate({
            search: (previous) => ({ ...previous, kind: kind === "any" ? undefined : kind }),
          })
        }
      />
      <SegmentedChoice
        label={t("transcript")}
        size="sm"
        options={[
          ["any", t("any")],
          ["available", t("transcribed")],
          ["missing", t("notYet")],
        ]}
        value={search.transcript ?? "any"}
        onValueChange={(transcript) =>
          void navigate({
            search: (previous) => ({
              ...previous,
              transcript: transcript === "any" ? undefined : transcript,
            }),
          })
        }
      />
      <div className="ml-auto">{children}</div>
    </div>
  );
}
