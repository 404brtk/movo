import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { completeOnboarding, onboardingOptions } from "./api.ts";

export function useOnboarding() {
  const queryClient = useQueryClient();
  const status = useQuery(onboardingOptions);
  const finish = useMutation({
    mutationFn: completeOnboarding,
    onSuccess: (next) => {
      queryClient.setQueryData(onboardingOptions.queryKey, next);
    },
  });
  return {
    state: status.isPending
      ? ("checking" as const)
      : status.isError
        ? ("error" as const)
        : status.data.completed
          ? ("off" as const)
          : ("active" as const),
    error: status.error?.message ?? null,
    retrying: status.isFetching,
    retry: () => void status.refetch(),
    finish: () => finish.mutate(),
    finishing: finish.isPending,
    finishError: finish.error?.message ?? null,
  };
}
