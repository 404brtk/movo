import antigravity from "@/assets/providers/antigravity.svg?url";
import claude from "@/assets/providers/claude.svg?url";
import openai from "@/assets/providers/openai.svg?url";
import bun from "../../assets/logos/bun.svg?url";
import docker from "../../assets/logos/docker.svg?url";

export const address = "http://127.0.0.1:4310";

export const install = [
  {
    name: "Docker",
    logo: docker,
    logoScale: 1,
    lines: [
      "docker run -d --name movo --init -p 127.0.0.1:4310:4310 -v movo-data:/data ghcr.io/404brtk/movo",
    ],
  },
  {
    name: "Bun",
    logo: bun,
    logoScale: 1,
    lines: [
      "git clone https://github.com/404brtk/movo",
      "cd movo",
      "bun install",
      "bun run build",
      "bun run start",
    ],
  },
];

export const agents = [
  {
    name: "Claude Code",
    logo: claude,
    logoScale: 1,
    lines: [`claude mcp add --transport http movo ${address}/mcp`],
  },
  { name: "Codex", logo: openai, logoScale: 2, lines: [`codex mcp add movo --url ${address}/mcp`] },
  {
    name: "Antigravity",
    logo: antigravity,
    logoScale: 1.25,
    lines: [`agy mcp add movo ${address}/mcp`],
  },
];
