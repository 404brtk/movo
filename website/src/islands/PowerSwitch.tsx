import { useSyncExternalStore } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Messages } from "../i18n/en";

function subscribeConnection(notify: () => void) {
  window.addEventListener("connectionchange", notify);
  return () => window.removeEventListener("connectionchange", notify);
}

const readConnection = () => !document.body.classList.contains("offline");

export function PowerSwitch({ t }: { t: Messages["power"] }) {
  const online = useSyncExternalStore(subscribeConnection, readConnection, () => true);
  return (
    <>
      <ToggleGroup
        className="inline-flex"
        id="net"
        variant="segmented"
        aria-label={t.network}
        value={[online ? "on" : "off"]}
        onValueChange={([value]) => {
          if (value)
            window.dispatchEvent(new CustomEvent("connectcable", { detail: value === "on" }));
        }}
      >
        <ToggleGroupItem value="on">{t.online}</ToggleGroupItem>
        <ToggleGroupItem value="off">{t.offline}</ToggleGroupItem>
      </ToggleGroup>
      <output id="netsay">{online ? t.connected : t.disconnected}</output>
    </>
  );
}
declare global {
  interface WindowEventMap {
    connectionchange: CustomEvent<boolean>;
    connectcable: CustomEvent<boolean>;
  }
}
