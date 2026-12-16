import { useTranslation } from "react-i18next";
import { CpuIcon, FolderLibraryIcon, Search01Icon } from "@hugeicons/core-free-icons";
import { AccentIcon } from "./accent-icon.tsx";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "./ui/empty.tsx";

export function LibraryWelcome() {
  const { t } = useTranslation("library");
  return (
    <Empty className="mt-[72px] basis-full gap-0 p-0">
      <EmptyHeader className="max-w-[400px] gap-0">
        <EmptyMedia className="mb-0">
          <AccentIcon icon={FolderLibraryIcon} size={44} />
        </EmptyMedia>
        <EmptyTitle className="mt-[22px] text-xl/[26px] font-semibold tracking-[-0.015em]">
          {t("welcome")}
        </EmptyTitle>
        <EmptyDescription className="mt-2 text-sm/[22px]">
          {t("welcomeDescription")}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function LibraryFacts() {
  const { t } = useTranslation("library");
  const facts = [
    {
      id: "copy",
      icon: FolderLibraryIcon,
      title: t("separateCopy"),
      description: t("copyDescription"),
    },
    {
      id: "local",
      icon: CpuIcon,
      title: t("localTranscription"),
      description: t("localDescription"),
    },
    {
      id: "search",
      icon: Search01Icon,
      title: t("searchSpeech"),
      description: t("searchDescription"),
    },
  ] as const;

  return (
    <ul className="mt-[72px] grid w-full gap-6 text-center sm:grid-cols-3">
      {facts.map((fact) => (
        <li key={fact.id} className="flex flex-col items-center">
          <AccentIcon icon={fact.icon} size={20} />
          <h3 className="mt-3 text-[13px]/[normal] font-semibold">{fact.title}</h3>
          <p className="mt-1 text-[12.5px]/[19px] text-balance text-muted-foreground">
            {fact.description}
          </p>
        </li>
      ))}
    </ul>
  );
}
