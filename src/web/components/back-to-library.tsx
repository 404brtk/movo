import { useTranslation } from "react-i18next";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { buttonVariants } from "./ui/button.tsx";

export function BackToLibrary() {
  const { t } = useTranslation("common");
  return (
    <Link
      to="/"
      aria-label={t("back")}
      className={buttonVariants({ variant: "ghost", size: "sm" })}
    >
      <HugeiconsIcon icon={ArrowLeft02Icon} data-icon="inline-start" aria-hidden="true" />
      {t("library")}
    </Link>
  );
}
