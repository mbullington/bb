import type { Extension, SourceInfo } from "@earendil-works/pi-coding-agent";
import type { ExperimentalProviderCommand } from "@bb/provider-bridge-protocol";
import { loadConfiguredPiServices } from "./configured-services.js";

function commandOrigin(sourceInfo: SourceInfo): "project" | "user" {
  return sourceInfo.scope === "project" ? "project" : "user";
}

function extensionCommands(
  extensions: readonly Extension[],
): ExperimentalProviderCommand[] {
  const commands = extensions.flatMap((extension) => [
    ...extension.commands.values(),
  ]);
  const counts = new Map<string, number>();
  for (const command of commands) {
    counts.set(command.name, (counts.get(command.name) ?? 0) + 1);
  }

  const seen = new Map<string, number>();
  const invocationNames = new Set<string>();
  return commands.map((command) => {
    const occurrence = (seen.get(command.name) ?? 0) + 1;
    seen.set(command.name, occurrence);
    let invocationName =
      (counts.get(command.name) ?? 0) > 1
        ? `${command.name}:${occurrence}`
        : command.name;
    if (invocationNames.has(invocationName)) {
      let suffix = occurrence;
      do {
        suffix += 1;
        invocationName = `${command.name}:${suffix}`;
      } while (invocationNames.has(invocationName));
    }
    invocationNames.add(invocationName);
    return {
      name: invocationName,
      source: "command",
      origin: commandOrigin(command.sourceInfo),
      description: command.description ?? null,
      argumentHint: null,
    };
  });
}

export async function listPiExtensionCommands(args: {
  agentDir?: string;
  cwd: string;
}): Promise<{
  commands: ExperimentalProviderCommand[];
  diagnostics: string[];
}> {
  const { configErrors, services } = await loadConfiguredPiServices({
    ...(args.agentDir !== undefined ? { agentDir: args.agentDir } : {}),
    cwd: args.cwd,
  });
  return {
    commands: extensionCommands(
      services.resourceLoader.getExtensions().extensions,
    ),
    diagnostics: configErrors,
  };
}
