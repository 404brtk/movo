import { useCallback, useState } from "react";

const askOpenKey = "movo.ask.open";
const besideContent = "(width >= 60rem)";

export type PanelMotion = "slide" | "fade" | "none";
export type SetPanelOpen = (open: boolean, how?: "pointer" | "keyboard") => void;

export const panelCoversContent = () => !window.matchMedia(besideContent).matches;

function readStoredAskOpen() {
  try {
    return localStorage.getItem(askOpenKey) === "true";
  } catch {
    return false;
  }
}

function storeAskOpen(open: boolean) {
  try {
    localStorage.setItem(askOpenKey, String(open));
  } catch {
    return;
  }
}

export type SidePanelName = "ask" | "history";

interface SidePanels {
  askOpen: boolean;
  askMotion: PanelMotion;
  historyOpen: boolean;
  historyMotion: PanelMotion;
  historyAvailable: boolean;
}

export function useSidePanels() {
  const [panels, setPanels] = useState<SidePanels>(() => ({
    askOpen: readStoredAskOpen(),
    askMotion: "none",
    historyOpen: false,
    historyMotion: "none",
    historyAvailable: false,
  }));
  const setAskOpen = useCallback<SetPanelOpen>((open, how = "pointer") => {
    storeAskOpen(open);
    setPanels((current) => ({
      ...current,
      askOpen: open,
      askMotion: how === "keyboard" || current.historyOpen ? "none" : "slide",
      historyOpen: false,
      historyMotion: how === "keyboard" ? "none" : "fade",
    }));
  }, []);
  const setHistoryOpen = useCallback<SetPanelOpen>((open, how = "pointer") => {
    setPanels((current) =>
      current.historyOpen === open
        ? current
        : {
            ...current,
            historyOpen: open,
            historyMotion: how === "keyboard" ? "none" : current.askOpen ? "fade" : "slide",
          },
    );
  }, []);
  const setHistoryAvailable = useCallback((available: boolean) => {
    setPanels((current) => ({
      ...current,
      historyAvailable: available,
      historyOpen: current.historyOpen && available,
    }));
  }, []);
  return { ...panels, setAskOpen, setHistoryOpen, setHistoryAvailable };
}
