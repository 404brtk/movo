import { useId } from "react";
import { AiEditingIcon } from "@hugeicons/core-free-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ModelCatalog } from "../../shared/contracts/models.ts";
import { chooseCorrection, defaultModelOptions, modelsOptions } from "../lib/api.ts";
import { AccentIcon } from "./accent-icon.tsx";
import { Switch } from "./ui/switch.tsx";

export function CorrectionRow({ catalog }: { catalog: ModelCatalog }) {
  const switchId = useId();
  const descriptionId = useId();
  const client = useQueryClient();
  const defaultModel = useQuery(defaultModelOptions);
  const choice = useMutation({
    mutationFn: chooseCorrection,
    onSuccess: ({ correctWithAi }) =>
      client.setQueryData(
        modelsOptions.queryKey,
        (current) => current && { ...current, correctWithAi },
      ),
  });
  const model = defaultModel.data;
  const checked = choice.isPending ? choice.variables.correctWithAi : catalog.correctWithAi;
  const description = choice.error
    ? choice.error.message
    : model
      ? `After each transcription, ${model.modelName} fixes misheard names and terms. The transcript is sent to it.`
      : "Connect a model under Ask to fix misheard names and terms after each transcription.";
  return (
    <li className="flex items-center gap-3.5 py-3">
      <span className="w-[30px] shrink-0 self-start pt-px">
        <AccentIcon icon={AiEditingIcon} size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <label htmlFor={switchId} className="block text-[13.5px]/[normal] font-medium">
          Correct with AI
        </label>
        <p
          id={descriptionId}
          role={choice.error ? "alert" : undefined}
          className={
            choice.error
              ? "mt-px text-xs/[18px] wrap-anywhere text-destructive"
              : "mt-px text-xs/[18px] text-pretty text-muted-foreground"
          }
        >
          {description}
        </p>
      </div>
      <Switch
        id={switchId}
        checked={checked}
        disabled={choice.isPending || (!model && !checked)}
        aria-describedby={descriptionId}
        onCheckedChange={(correctWithAi) => choice.mutate({ correctWithAi })}
      />
    </li>
  );
}
