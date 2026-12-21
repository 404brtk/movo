import { useSyncExternalStore, useState } from "react";
import { cn } from "cn";
import { BrandLogo } from "@/components/ui/brand-logo";
import { buttonVariants } from "@/components/ui/button";
import type { Release } from "../release";
import { detectSystem } from "../system";
import type { Messages } from "../i18n/en";
import { fill } from "../i18n/fill";
import apple from "../assets/logos/apple.svg?url";
import windows from "../assets/logos/windows.svg?url";
import linux from "../assets/logos/linux.svg?url";

const platforms = [
  ["windows", "Windows", windows],
  ["mac", "macOS", apple],
  ["linux", "Linux", linux],
] as const;

const subscribe = () => () => undefined;
export function Downloads({
  t,
  downloadFor,
  release,
}: {
  t: Messages["downloads"];
  downloadFor: string;
  release: Release;
}) {
  const system = useSyncExternalStore(
    subscribe,
    () => detectSystem(navigator),
    () => undefined,
  );
  const [active, setActive] = useState<keyof Release["downloads"]>();
  const mobile = system === "mobile";
  const hint = active ?? system;
  const version = fill(t.version, { version: release.version });

  return (
    <>
      <div className="gets" id="gets">
        {platforms.map(([id, name, logo]) => (
          <a
            key={id}
            href={release.downloads[id]}
            data-slot="button"
            aria-label={fill(downloadFor, { name })}
            className={buttonVariants({
              size: "xl",
              variant: system === id ? "default" : "outline",
            })}
            onPointerOver={() => setActive(id)}
            onFocus={() => setActive(id)}
          >
            <BrandLogo src={logo} className="i solid" data-icon="inline-start" />
            {name}
          </a>
        ))}
      </div>
      <small className="note" id="release">
        {mobile ? `${t.mobile} ${version}` : version}
      </small>
      <small className="note" id="first">
        {!mobile &&
          platforms.map(([id]) => (
            <span key={id} className={cn(hint === id && "on")}>
              {t[id]}
            </span>
          ))}
      </small>
    </>
  );
}
