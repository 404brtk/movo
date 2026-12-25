import type { ProviderKind } from "../../shared/contracts/ask.ts";
import anthropic from "../assets/providers/anthropic.svg";
import antigravity from "../assets/providers/antigravity.svg";
import claude from "../assets/providers/claude.svg";
import gemini from "../assets/providers/gemini.svg";
import openai from "../assets/providers/openai.svg";
import openrouter from "../assets/providers/openrouter.svg";
import { cn } from "../lib/utils.ts";
import { BrandLogo } from "./ui/brand-logo.tsx";

type Logo = { src: string; scale?: number; hasColor?: boolean };

const openaiLogo: Logo = { src: openai, scale: 2 };
const providers: Record<ProviderKind, Logo> = {
  anthropic: { src: anthropic },
  gemini: { src: gemini, hasColor: true },
  openai: openaiLogo,
  openrouter: { src: openrouter, hasColor: true },
};
const agents = {
  claude: { src: claude, hasColor: true },
  codex: openaiLogo,
  antigravity: { src: antigravity, scale: 1.25, hasColor: true },
} satisfies Record<string, Logo>;
const logos: Record<ProviderKind | keyof typeof agents, Logo> = { ...providers, ...agents };

export function ProviderLogo({
  kind,
  active,
  className,
}: {
  kind: keyof typeof logos;
  active: boolean;
  className?: string;
}) {
  const { src, scale, hasColor } = logos[kind];
  return (
    <BrandLogo
      src={src}
      scale={scale}
      inColor={active && hasColor}
      className={cn(!active && "text-muted-foreground", className)}
    />
  );
}
