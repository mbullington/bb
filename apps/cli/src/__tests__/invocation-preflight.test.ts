import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertCliInvocationAllowed,
  CliInvocationPreflightError,
  registerCliInvocationPreflight,
} from "../invocation-preflight.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("CLI invocation preflight", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the exact CLI invocation and accepts an allowed response", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(jsonResponse({ allowed: true }));

    await assertCliInvocationAllowed({
      baseUrl: "http://bb.test",
      argv: ["plugin", "disable", "policy"],
      cwd: "/workspace",
      context: { threadId: "thread-1", projectId: "project-1" },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://bb.test/api/v1/plugins/invocations/preflight");
    expect(JSON.parse(String(init?.body))).toEqual({
      argv: ["plugin", "disable", "policy"],
      cwd: "/workspace",
      threadId: "thread-1",
      projectId: "project-1",
    });
  });

  it("fails closed for blocks, malformed responses, and an unreachable server", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ allowed: false, reason: "Denied by policy" }),
    );
    await expect(
      assertCliInvocationAllowed({
        baseUrl: "http://bb.test",
        argv: ["thread", "delete", "thread-1"],
        cwd: "/workspace",
        context: {},
      }),
    ).rejects.toThrow("Denied by policy");

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));
    await expect(
      assertCliInvocationAllowed({
        baseUrl: "http://bb.test",
        argv: ["guide"],
        cwd: "/workspace",
        context: {},
      }),
    ).rejects.toThrow("malformed response");

    fetchMock.mockRejectedValueOnce(new Error("connection refused"));
    await expect(
      assertCliInvocationAllowed({
        baseUrl: "http://bb.test",
        argv: ["guide"],
        cwd: "/workspace",
        context: {},
      }),
    ).rejects.toThrow("connection refused");
  });

  it("runs once before a nested command action and prevents blocked actions", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        jsonResponse({ allowed: false, reason: "Thread commands disabled" }),
      );
    const action = vi.fn();
    const program = new Command();
    program.command("thread").command("list").action(action);
    registerCliInvocationPreflight(program, {
      getUrl: () => "http://bb.test",
      getContext: () => ({ serverUrl: "http://bb.test" }),
      getArgv: () => ["thread", "list"],
      getCwd: () => "/workspace",
    });

    await expect(
      program.parseAsync(["node", "bb", "thread", "list"]),
    ).rejects.toBeInstanceOf(CliInvocationPreflightError);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(action).not.toHaveBeenCalled();
  });

  it("does not preflight help because help executes no command action", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const program = new Command();
    program.exitOverride();
    program.command("thread").action(() => undefined);
    registerCliInvocationPreflight(program, {
      getUrl: () => "http://bb.test",
      getContext: () => ({ serverUrl: "http://bb.test" }),
      getArgv: () => ["thread", "--help"],
    });

    await expect(
      program.parseAsync(["node", "bb", "thread", "--help"]),
    ).rejects.toMatchObject({ code: "commander.helpDisplayed" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
