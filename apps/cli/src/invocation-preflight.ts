import type { Command } from "commander";
import type { ContextSnapshot } from "./context-env.js";
import { cliFetch } from "./client.js";
import { getPluginCliDispatcher } from "./plugin-cli-proxy.js";

export class CliInvocationPreflightError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliInvocationPreflightError";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function responseError(body: unknown, status: number): string {
  if (body !== null && typeof body === "object" && !Array.isArray(body)) {
    const error = Reflect.get(body, "error");
    if (typeof error === "string" && error.length > 0) return error;
  }
  return `server returned HTTP ${status}`;
}

export async function assertCliInvocationAllowed(args: {
  baseUrl: string;
  argv: readonly string[];
  cwd: string;
  context: Pick<ContextSnapshot, "projectId" | "threadId">;
}): Promise<void> {
  let response: Response;
  try {
    response = await cliFetch(
      `${args.baseUrl}/api/v1/plugins/invocations/preflight`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          argv: args.argv,
          cwd: args.cwd,
          threadId: args.context.threadId ?? null,
          projectId: args.context.projectId ?? null,
        }),
        dispatcher: await getPluginCliDispatcher(),
      },
    );
  } catch (error) {
    throw new CliInvocationPreflightError(
      `BB invocation preflight failed: ${errorMessage(error)}`,
    );
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new CliInvocationPreflightError(
      `BB invocation preflight failed: ${responseError(body, response.status)}`,
    );
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new CliInvocationPreflightError(
      "BB invocation preflight returned a malformed response",
    );
  }
  const allowed = Reflect.get(body, "allowed");
  if (allowed === true) return;
  const reason = Reflect.get(body, "reason");
  if (allowed === false && typeof reason === "string" && reason.length > 0) {
    throw new CliInvocationPreflightError(reason);
  }
  throw new CliInvocationPreflightError(
    "BB invocation preflight returned a malformed response",
  );
}

export function registerCliInvocationPreflight(
  program: Command,
  args: {
    getUrl(): string;
    getContext(): ContextSnapshot;
    getArgv?(): readonly string[];
    getCwd?(): string;
  },
): void {
  program.hook("preAction", async () => {
    await assertCliInvocationAllowed({
      baseUrl: args.getUrl(),
      argv: args.getArgv?.() ?? process.argv.slice(2),
      cwd: args.getCwd?.() ?? process.cwd(),
      context: args.getContext(),
    });
  });
}
