import { buttonVariants } from "@/components/ui/button";
import { Download01Icon, GithubIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

export function LinkButton({
  href,
  large = false,
  label,
}: {
  href: string;
  large?: boolean;
  label: string;
}) {
  const download = href === "#get";
  return (
    <a
      href={href}
      data-slot="button"
      className={buttonVariants({
        variant: download ? "default" : "outline",
        size: large ? "xl" : "default",
      })}
    >
      <HugeiconsIcon
        icon={download ? Download01Icon : GithubIcon}
        className="i"
        data-icon="inline-start"
        aria-hidden="true"
      />
      {label}
    </a>
  );
}
