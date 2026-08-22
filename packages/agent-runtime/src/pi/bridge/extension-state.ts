import type { ExtensionWidgetOptions } from "@earendil-works/pi-coding-agent";
import {
  createPiTerminalExtensionUI,
  type PiExtensionTerminalAction,
  type PiExtensionTerminalState,
  type PiTerminalComponentFactory,
} from "./terminal-extension-ui.js";

export const PI_EXTENSION_UI_STATE_KIND = "provider-pi/extension-ui";

export const PI_EXTENSION_STATUS_MAX = 16;
export const PI_EXTENSION_WIDGET_MAX = 16;
export const PI_EXTENSION_NOTIFICATION_MAX = 8;
export const PI_EXTENSION_WIDGET_LINE_MAX = 32;
export const PI_EXTENSION_KEY_MAX_BYTES = 128;
export const PI_EXTENSION_STATUS_TEXT_MAX_BYTES = 512;
export const PI_EXTENSION_NOTIFICATION_TEXT_MAX_BYTES = 1_024;
export const PI_EXTENSION_UI_TEXT_MAX_BYTES = 1_024;
export const PI_EXTENSION_WIDGET_LINE_MAX_BYTES = 1_024;
export const PI_EXTENSION_WIDGET_TEXT_MAX_BYTES = 12_288;
export const PI_EXTENSION_EDITOR_TEXT_MAX_BYTES = 16_384;

let editorRevisionCounter = 0;

export type PiExtensionStatusState = {
  key: string;
  text: string;
};

export type PiExtensionWidgetState = {
  key: string;
  lines: string[];
  placement: "aboveEditor" | "belowEditor";
};

export type PiExtensionNotificationState = {
  id: number;
  message: string;
  level: "info" | "warning" | "error";
};

export type PiExtensionEditorState = {
  revision: number;
  text: string;
};

export type PiExtensionUIState = {
  statuses: PiExtensionStatusState[];
  widgets: PiExtensionWidgetState[];
  notifications: PiExtensionNotificationState[];
  workingMessage: string | null;
  title: string | null;
  editor: PiExtensionEditorState | null;
  terminal: PiExtensionTerminalState | null;
};

export interface PiExtensionStateController {
  clear(): void;
  applyTerminalAction(action: PiExtensionTerminalAction): boolean;
  ui: {
    custom<T>(factory: PiTerminalComponentFactory<T>): Promise<T>;
    notify(message: string, level?: "info" | "warning" | "error"): void;
    setEditorText(text: string): void;
    setStatus(key: string, text: string | undefined): void;
    setTitle(title: string): void;
    setWidget(
      key: string,
      content: unknown,
      options?: ExtensionWidgetOptions,
    ): void;
    setWorkingMessage(message?: string): void;
  };
}

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

function acceptsText(value: string, maxBytes: number): boolean {
  return utf8Bytes(value) <= maxBytes;
}

function upsertBoundedByKey<T extends { key: string }>(
  entries: readonly T[],
  entry: T,
  limit: number,
): T[] {
  const withoutKey = entries.filter((candidate) => candidate.key !== entry.key);
  return [...withoutKey, entry].slice(-limit);
}

function removeByKey<T extends { key: string }>(
  entries: readonly T[],
  key: string,
): T[] {
  return entries.filter((entry) => entry.key !== key);
}

function widgetTextBytes(widgets: readonly PiExtensionWidgetState[]): number {
  return widgets.reduce(
    (total, widget) =>
      total +
      utf8Bytes(widget.key) +
      widget.lines.reduce((lineTotal, line) => lineTotal + utf8Bytes(line), 0),
    0,
  );
}

function copyState(state: PiExtensionUIState): PiExtensionUIState {
  return {
    statuses: state.statuses.map((status) => ({ ...status })),
    widgets: state.widgets.map((widget) => ({
      ...widget,
      lines: [...widget.lines],
    })),
    notifications: state.notifications.map((notification) => ({
      ...notification,
    })),
    workingMessage: state.workingMessage,
    title: state.title,
    editor: state.editor === null ? null : { ...state.editor },
    terminal: state.terminal === null ? null : { ...state.terminal },
  };
}

