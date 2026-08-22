import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import lockfile from "proper-lockfile";
type SettingsScope = "global" | "project";

interface SettingsStorage {
  withLock(
    scope: SettingsScope,
    update: (current: string | undefined) => string | undefined,
  ): void;
}

export class AtomicPiSettingsStorage implements SettingsStorage {
  readonly #globalPath: string;
  readonly #projectPath: string;

  constructor(cwd: string, agentDir: string) {
    this.#globalPath = join(resolve(agentDir), "settings.json");
    this.#projectPath = join(resolve(cwd), ".pi", "settings.json");
  }

  withLock(
    scope: SettingsScope,
    update: (current: string | undefined) => string | undefined,
  ): void {
    const path = scope === "global" ? this.#globalPath : this.#projectPath;
    const directory = dirname(path);
    mkdirSync(directory, { recursive: true });
    const release = lockfile.lockSync(path, { realpath: false });
    let temporaryPath: string | null = null;
    try {
      const exists = existsSync(path);
      const current = exists ? readFileSync(path, "utf8") : undefined;
      const next = update(current);
      if (next === undefined) return;

      temporaryPath = join(
        directory,
        `.${scope}-settings-${process.pid}-${randomUUID()}.tmp`,
      );
      writeFileSync(temporaryPath, next, { encoding: "utf8", mode: 0o600 });
      if (exists) chmodSync(temporaryPath, statSync(path).mode);
      renameSync(temporaryPath, path);
      temporaryPath = null;
    } finally {
      if (temporaryPath !== null) rmSync(temporaryPath, { force: true });
      release();
    }
  }
}
