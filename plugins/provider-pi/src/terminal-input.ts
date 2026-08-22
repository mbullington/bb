import {
  PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES,
  PI_EXTENSION_TERMINAL_INPUT_MAX_BYTES,
} from "./extension-state.js";

const encoder = new TextEncoder();

function utf8Bytes(value: string): number {
  return encoder.encode(value).byteLength;
}

/** Split without breaking a Unicode code point or changing input order. */
export function chunkPiTerminalInput(input: string): string[] {
  if (utf8Bytes(input) > PI_EXTENSION_TERMINAL_INPUT_MAX_BYTES) {
    throw new RangeError(
      `Terminal input exceeds ${PI_EXTENSION_TERMINAL_INPUT_MAX_BYTES} UTF-8 bytes`,
    );
  }
  const chunks: string[] = [];
  let chunk = "";
  let chunkBytes = 0;
  for (const character of input) {
    const characterBytes = utf8Bytes(character);
    if (
      chunk.length > 0 &&
      chunkBytes + characterBytes > PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES
    ) {
      chunks.push(chunk);
      chunk = "";
      chunkBytes = 0;
    }
    chunk += character;
    chunkBytes += characterBytes;
  }
  if (chunk.length > 0) chunks.push(chunk);
  return chunks;
}

/** Sequential and fail-stop so a failed chunk can never be overtaken. */
export async function dispatchPiTerminalInput(
  chunks: readonly string[],
  dispatch: (chunk: string) => Promise<boolean>,
): Promise<boolean> {
  for (const chunk of chunks) {
    if (!(await dispatch(chunk))) return false;
  }
  return true;
}
