import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  Theme,
  type KeybindingsManager as AppKeybindingsManager,
} from "@earendil-works/pi-coding-agent";
import {
  KeybindingsManager,
  TUI_KEYBINDINGS,
  type Component,
  type Terminal,
  type TUI,
} from "@earendil-works/pi-tui";

export const PI_EXTENSION_TERMINAL_COLUMNS_MAX = 300;
export const PI_EXTENSION_TERMINAL_ROWS_MAX = 120;
export const PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES = 4 * 1024;
export const PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES = 8 * 1024;
export const PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX_BYTES = 4 * 1024;
export const PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX = 256;

const DEFAULT_COLUMNS = 80;
const DEFAULT_ROWS = 24;

export type PiExtensionTerminalState = {
  id: string;
  columns: number | null;
  rows: number | null;
  output: string;
  acceptsInput: boolean;
};

const terminalIdentifierSchema = z.string().min(1).max(64);
const terminalInputSchema = z
  .string()
  .refine(
    (value) =>
      Buffer.byteLength(value, "utf8") <=
      PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES,
  );

export const piExtensionTerminalActionSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("resize"),
      surfaceId: terminalIdentifierSchema,
      columns: z.number().int().min(1).max(PI_EXTENSION_TERMINAL_COLUMNS_MAX),
      rows: z.number().int().min(1).max(PI_EXTENSION_TERMINAL_ROWS_MAX),
    })
    .strict(),
  z
    .object({
      type: z.literal("input"),
      surfaceId: terminalIdentifierSchema,
      data: terminalInputSchema,
    })
    .strict(),
  z
    .object({ type: z.literal("cancel"), surfaceId: terminalIdentifierSchema })
    .strict(),
]);
export type PiExtensionTerminalAction = z.infer<
  typeof piExtensionTerminalActionSchema
>;

export type PiTerminalComponentFactory<T> = (
  tui: TUI,
  theme: Theme,
  keybindings: AppKeybindingsManager,
  done: (result: T) => void,
) =>
  | (Component & { dispose?(): void })
  | Promise<Component & { dispose?(): void }>;

interface ActiveTerminalSurface {
  id: string;
  component: (Component & { dispose?(): void }) | null;
  columns: number | null;
  rows: number | null;
  terminal: MutableTerminalViewport;
  cancelled: boolean;
  settleUndefined(): void;
}

export interface PiTerminalExtensionUI {
  custom<T>(factory: PiTerminalComponentFactory<T>): Promise<T>;
  apply(action: PiExtensionTerminalAction): boolean;
  dispose(): void;
}

interface MutableTerminalViewport extends Terminal {
  setSize(columns: number, rows: number): void;
}

const FOREGROUND_COLORS = [
  "accent",
  "border",
  "borderAccent",
  "borderMuted",
  "success",
  "error",
  "warning",
  "muted",
  "dim",
  "text",
  "thinkingText",
  "userMessageText",
  "customMessageText",
  "customMessageLabel",
  "toolTitle",
  "toolOutput",
  "mdHeading",
  "mdLink",
  "mdLinkUrl",
  "mdCode",
  "mdCodeBlock",
  "mdCodeBlockBorder",
  "mdQuote",
  "mdQuoteBorder",
  "mdHr",
  "mdListBullet",
  "toolDiffAdded",
  "toolDiffRemoved",
  "toolDiffContext",
  "syntaxComment",
  "syntaxKeyword",
  "syntaxFunction",
  "syntaxVariable",
  "syntaxString",
  "syntaxNumber",
  "syntaxType",
  "syntaxOperator",
  "syntaxPunctuation",
  "thinkingOff",
  "thinkingMinimal",
  "thinkingLow",
  "thinkingMedium",
  "thinkingHigh",
  "thinkingXhigh",
  "thinkingMax",
  "bashMode",
] as const;

const BACKGROUND_COLORS = [
  "selectedBg",
  "userMessageBg",
  "customMessageBg",
  "toolPendingBg",
  "toolSuccessBg",
  "toolErrorBg",
] as const;

function colorRecord<const T extends readonly string[]>(
  keys: T,
  color: string,
): Record<T[number], string> {
  return Object.fromEntries(keys.map((key) => [key, color])) as Record<
    T[number],
    string
  >;
}

function createTerminalTheme(): Theme {
  return new Theme(
    colorRecord(FOREGROUND_COLORS, "#d4d4d4"),
    colorRecord(BACKGROUND_COLORS, "#202020"),
    "truecolor",
    { name: "bb-terminal-fallback" },
  );
}

const TERMINAL_KEYBINDINGS = new KeybindingsManager(TUI_KEYBINDINGS);

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

function truncateUtf8(value: string, maxBytes: number): string {
  if (utf8Bytes(value) <= maxBytes) return value;
  let result = "";
  let bytes = 0;
  for (const character of value) {
    const characterBytes = utf8Bytes(character);
    if (bytes + characterBytes > maxBytes) break;
    result += character;
    bytes += characterBytes;
  }
  return result;
}

export function boundPiTerminalOutput(lines: readonly string[]): string {
  const boundedLines = lines
    .slice(-PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX)
    .map((line) =>
      truncateUtf8(line, PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX_BYTES),
    );
  let totalBytes = boundedLines.reduce(
    (total, line, index) => total + utf8Bytes(line) + (index === 0 ? 0 : 1),
    0,
  );
  while (
    boundedLines.length > 1 &&
    totalBytes > PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES
  ) {
    const removed = boundedLines.shift();
    totalBytes -= utf8Bytes(removed ?? "") + 1;
  }
  if (boundedLines.length === 1) {
    boundedLines[0] = truncateUtf8(
      boundedLines[0] ?? "",
      PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES,
    );
  }
  return boundedLines.join("\n");
}

