import type { ProviderKind } from "../../shared/contracts/ask.ts";
import anthropic from "../assets/providers/anthropic.svg";
import openai from "../assets/providers/openai.svg";
import openrouter from "../assets/providers/openrouter.svg";
import { cn } from "../lib/utils.ts";

const logos = { anthropic, openai, openrouter } as const satisfies Record<ProviderKind, string>;

export function ProviderLogo({ kind, className }: { kind: ProviderKind; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block size-5 bg-current mask-size-[83.333%] mask-center mask-no-repeat",
        className,
      )}
      style={{ maskImage: `url("${logos[kind]}")` }}
    />
  );
}
