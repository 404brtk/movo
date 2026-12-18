import { useTranslation } from "react-i18next";
import { useState } from "react";
import {
  ArrowDown01Icon,
  Delete02Icon,
  GlobeIcon,
  RefreshIcon,
  TranslateIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { TranslationLanguage } from "../../shared/contracts/languages.ts";
import type { TranslationStatus } from "../../shared/contracts/translations.ts";
import { deleteTranslation, translationsOptions } from "../lib/api.ts";
import { formatDay } from "../lib/format.ts";
import { cn } from "../lib/utils.ts";
import { ConfirmDialog } from "./confirm-dialog.tsx";
import { useRecordingLanguage } from "./recording-language.tsx";
import { Button } from "./ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { openChevron } from "./menu-icon.tsx";

export const originalValue = "original";

export const translatedBy = ({ translatedBy: model, translatedAt }: TranslationStatus) =>
  [model, translatedAt === null ? null : formatDay(translatedAt)].filter(Boolean).join(" · ");

export const chosenLanguage = (value: unknown) =>
  Schema.is(TranslationLanguage)(value) ? value : null;

export function LanguageRadioItems() {
  const { t } = useTranslation("recording");
  const { saved, nameOf, originalLanguage } = useRecordingLanguage();
  return (
    <>
      <DropdownMenuRadioItem value={originalValue} closeOnClick>
        <span className="grid gap-0.5 py-0.5">
          {nameOf(null)}
          {originalLanguage ? (
            <span className="text-[11.5px] text-muted-foreground">{t("original")}</span>
          ) : null}
        </span>
      </DropdownMenuRadioItem>
      {saved.map((translation) => (
        <DropdownMenuRadioItem key={translation.language} value={translation.language} closeOnClick>
          <span className="grid min-w-0 gap-0.5 py-0.5">
            {nameOf(translation.language)}
            <span className="truncate text-[11.5px] text-muted-foreground">
              {translatedBy(translation)}
            </span>
          </span>
        </DropdownMenuRadioItem>
      ))}
    </>
  );
}

export function LanguageMenu() {
  const { t } = useTranslation("recording");
  const { mediaId, language, nameOf, choose, translate, statusOf } = useRecordingLanguage();
  const client = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const remove = useMutation({
    mutationFn: (target: TranslationLanguage) => deleteTranslation(mediaId, target),
    onSuccess: (list) => {
      client.setQueryData(translationsOptions(mediaId).queryKey, list);
      setDeleting(false);
      choose(null);
    },
  });
  const name = nameOf(language);
  const busy =
    language !== null && ["queued", "running"].includes(statusOf(language)?.status ?? "");
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="toggle" size="sm" className="max-sm:w-7 max-sm:px-0" />}
          aria-label={t("language", { name })}
          data-active={language === null ? undefined : ""}
        >
          <HugeiconsIcon icon={GlobeIcon} data-icon="inline-start" aria-hidden="true" />
          <span className="max-w-28 truncate max-sm:sr-only">{name}</span>
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            aria-hidden="true"
            className={cn("-mr-1 size-3.5 opacity-60 max-sm:hidden", openChevron)}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto max-w-72 min-w-60">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("readIn")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={language ?? originalValue}
              onValueChange={(value) => choose(chosenLanguage(value))}
            >
              <LanguageRadioItems />
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuGroup className="mt-1.5">
            <DropdownMenuItem onClick={() => translate({ language: null, fresh: false })}>
              <HugeiconsIcon icon={TranslateIcon} aria-hidden="true" />
              {t("translateAnother")}
            </DropdownMenuItem>
            {language ? (
              <>
                <DropdownMenuItem
                  disabled={busy}
                  onClick={() => translate({ language, fresh: true })}
                >
                  <HugeiconsIcon icon={RefreshIcon} aria-hidden="true" />
                  {t("translateAgainMenu", { name })}
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onClick={() => setDeleting(true)}>
                  <HugeiconsIcon icon={Delete02Icon} aria-hidden="true" />
                  {t("deleteVersionMenu", { name })}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={deleting}
        onOpenChange={(open) => {
          setDeleting(open);
          remove.reset();
        }}
        icon={Delete02Icon}
        title={t("deleteVersion", { name })}
        description={t("deleteVersionHint", { name })}
        keep={t("keep")}
        confirm={t("deleteLanguage", { name })}
        pending={t("deleting")}
        busy={remove.isPending}
        error={remove.error?.message ?? null}
        severity="permanent"
        onConfirm={() => {
          if (language) remove.mutate(language);
        }}
      />
    </>
  );
}
