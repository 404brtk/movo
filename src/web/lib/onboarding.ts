import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { activeModelPhases } from "../../shared/contracts/models.ts";
import { mediaListOptions, modelsOptions } from "./api.ts";
import { onboardingKey } from "./onboarding-key.ts";

function readFinished() {
  try {
    return localStorage.getItem(onboardingKey) === "done";
  } catch {
    return true;
  }
}

function storeFinished() {
  try {
    localStorage.setItem(onboardingKey, "done");
    return true;
  } catch {
    return false;
  }
}

export function useOnboarding() {
  const [finished, setFinished] = useState(readFinished);
  const [decided, setDecided] = useState<"active" | "off" | null>(null);
  const checking = !finished && decided === null;
  const models = useQuery({ ...modelsOptions, enabled: checking });
  const library = useQuery({ ...mediaListOptions({}), enabled: checking });
  const transcription = models.data?.models.find((model) => model.role === "transcription");
  const firstStart =
    transcription?.state === "missing" &&
    !activeModelPhases.includes(transcription.installation.phase) &&
    library.data?.items.length === 0;
  const settled = models.isError || library.isError || (models.isSuccess && library.isSuccess);
  if (checking && settled) setDecided(firstStart ? "active" : "off");
  const existingUser = decided === "off" && models.isSuccess && library.isSuccess && !firstStart;
  useEffect(() => {
    if (existingUser) storeFinished();
  }, [existingUser]);
  return {
    state: finished ? "off" : (decided ?? "checking"),
    finish: () => {
      storeFinished();
      setFinished(true);
    },
  };
}
