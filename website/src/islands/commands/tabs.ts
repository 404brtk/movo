import antigravity from "../../assets/logos/antigravity.svg?url";
import bun from "../../assets/logos/bun.svg?url";
import claude from "../../assets/logos/claude.svg?url";
import codex from "../../assets/logos/codex.svg?url";
import docker from "../../assets/logos/docker.svg?url";

export const address = "http://127.0.0.1:4310";

export const install = [
  {
    name: "Docker",
    logo: docker,
    lines: [
      "docker run -d --name movo --init -p 127.0.0.1:4310:4310 -v movo-data:/data ghcr.io/404brtk/movo",
    ],
  },
  {
    name: "Bun",
    logo: bun,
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
    lines: [`claude mcp add --transport http movo ${address}/mcp`],
  },
  { name: "Codex", logo: codex, lines: [`codex mcp add movo --url ${address}/mcp`] },
  { name: "Antigravity", logo: antigravity, lines: [`agy mcp add movo ${address}/mcp`] },
];