/**
 * Project Pi's serializable extension UI methods into one bounded current-state
 * snapshot. Unsupported TUI component factories stay on Pi's base no-op UI and
 * never enter provider state.
 */
export function createPiExtensionStateController(
  onChange: (state: PiExtensionUIState | null) => void,
): PiExtensionStateController {
  let notificationId = 0;
  let state: PiExtensionUIState = {
    statuses: [],
    widgets: [],
    notifications: [],
    workingMessage: null,
    title: null,
    editor: null,
    terminal: null,
  };
  let clearing = false;

  const publish = (): void => onChange(copyState(state));
  const terminal = createPiTerminalExtensionUI((nextTerminal) => {
    state.terminal = nextTerminal;
    if (!clearing) publish();
  });

  return {
    clear() {
      clearing = true;
      terminal.dispose();
      clearing = false;
      state = {
        statuses: [],
        widgets: [],
        notifications: [],
        workingMessage: null,
        title: null,
        editor: null,
        terminal: null,
      };
      onChange(null);
    },
    applyTerminalAction(action) {
      return terminal.apply(action);
    },
    ui: {
      custom(factory) {
        return terminal.custom(factory);
      },
      notify(message, level = "info") {
        if (!acceptsText(message, PI_EXTENSION_NOTIFICATION_TEXT_MAX_BYTES)) {
          return;
        }
        notificationId += 1;
        state.notifications = [
          ...state.notifications,
          { id: notificationId, message, level },
        ].slice(-PI_EXTENSION_NOTIFICATION_MAX);
        publish();
      },
      setEditorText(text) {
        if (!acceptsText(text, PI_EXTENSION_EDITOR_TEXT_MAX_BYTES)) return;
        editorRevisionCounter += 1;
        state.editor = { revision: editorRevisionCounter, text };
        publish();
      },
      setStatus(key, text) {
        if (!acceptsText(key, PI_EXTENSION_KEY_MAX_BYTES)) return;
        if (
          text !== undefined &&
          !acceptsText(text, PI_EXTENSION_STATUS_TEXT_MAX_BYTES)
        ) {
          return;
        }
        state.statuses =
          text === undefined
            ? removeByKey(state.statuses, key)
            : upsertBoundedByKey(
                state.statuses,
                { key, text },
                PI_EXTENSION_STATUS_MAX,
              );
        publish();
      },
      setTitle(title) {
        if (!acceptsText(title, PI_EXTENSION_UI_TEXT_MAX_BYTES)) return;
        state.title = title;
        publish();
      },
      setWidget(
        key: string,
        content: unknown,
        options?: ExtensionWidgetOptions,
      ) {
        if (!acceptsText(key, PI_EXTENSION_KEY_MAX_BYTES)) return;
        if (content === undefined) {
          state.widgets = removeByKey(state.widgets, key);
          publish();
          return;
        }
        if (!Array.isArray(content)) return;
        const lines = content.slice(0, PI_EXTENSION_WIDGET_LINE_MAX);
        if (
          lines.some(
            (line) =>
              typeof line !== "string" ||
              !acceptsText(line, PI_EXTENSION_WIDGET_LINE_MAX_BYTES),
          )
        ) {
          return;
        }
        const widgets = upsertBoundedByKey(
          state.widgets,
          {
            key,
            lines,
            placement: options?.placement ?? "aboveEditor",
          },
          PI_EXTENSION_WIDGET_MAX,
        );
        if (widgetTextBytes(widgets) > PI_EXTENSION_WIDGET_TEXT_MAX_BYTES) {
          return;
        }
        state.widgets = widgets;
        publish();
      },
      setWorkingMessage(message) {
        if (
          message !== undefined &&
          !acceptsText(message, PI_EXTENSION_UI_TEXT_MAX_BYTES)
        ) {
          return;
        }
        state.workingMessage = message ?? null;
        publish();
      },
    },
  };
}
