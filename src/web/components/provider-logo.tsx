import type { ProviderKind } from "../../shared/contracts/ask.ts";
import anthropic from "../assets/providers/anthropic.svg";
import claude from "../assets/providers/claude.svg";
import antigravity from "../assets/providers/antigravity.svg";
import codex from "../assets/providers/codex.svg";
import gemini from "../assets/providers/gemini.svg";
import openai from "../assets/providers/openai.svg";
import openrouter from "../assets/providers/openrouter.svg";
import { cn } from "../lib/utils.ts";

const providers = { anthropic, gemini, openai, openrouter } satisfies Record<ProviderKind, string>;
const logos = { ...providers, claude, codex, antigravity };

export function ProviderLogo({
  kind,
  className,
}: {
  kind: keyof typeof logos;
  className?: string;
}) {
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