function createTerminalViewport(): MutableTerminalViewport {
  let columns = DEFAULT_COLUMNS;
  let rows = DEFAULT_ROWS;
  return {
    get columns() {
      return columns;
    },
    get rows() {
      return rows;
    },
    kittyProtocolActive: false,
    setSize(nextColumns, nextRows) {
      columns = nextColumns;
      rows = nextRows;
    },
    start() {},
    stop() {},
    async drainInput() {},
    write() {},
    moveBy() {},
    hideCursor() {},
    showCursor() {},
    clearLine() {},
    clearFromCursor() {},
    clearScreen() {},
    setTitle() {},
    setProgress() {},
  };
}

function createFactoryTui(
  terminal: MutableTerminalViewport,
  requestRender: () => void,
): TUI {
  // Pi's custom factory type expects its full interactive TUI. This constrained
  // viewport/render adapter is the closest runtime implementation that avoids a
  // host terminal; unsupported TUI calls throw and cancel the fallback surface.
  const constrainedTui: Pick<TUI, "terminal" | "requestRender"> = {
    terminal,
    requestRender,
  };
  return constrainedTui as TUI;
}

export function createPiTerminalExtensionUI(
  onChange: (state: PiExtensionTerminalState | null) => void,
): PiTerminalExtensionUI {
  let active: ActiveTerminalSurface | null = null;

  const publish = (surface: ActiveTerminalSurface, output: string): void => {
    if (active !== surface || surface.cancelled) return;
    onChange({
      id: surface.id,
      columns: surface.columns,
      rows: surface.rows,
      output,
      acceptsInput: surface.component?.handleInput !== undefined,
    });
  };

  const close = (surface: ActiveTerminalSurface): void => {
    if (active !== surface) return;
    active = null;
    onChange(null);
  };

  const disposeComponent = (surface: ActiveTerminalSurface): void => {
    try {
      surface.component?.dispose?.();
    } catch {
      // Cleanup from an extension component cannot take down the Pi session.
    }
  };

  const cancel = (surface: ActiveTerminalSurface): void => {
    if (surface.cancelled) return;
    surface.cancelled = true;
    disposeComponent(surface);
    close(surface);
    surface.settleUndefined();
  };

  const render = (surface: ActiveTerminalSurface): boolean => {
    if (
      active !== surface ||
      surface.cancelled ||
      surface.component === null ||
      surface.columns === null
    ) {
      return false;
    }
    try {
      const lines = surface.component.render(surface.columns);
      if (
        !Array.isArray(lines) ||
        lines.some((line) => typeof line !== "string")
      ) {
        throw new Error("Pi terminal fallback returned invalid output");
      }
      publish(surface, boundPiTerminalOutput(lines));
      return true;
    } catch {
      cancel(surface);
      return false;
    }
  };

  return {
    custom<T>(factory: PiTerminalComponentFactory<T>): Promise<T> {
      if (active !== null) cancel(active);

      return new Promise<T>((resolve) => {
        const terminal = createTerminalViewport();
        const surface: ActiveTerminalSurface = {
          id: randomUUID(),
          component: null,
          columns: null,
          rows: null,
          terminal,
          cancelled: false,
          settleUndefined: () => resolve(undefined as T),
        };
        active = surface;
        publish(surface, "");

        const done = (value: T): void => {
          if (active !== surface || surface.cancelled) return;
          surface.cancelled = true;
          disposeComponent(surface);
          close(surface);
          resolve(value);
        };
        const tui = createFactoryTui(terminal, () => {
          render(surface);
        });
        // Pi's app keybinding manager extends this base TUI manager, making the
        // base bindings the closest runtime implementation without app config;
        // app-only bindings fall back to no match, and factory errors cancel.
        const keybindings = TERMINAL_KEYBINDINGS as AppKeybindingsManager;

        Promise.resolve()
          .then(() => factory(tui, createTerminalTheme(), keybindings, done))
          .then((component) => {
            if (active !== surface || surface.cancelled) {
              try {
                component.dispose?.();
              } catch {
                // A stale async factory has no owner.
              }
              return;
            }
            surface.component = component;
            publish(surface, "");
            if (surface.columns !== null) render(surface);
          })
          .catch(() => cancel(surface));
      });
    },
    apply(action): boolean {
      const surface = active;
      if (
        surface === null ||
        surface.cancelled ||
        surface.id !== action.surfaceId
      ) {
        return false;
      }
      if (action.type === "cancel") {
        cancel(surface);
        return true;
      }
      if (action.type === "resize") {
        if (
          action.columns < 1 ||
          action.columns > PI_EXTENSION_TERMINAL_COLUMNS_MAX ||
          action.rows < 1 ||
          action.rows > PI_EXTENSION_TERMINAL_ROWS_MAX
        ) {
          return false;
        }
        surface.columns = action.columns;
        surface.rows = action.rows;
        surface.terminal.setSize(action.columns, action.rows);
        try {
          surface.component?.invalidate();
        } catch {
          cancel(surface);
          return false;
        }
        if (surface.component === null) {
          publish(surface, "");
          return true;
        }
        return render(surface);
      }
      if (
        utf8Bytes(action.data) > PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES ||
        surface.component?.handleInput === undefined
      ) {
        return false;
      }
      try {
        surface.component.handleInput(action.data);
      } catch {
        cancel(surface);
        return false;
      }
      if (active !== surface) return true;
      return render(surface);
    },
    dispose() {
      if (active !== null) cancel(active);
    },
  };
}
