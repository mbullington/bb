import { describe, expect, it, vi } from "vitest";
import {
  createBashToolDefinition,
  type BashOperations,
  type ExtensionContext,
} from "@earendil-works/pi-coding-agent";

describe("Pi session shell environment overrides", () => {
  it("applies session overrides before an extension bash spawn hook", async () => {
    let executedEnv: NodeJS.ProcessEnv | undefined;
    const operations: BashOperations = {
      exec: vi.fn(async (_command, _cwd, options) => {
        executedEnv = options.env;
        return { exitCode: 0 };
      }),
    };
    const spawnHook = vi.fn((context) => ({
      ...context,
      env: { ...context.env, EXTENSION_HOOK: "applied" },
    }));
    const bash = createBashToolDefinition("/tmp", {
      operations,
      spawnHook,
    });
    const context = {
      model: undefined,
      sessionManager: {
        getSessionFile: () => undefined,
        getSessionId: () => "pi-session",
      },
      shellEnvOverrides: {
        BB_THREAD_ID: "thread-1",
        PI_MODEL: "bb-model-override",
      },
      thinkingLevel: "high",
    } as unknown as ExtensionContext;

    await bash.execute(
      "call-1",
      { command: "printf ok" },
      undefined,
      undefined,
      context,
    );

    expect(spawnHook).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({
          BB_THREAD_ID: "thread-1",
          PI_MODEL: "bb-model-override",
          PI_REASONING_LEVEL: "high",
          PI_SESSION_ID: "pi-session",
        }),
      }),
    );
    expect(executedEnv).toEqual(
      expect.objectContaining({
        BB_THREAD_ID: "thread-1",
        EXTENSION_HOOK: "applied",
        PI_MODEL: "bb-model-override",
      }),
    );
  });
});
