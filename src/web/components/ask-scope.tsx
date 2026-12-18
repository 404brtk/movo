import { useTranslation } from "react-i18next";
import i18n from "../i18n.ts";
import { useId, useState } from "react";
import { ArrowDown01Icon, LibraryIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { maxScopeRecordings, type ChatScope } from "../../shared/contracts/ask.ts";
import { maxTagsPerRecording, type Tag } from "../../shared/contracts/tags.ts";
import { mediaListOptions, tagsOptions } from "../lib/api.ts";
import { tagCountLabel } from "../lib/tags.ts";
import { TagOrb, TagOrbStack } from "./tag-chip.tsx";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu.tsx";
import { Input } from "./ui/input.tsx";
import { openChevron } from "./menu-icon.tsx";

const scopeTags = (scope: ChatScope | null, tags: readonly Tag[]) =>
  tags.filter((tag) => scope?.tagIds?.includes(tag.id));

export function scopeLabel(scope: ChatScope | null, tags: readonly Tag[] = []) {
  if (scope?.mediaIds) return i18n.t("ask:recordings", { count: scope.mediaIds.length });
  const kind = scope?.kind ? i18n.t(`ask:${scope.kind}`) : null;
  if (scope?.tagIds) {
    const [only] = scopeTags(scope, tags);
    const tagged =
      scope.tagIds.length === 1 && only ? only.name : tagCountLabel(scope.tagIds.length);
    return kind ? `${kind}, ${tagged}` : tagged;
  }
  return kind ?? i18n.t("ask:allRecordings");
}

const withTags = (kind: ChatScope["kind"], tagIds: readonly string[]): ChatScope | null =>
  kind || tagIds.length > 0
    ? { ...(kind ? { kind } : {}), ...(tagIds.length > 0 ? { tagIds } : {}) }
    : null;

export function scopePlaceholder(scope: ChatScope | null, tags: readonly Tag[]) {
  if (!scope?.tagIds) return i18n.t("ask:askLibrary");
  const named = scopeTags(scope, tags);
  return scope.tagIds.length <= 2 && named.length === scope.tagIds.length
    ? i18n.t("ask:askTagged", {
        tags: new Intl.ListFormat(i18n.language).format(named.map((tag) => tag.name)),
      })
    : i18n.t("ask:askTags", { tags: tagCountLabel(scope.tagIds.length) });
}

function ChooseRecordings({
  open,
  onOpenChange,
  initial,
  onChoose,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: readonly string[];
  onChoose: (mediaIds: string[]) => void;
}) {
  const { t } = useTranslation("ask");

  const searchId = useId();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState<string[]>([...initial]);
  const recordings = useQuery({
    ...mediaListOptions({ transcript: "available", sort: "title" }),
    enabled: open,
  });
  const terms = search.trim().toLowerCase();
  const items = (recordings.data?.items ?? []).filter(
    (item) => !terms || item.title.toLowerCase().includes(terms),
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>{t("chooseRecordings")}</DialogTitle>
          <DialogDescription>{t("chosenOnly")}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0 px-5 pt-3.5">
          <label htmlFor={searchId} className="sr-only">
            {t("findRecording")}
          </label>
          <Input
            id={searchId}
            placeholder={t("findRecording")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <ul
            aria-label={t("transcribedRecordings")}
            className="-mx-1.5 mt-2 max-h-[300px] overflow-y-auto"
          >
            {recordings.isError ? (
              <li role="alert" className="px-1.5 py-2 text-xs text-destructive">
                {recordings.error.message}
              </li>
            ) : null}
            {items.map((item) => (
              <li key={item.id}>
                <label className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-muted">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={chosen.includes(item.id)}
                    disabled={!chosen.includes(item.id) && chosen.length >= maxScopeRecordings}
                    onChange={(event) =>
                      setChosen((current) =>
                        event.target.checked
                          ? [...current, item.id]
                          : current.filter((id) => id !== item.id),
                      )
                    }
                  />
                  <span className="min-w-0 truncate text-[13px]">{item.title}</span>
                </label>
              </li>
            ))}
            {recordings.isSuccess && items.length === 0 ? (
              <li className="px-1.5 py-2 text-xs text-muted-foreground">{t("noMatching")}</li>
            ) : null}
          </ul>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button
            disabled={chosen.length === 0}
            onClick={() => {
              onChoose(chosen);
              onOpenChange(false);
            }}
          >
            {chosen.length === 0
              ? t("chooseRecordings")
              : t("useScope", { scope: scopeLabel({ mediaIds: chosen }) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ScopePicker({
  scope,
  onChange,
  disabled,
}: {
  scope: ChatScope | null;
  onChange: (scope: ChatScope | null) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation("ask");

  const [choosing, setChoosing] = useState(false);
  const tags = useQuery(tagsOptions);
  const allTags = tags.data ?? [];
  const value = scope?.mediaIds ? "chosen" : (scope?.kind ?? "all");
  const chosenTags = scope?.tagIds ?? [];
  const label = scopeLabel(scope, allTags);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={disabled}
          aria-label={t("scope", { label })}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-45 aria-expanded:bg-muted aria-expanded:text-foreground"
        >
          {scope?.tagIds ? (
            <TagOrbStack tags={scopeTags(scope, allTags)} ring="var(--background)" />
          ) : (
            <HugeiconsIcon icon={LibraryIcon} size={14} aria-hidden="true" />
          )}
          {label}
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={14}
            aria-hidden="true"
            className={openChevron}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-[240px]">
          <DropdownMenuRadioGroup
            value={value}
            onValueChange={(next) => {
              if (next === "all") onChange(withTags(undefined, chosenTags));
              if (next === "audio" || next === "video") onChange(withTags(next, chosenTags));
            }}
          >
            <DropdownMenuRadioItem value="all">{t("allRecordings")}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="audio">{t("audio")}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="video">{t("video")}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>{t("withTags")}</DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-[320px] w-[236px]">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t("withAllTags")}</DropdownMenuLabel>
                {tags.isError ? (
                  <DropdownMenuItem disabled>{tags.error.message}</DropdownMenuItem>
                ) : allTags.length === 0 && tags.isSuccess ? (
                  <DropdownMenuItem disabled>{t("noTags")}</DropdownMenuItem>
                ) : null}
                {allTags.map((tag) => {
                  const checked = chosenTags.includes(tag.id);
                  return (
                    <DropdownMenuItem
                      key={tag.id}
                      role="menuitemcheckbox"
                      aria-checked={checked}
                      disabled={!checked && chosenTags.length >= maxTagsPerRecording}
                      closeOnClick={false}
                      className="pl-1.5"
                      onClick={() =>
                        onChange(
                          withTags(
                            scope?.kind,
                            checked
                              ? chosenTags.filter((id) => id !== tag.id)
                              : [...chosenTags, tag.id],
                          ),
                        )
                      }
                    >
                      <TagOrb tag={tag} state={checked ? "all" : "none"} />
                      <span className="truncate">{tag.name}</span>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onClick={() => setChoosing(true)}>
            {t("chooseRecordingsMenu")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {choosing ? (
        <ChooseRecordings
          open={choosing}
          onOpenChange={setChoosing}
          initial={scope?.mediaIds ?? []}
          onChoose={(mediaIds) => onChange({ mediaIds })}
        />
      ) : null}
    </>
  );
}
