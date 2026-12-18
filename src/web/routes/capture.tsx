import { isTauri } from "@tauri-apps/api/core";
import { createFileRoute } from "@tanstack/react-router";
import { CapturePanel } from "../components/capture-panel.tsx";
import { NotFound } from "../components/not-found.tsx";

export const Route = createFileRoute("/capture")({
  component: () => (isTauri() ? <CapturePanel /> : <NotFound />),
});
