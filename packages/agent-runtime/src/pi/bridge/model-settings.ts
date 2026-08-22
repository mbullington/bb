import type { SettingsManager } from "@earendil-works/pi-coding-agent";
import type { PiModelServices } from "./model-runtime.js";
import { loadPiModelScope, refreshPiModelCatalog } from "./model-list.js";

export interface PiModelSettingsModel {
  id: string;
  displayName: string;
  provider: string;
  reasoning: boolean;
}

export interface PiModelSettingsSnapshot {
  models: PiModelSettingsModel[];
  enabledModelIds: string[] | null;
}

function toCanonicalId(model: { provider: string; id: string }): string {
  return `${model.provider}/${model.id}`;
}

export async function readPiModelSettings(
  services: PiModelServices,
): Promise<PiModelSettingsSnapshot> {
  await refreshPiModelCatalog(services.modelRuntime);
  const { availableModels, enabledModelIds } = await loadPiModelScope(services);
  const models: PiModelSettingsModel[] = [];
  for (const model of availableModels) {
    if (
      typeof model.id !== "string" ||
      model.id.length === 0 ||
      typeof model.provider !== "string" ||
      model.provider.length === 0 ||
      typeof model.name !== "string"
    ) {
      continue;
    }
    models.push({
      id: toCanonicalId(model),
      displayName: model.name,
      provider: model.provider,
      reasoning: model.reasoning === true,
    });
  }
  return { models, enabledModelIds };
}

export async function writePiEnabledModels(
  services: PiModelServices,
  enabledModelIds: string[] | null,
): Promise<PiModelSettingsSnapshot> {
  const current = await readPiModelSettings(services);
  const availableIds = new Set(current.models.map(({ id }) => id));
  const normalized =
    enabledModelIds === null ? null : [...new Set(enabledModelIds)];
  if (normalized !== null) {
    if (normalized.length === 0) {
      throw new Error("At least one Pi model must remain enabled");
    }
    const unavailable = normalized.find((id) => !availableIds.has(id));
    if (unavailable !== undefined) {
      throw new Error(`Pi model "${unavailable}" is not authenticated`);
    }
  }
  await setGlobalEnabledModels(services.settingsManager, normalized);
  return readPiModelSettings(services);
}

async function setGlobalEnabledModels(
  settingsManager: SettingsManager,
  enabledModelIds: string[] | null,
): Promise<void> {
  settingsManager.setEnabledModels(enabledModelIds ?? undefined);
  await settingsManager.flush();
  const errors = settingsManager.drainErrors();
  if (errors.length > 0) {
    throw new Error(errors.map(({ error }) => error.message).join("\n"));
  }
}
