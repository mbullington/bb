import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { listPiExtensionCommands } from "../command-list.js";

const testRoots: string[] = [];

async function writeExtension(args: {
  commandName: string;
  description: string;
  filePath: string;
}): Promise<void> {
  await mkdir(dirname(args.filePath), { recursive: true });
  await writeFile(
    args.filePath,
    `export default function extension(pi) {
  pi.registerCommand(${JSON.stringify(args.commandName)}, {
    description: ${JSON.stringify(args.description)},
    handler: async () => {},
  });
}
`,
  );
}

afterEach(async () => {
  await Promise.all(
    testRoots.splice(0).map((root) => rm(root, { recursive: true })),
  );
});

describe("Pi bridge command listing", () => {
  it("returns healthy extension metadata and diagnostics without crossing project cwd boundaries", async () => {
    const root = await mkdtemp(join(tmpdir(), "bb-pi-command-list-"));
    testRoots.push(root);
    const agentDir = join(root, "agent");
    const projectA = join(root, "project-a");
    const projectB = join(root, "project-b");
    await mkdir(agentDir, { recursive: true });
    await mkdir(projectB, { recursive: true });
    await writeFile(
      join(agentDir, "settings.json"),
      JSON.stringify({ defaultProjectTrust: "always" }),
    );
    await writeExtension({
      commandName: "global-smoke",
      description: "Global smoke command",
      filePath: join(agentDir, "extensions", "global.ts"),
    });
    await writeExtension({
      commandName: "project-smoke",
      description: "Project smoke command",
      filePath: join(projectA, ".pi", "extensions", "smoke.ts"),
    });
    await writeFile(
      join(projectA, ".pi", "extensions", "broken.ts"),
      "export default function extension( { this is invalid",
    );

    const fromProjectA = await listPiExtensionCommands({
      agentDir,
      cwd: projectA,
    });
    const fromProjectB = await listPiExtensionCommands({
      agentDir,
      cwd: projectB,
    });

    expect(fromProjectA.commands).toEqual(
      expect.arrayContaining([
        {
          name: "project-smoke",
          source: "command",
          origin: "project",
          description: "Project smoke command",
          argumentHint: null,
        },
        {
          name: "global-smoke",
          source: "command",
          origin: "user",
          description: "Global smoke command",
          argumentHint: null,
        },
      ]),
    );
    expect(fromProjectA.diagnostics).toHaveLength(1);
    expect(fromProjectA.diagnostics[0]).toContain("broken.ts");
    expect(fromProjectB.commands.map((command) => command.name)).toEqual([
      "global-smoke",
    ]);
    expect(fromProjectB.diagnostics).toEqual([]);
  });
});
