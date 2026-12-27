import type { Page } from "@playwright/test";
import { Schema } from "effect";
import { ModelCatalog, type ModelStatus } from "../../src/shared/contracts/models.ts";

export async function catalogWithInstalled(
  page: Page,
  url: string,
  ...ids: ModelStatus["id"][]
): Promise<ModelCatalog> {
  const catalog = Schema.decodeUnknownSync(ModelCatalog)(
    await (await page.request.get(url)).json(),
  );
  return {
    ...catalog,
    models: catalog.models.map((model) =>
      ids.includes(model.id) ? { ...model, state: "ready" } : model,
    ),
  };
}
