export interface InstallationState<Phase extends string = string> {
  readonly phase: Phase;
  readonly downloadedBytes: number;
  readonly error: string | null;
}

export function idleInstallation<Phase extends string>(): InstallationState<Phase | "idle"> {
  return { phase: "idle", downloadedBytes: 0, error: null };
}

export function reconcileInstallation<Phase extends string>(
  current: InstallationState<Phase | "idle" | "complete">,
  ready: boolean,
): InstallationState<Phase | "idle" | "complete"> {
  if (ready && current.phase !== "idle" && current.phase !== "complete") return idleInstallation();
  if (!ready && current.phase === "complete") return idleInstallation();
  return current;
}
