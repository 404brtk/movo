import type { ProviderKind } from "../../shared/contracts/ask.ts";
import anthropic from "../assets/providers/anthropic.svg";
import claude from "../assets/providers/claude.svg";
import antigravity from "../assets/providers/antigravity.svg";
import codex from "../assets/providers/codex.svg";
import gemini from "../assets/providers/gemini.svg";
import openai from "../assets/providers/openai.svg";
import openrouter from "../assets/providers/openrouter.svg";
import { BrandLogo } from "./ui/brand-logo.tsx";

const providers = { anthropic, gemini, openai, openrouter } satisfies Record<ProviderKind, string>;
const logos = { ...providers, claude, codex, antigravity };

export function ProviderLogo({
  kind,
  className,
}: {
  kind: keyof typeof logos;
  className?: string;
}) {
  return <BrandLogo src={logos[kind]} className={className} />;
}
