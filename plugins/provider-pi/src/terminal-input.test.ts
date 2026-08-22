import { describe, expect, it, vi } from "vitest";
import {
  PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES,
  PI_EXTENSION_TERMINAL_INPUT_MAX_BYTES,
} from "./extension-state.js";
import {
  chunkPiTerminalInput,
  dispatchPiTerminalInput,
} from "./terminal-input.js";

const encoder = new TextEncoder();

describe("Pi terminal input", () => {
  it("chunks large Unicode input in order without splitting code points", () => {
    const input = "🙂漢字é".repeat(2_000);
    const chunks = chunkPiTerminalInput(input);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join("")).toBe(input);
    expect(
      chunks.every(
        (chunk) =>
          encoder.encode(chunk).byteLength <=
          PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES,
      ),
    ).toBe(true);
  });

  it("stops after the first failed chunk", async () => {
    const dispatch = vi
      .fn<(chunk: string) => Promise<boolean>>()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    await expect(
      dispatchPiTerminalInput(["first", "failed", "unsent"], dispatch),
    ).resolves.toBe(false);
    expect(dispatch.mock.calls.map(([chunk]) => chunk)).toEqual([
      "first",
      "failed",
    ]);
  });

  it("rejects one input larger than the total paste limit", () => {
    expect(() =>
      chunkPiTerminalInput(
        "x".repeat(PI_EXTENSION_TERMINAL_INPUT_MAX_BYTES + 1),
      ),
    ).toThrow(/exceeds/u);
  });
});
