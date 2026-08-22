import { describe, expect, it, vi } from "vitest";
import {
  PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX,
  PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX_BYTES,
  PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES,
  boundPiTerminalOutput,
  createPiTerminalExtensionUI,
  type PiExtensionTerminalState,
} from "../terminal-extension-ui.js";

async function flushFactory(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("Pi terminal extension UI", () => {
  it("bounds replay output by lines, per-line bytes, and total bytes", () => {
    const output = boundPiTerminalOutput(
      Array.from(
        { length: PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX + 20 },
        (_, index) => `${index}:${"🙂".repeat(2_000)}`,
      ),
    );
    const lines = output.split("\n");

    expect(lines.length).toBeLessThanOrEqual(
      PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX,
    );
    expect(
      lines.every(
        (line) =>
          Buffer.byteLength(line, "utf8") <=
          PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX_BYTES,
      ),
    ).toBe(true);
    expect(Buffer.byteLength(output, "utf8")).toBeLessThanOrEqual(
      PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES,
    );
  });

  it("renders ANSI state after resize, applies input, and cancels atomically", async () => {
    const states: Array<PiExtensionTerminalState | null> = [];
    const input: string[] = [];
    const terminal = createPiTerminalExtensionUI((state) => states.push(state));
    const result = terminal.custom<string>(
      (_tui, _theme, _keybindings, done) => ({
        render: (columns) => ["\u001b[32mready\u001b[0m", `${columns} columns`],
        invalidate: vi.fn(),
        handleInput(data) {
          input.push(data);
          if (data === "done") done("complete");
        },
      }),
    );
    await flushFactory();
    const surfaceId = states.find((state) => state !== null)?.id;
    if (surfaceId === undefined) throw new Error("Expected terminal surface");

    expect(
      terminal.apply({
        type: "resize",
        surfaceId,
        columns: 90,
        rows: 30,
      }),
    ).toBe(true);
    expect(states.at(-1)).toMatchObject({
      id: surfaceId,
      columns: 90,
      rows: 30,
      output: "\u001b[32mready\u001b[0m\n90 columns",
      acceptsInput: true,
    });
    expect(terminal.apply({ type: "input", surfaceId, data: "first" })).toBe(
      true,
    );
    expect(input).toEqual(["first"]);

    expect(terminal.apply({ type: "input", surfaceId, data: "done" })).toBe(
      true,
    );
    await expect(result).resolves.toBe("complete");
    expect(states.at(-1)).toBeNull();
    expect(terminal.apply({ type: "input", surfaceId, data: "late" })).toBe(
      false,
    );
  });

  it("settles an active custom surface as undefined on session disposal", async () => {
    const onChange = vi.fn<(state: PiExtensionTerminalState | null) => void>();
    const terminal = createPiTerminalExtensionUI(onChange);
    const dispose = vi.fn();
    const result = terminal.custom<string>(() => ({
      render: () => ["waiting"],
      invalidate() {},
      dispose,
    }));
    await flushFactory();

    terminal.dispose();

    await expect(result).resolves.toBeUndefined();
    expect(dispose).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
