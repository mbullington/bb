import { resolve } from "node:path";
import type {
  ModelRuntime,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { loadConfiguredPiServices } from "./configured-services.js";

export interface PiModelServices {
  modelRuntime: ModelRuntime;
  settingsManager: SettingsManager;
}

const modelServicesPromises = new Map<string, Promise<PiModelServices>>();

export function getPiModelServices(
  cwd = process.cwd(),
): Promise<PiModelServices> {
  const resolvedCwd = resolve(cwd);
  const existing = modelServicesPromises.get(resolvedCwd);
  if (existing) {
    return existing;
  }

  // Use the full service path here too. This adds models from configured Pi
  // extensions to BB's model picker. Cache each requested workspace separately
  // because project settings and extensions are bound to that workspace.
  const modelServicesPromise = loadConfiguredPiServices({ cwd: resolvedCwd })
    .then(({ configErrors, services }) => {
      // One broken extension must not empty the picker. Pi still registered
      // every provider it did load, so report the problem and list those
      // models. Thread start keeps failing on the same configuration, so the
      // user still learns about it before a run uses a partial setup.
      if (configErrors.length > 0) {
        for (const configError of configErrors) {
          process.stderr.write(`pi bridge: ${configError}\n`);
        }
        // This runtime is missing whatever failed to load, so it must not
        // outlive the broken configuration. Drop the memo and reload on the
        // next call, which picks the repaired extension up without a restart
        // of the long-lived bridge.
        modelServicesPromises.delete(resolvedCwd);
      }
      return {
        modelRuntime: services.modelRuntime,
        settingsManager: services.settingsManager,
      };
    })
    // Drop the memo if creation fails. A transient failure must not poison all
    // later model-list calls until the bridge restarts.
    .catch((error: unknown) => {
      modelServicesPromises.delete(resolvedCwd);
      throw error;
    });
  modelServicesPromises.set(resolvedCwd, modelServicesPromise);
  return modelServicesPromise;
}

export async function getPiModelRuntime(
  cwd = process.cwd(),
): Promise<ModelRuntime> {
  return (await getPiModelServices(cwd)).modelRuntime;
}

/** @internal Test seam. */
export function resetPiModelRuntimesForTests(): void {
  modelServicesPromises.clear();
}
