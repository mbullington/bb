import { describe, expect, it } from "vitest";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import plugin from "./server.js";
import type { PiModelSettingsSnapshot } from "./src/model-settings-contract.js";

const workstation: PiModelSettingsSnapshot = {
  models: [
    {
      id: "anthropic/claude-sonnet-5",
      displayName: "Claude Sonnet 5",
      provider: "anthropic",
      reasoning: true,
    },
  ],
  enabledModelIds: null,
};
const empty: PiModelSettingsSnapshot = { models: [], enabledModelIds: null };

describe("Pi provider settings backend", () => {
  it("routes reads to the requested host without leaking another host's models", async () => {
    const { bb, harness } = createFakePluginHost({
      pluginId: "provider-pi",
      experimental_callProviderBridgeRpc: ({ hostId }) =>
        hostId === "host-workstation" ? workstation : empty,
    });
    await plugin(bb);

    await expect(
      harness.behavior.callRpc("readModelSettings", {
        hostId: "host-empty",
      }),
    ).resolves.toEqual(empty);
    await expect(
      harness.behavior.callRpc("readModelSettings", {
        hostId: "host-workstation",
      }),
    ).resolves.toEqual(workstation);
    expect(
      harness.inspection.experimental_providerBridgeRpcCalls.map(
        ({ providerId, hostId }) => ({ providerId, hostId }),
      ),
    ).toEqual([
      { providerId: "pi", hostId: "host-empty" },
      { providerId: "pi", hostId: "host-workstation" },
    ]);
  });

  it("offers natural CLI host targeting without a cwd selector", async () => {
    const { bb, harness } = createFakePluginHost({
      pluginId: "provider-pi",
      sdk: {
        hosts: {
          list: async () => [
            { id: "host-primary", name: "Workstation" },
            { id: "host-laptop", name: "Laptop" },
          ],
        },
        system: {
          config: async () => ({ primaryHostId: "host-primary" }),
        },
      },
      experimental_callProviderBridgeRpc: () => workstation,
    });
    await plugin(bb);

    const result = await harness.behavior.runCli([
      "models",
      "set",
      "anthropic/claude-sonnet-5",
      "--machine",
      "Laptop",
      "--json",
    ]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(workstation);
    expect(
      harness.inspection.experimental_providerBridgeRpcCalls.at(-1),
    ).toMatchObject({
      providerId: "pi",
      hostId: "host-laptop",
      method: "model-settings/write",
      input: { enabledModelIds: ["anthropic/claude-sonnet-5"] },
    });
  });

  it("writes through the bridge and invalidates provider model caches", async () => {
    const written = {
      ...workstation,
      enabledModelIds: ["anthropic/claude-sonnet-5"],
    };
    const { bb, harness } = createFakePluginHost({
      pluginId: "provider-pi",
      experimental_callProviderBridgeRpc: ({ method }) =>
        method === "model-settings/write" ? written : workstation,
    });
    await plugin(bb);

    await expect(
      harness.behavior.callRpc("writeModelSettings", {
        hostId: "host-workstation",
        enabledModelIds: ["anthropic/claude-sonnet-5"],
      }),
    ).resolves.toEqual(written);
    expect(harness.inspection.experimental_providerModelChanges).toEqual([
      { providerId: "pi", hostId: "host-workstation" },
    ]);
  });
});
