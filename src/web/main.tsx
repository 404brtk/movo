import i18n from "./i18n.ts";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen.ts";
import { contentId } from "./lib/content-scroll.ts";
import "./index.css";

function updateDocumentLanguage() {
  const language = i18n.resolvedLanguage ?? "en";
  document.documentElement.lang = language;
  if (isTauri() && getCurrentWindow().label === "main")
    void invoke("set_desktop_language", { language }).catch(reportError);
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute("content", i18n.t("description"));
}
updateDocumentLanguage();
i18n.on("languageChanged", updateDocumentLanguage);

const queryClient = new QueryClient({
  defaultOptions: { queries: { networkMode: "always" }, mutations: { networkMode: "always" } },
});
const router = createRouter({
  routeTree,
  scrollToTopSelectors: [`#${contentId}`],
  context: { queryClient },
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  interface HistoryState {
    moment?: number;
  }
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Application root element is missing");
}
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
