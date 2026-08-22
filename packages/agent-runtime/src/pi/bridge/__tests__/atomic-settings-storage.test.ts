import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SettingsManager } from "@earendil-works/pi-coding-agent";
import { AtomicPiSettingsStorage } from "../atomic-settings-storage.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((path) => rm(path, { recursive: true, force: true })),
  );
});

describe("AtomicPiSettingsStorage", () => {
  it("atomically replaces enabledModels while preserving unrelated global settings", async () => {
    const root = await mkdtemp(join(tmpdir(), "bb-pi-settings-"));
    temporaryDirectories.push(root);
    const agentDir = join(root, "agent");
    const cwd = join(root, "workspace");
    const settingsPath = join(agentDir, "settings.json");
    await mkdir(agentDir, { recursive: true });
    await writeFile(
      settingsPath,
      JSON.stringify({ theme: "garden", enabledModels: ["anthropic/*"] }),
      { mode: 0o640 },
    );
    const settings = SettingsManager.fromStorage(
      new AtomicPiSettingsStorage(cwd, agentDir),
    );

    settings.setEnabledModels(["openai/gpt-5.1"]);
    await settings.flush();

    expect(JSON.parse(await readFile(settingsPath, "utf8"))).toEqual({
      theme: "garden",
      enabledModels: ["openai/gpt-5.1"],
    });
    expect((await stat(settingsPath)).mode & 0o777).toBe(0o640);
    expect(
      (await readdir(agentDir)).filter((name) => name.endsWith(".tmp")),
    ).toEqual([]);
  });
});
