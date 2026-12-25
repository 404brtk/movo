import { Fragment, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "cn";
import { BrandLogo } from "@/components/ui/brand-logo";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Messages } from "../i18n/en";
import mcp from "../assets/logos/modelcontextprotocol.svg?url";
import { CopyButton } from "../components/CopyButton";
import { useThumb } from "../components/useThumb";
import { address, agents, install } from "./commands/tabs";
import { Gpu, Typed } from "./commands/Typed";

const noopSubscribe = () => () => undefined;

function subscribeWay(notify: () => void) {
  document.addEventListener("waychange", notify);
  return () => document.removeEventListener("waychange", notify);
}

function readWay() {
  const raw = document.getElementById("how")?.dataset.way;
  if (raw === undefined) return install.length - 1;
  const index = Number(raw);
  return install[index] ? index : install.length - 1;
}

export function Commands({
  t,
  agent = false,
  gpu,
}: {
  t: Messages["commands"];
  agent?: boolean;
  gpu?: string;
}) {
  const id = agent ? "mcp" : "how";
  const tabs = agent ? agents : install;
  const [agentTab, setAgentTab] = useState(0);
  const installTab = useSyncExternalStore(
    agent ? noopSubscribe : subscribeWay,
    agent ? () => 0 : readWay,
    () => install.length - 1,
  );
  const selected = agent ? agentTab : installTab;
  const group = useRef<HTMLDivElement>(null);
  const thumb = useThumb(group, "[aria-pressed]", selected);
  const tab = tabs[selected];
  if (!tab) throw new Error(`Missing command tab ${selected}`);

  const text = tab.lines.join("\n");

  return (
    <div className="code" id={id}>
      <div className="codehead">
        <ToggleGroup
          ref={group}
          id={`${id}-tabs`}
          className="tabs"
          aria-label={agent ? t.agent : t.how}
          value={[tab.name]}
          onValueChange={([name]) => {
            const index = tabs.findIndex((option) => option.name === name);
            if (index < 0) return;
            if (agent) {
              setAgentTab(index);
              return;
            }
            const host = document.getElementById("how");
            if (host) {
              host.dataset.way = String(index);
              document.dispatchEvent(new Event("waychange"));
            }
          }}
        >
          {thumb && <i className="thumb" style={thumb} />}
          {tabs.map(({ name, logo, logoScale }, index) => (
            <ToggleGroupItem value={name} key={name} aria-label={name}>
              <BrandLogo
                src={logo}
                scale={logoScale}
                inColor={agent && index === selected}
                className="i solid"
              />
              <span>{name}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <CopyButton
          getText={() => text}
          label={t.copy}
          copiedLabel={t.copied}
          failedLabel={t.failed}
          resetKey={selected}
          className="copy"
        />
      </div>
      <div className="sheets">
        {tabs.map(({ name, lines }, index) => (
          <div
            key={name}
            className={cn("paper", index === selected && "on")}
            inert={index !== selected}
          >
            <pre>
              {lines.map((line, number) => (
                <Fragment key={number}>
                  {number > 0 && "\n"}
                  <Typed line={line} />
                </Fragment>
              ))}
            </pre>
            {name === "Docker" && gpu && (
              <p>
                <Gpu message={gpu} />
              </p>
            )}
          </div>
        ))}
      </div>
      <p className="codefoot">
        {agent ? (
          <>
            <BrandLogo src={mcp} className="i solid inline-block" />
            {t.mcp}
          </>
        ) : (
          <>
            {t.openLocal} <a href={address}>127.0.0.1:4310</a>.
          </>
        )}
      </p>
    </div>
  );
}
