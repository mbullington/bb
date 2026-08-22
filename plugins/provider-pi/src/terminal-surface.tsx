import Convert from "ansi-to-html";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  experimental_ResponsiveDrawer as ExperimentalResponsiveDrawer,
  type ExperimentalProviderExtensionStateProps,
} from "@get-bb/plugin-sdk/app";
import {
  PI_EXTENSION_TERMINAL_COLUMNS_MAX,
  PI_EXTENSION_TERMINAL_ROWS_MAX,
  type PiExtensionTerminalAction,
  type PiExtensionUIState,
} from "./extension-state.js";
import {
  chunkPiTerminalInput,
  dispatchPiTerminalInput,
} from "./terminal-input.js";

interface PiExtensionTerminalSurfaceProps {
  dispatchAction: ExperimentalProviderExtensionStateProps["experimental_dispatchAction"];
  state: PiExtensionUIState;
}

const TERMINAL_KEY_DATA: Readonly<Record<string, string>> = {
  Enter: "\r",
  Escape: "\u001b",
  Backspace: "\u007f",
  Tab: "\t",
  ArrowUp: "\u001b[A",
  ArrowDown: "\u001b[B",
  ArrowRight: "\u001b[C",
  ArrowLeft: "\u001b[D",
  Home: "\u001b[H",
  End: "\u001b[F",
  Delete: "\u001b[3~",
  PageUp: "\u001b[5~",
  PageDown: "\u001b[6~",
};

function keyEventData(event: React.KeyboardEvent): string | null {
  if (event.metaKey || event.altKey) return null;
  if (event.ctrlKey && event.key.length === 1) {
    const code = event.key.toUpperCase().charCodeAt(0);
    return code >= 64 && code <= 95 ? String.fromCharCode(code - 64) : null;
  }
  if (event.key.length === 1) return event.key;
  return TERMINAL_KEY_DATA[event.key] ?? null;
}

const ANSI_THEME_COLORS: Record<number, string> = Object.fromEntries(
  Array.from({ length: 16 }, (_, index) => [index, `var(--ansi-${index})`]),
);
const ANSI_TO_HTML = new Convert({
  escapeXML: true,
  newline: false,
  stream: false,
  fg: "var(--foreground)",
  bg: "var(--surface-recessed)",
  colors: ANSI_THEME_COLORS,
});

function terminalHtml(output: string): string {
  return ANSI_TO_HTML.toHtml(output);
}

export function PiExtensionTerminalSurface({
  dispatchAction,
  state,
}: PiExtensionTerminalSurfaceProps) {
  const surface = state.terminal;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const columnProbeRef = useRef<HTMLSpanElement>(null);
  const requestChainRef = useRef<Promise<void>>(Promise.resolve());
  const outputHtml = useMemo(
    () => (surface === null ? "" : terminalHtml(surface.output)),
    [surface],
  );

  const runSerialized = useCallback(
    (operation: () => Promise<boolean>): Promise<boolean> => {
      const run = requestChainRef.current.then(operation, operation);
      requestChainRef.current = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
    [],
  );

  const sendAction = useCallback(
    async (action: PiExtensionTerminalAction): Promise<boolean> => {
      try {
        const result = await dispatchAction(action);
        return result.applied;
      } catch {
        return false;
      }
    },
    [dispatchAction],
  );

  const sendInput = useCallback(
    async (input: string): Promise<boolean> => {
      if (surface === null || !surface.acceptsInput) return false;
      let chunks: string[];
      try {
        chunks = chunkPiTerminalInput(input);
      } catch (inputError) {
        setError(
          inputError instanceof Error
            ? inputError.message
            : "Terminal input is too large.",
        );
        return false;
      }
      setError(null);
      const applied = await runSerialized(() =>
        dispatchPiTerminalInput(chunks, (data) =>
          sendAction({ type: "input", surfaceId: surface.id, data }),
        ),
      );
      if (!applied) setError("Failed to send terminal input.");
      return applied;
    },
    [runSerialized, sendAction, surface],
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!open || surface === null || viewport === null) return;

    const publishSize = (width: number, height: number): void => {
      const probe = columnProbeRef.current?.getBoundingClientRect();
      const columnWidth = probe && probe.width > 0 ? probe.width / 10 : 8;
      const lineHeight = probe && probe.height > 0 ? probe.height : 18;
      const columns = Math.min(
        PI_EXTENSION_TERMINAL_COLUMNS_MAX,
        Math.max(1, Math.floor(width / columnWidth)),
      );
      const rows = Math.min(
        PI_EXTENSION_TERMINAL_ROWS_MAX,
        Math.max(1, Math.floor(height / lineHeight)),
      );
      if (columns === surface.columns && rows === surface.rows) return;
      void runSerialized(() =>
        sendAction({
          type: "resize",
          surfaceId: surface.id,
          columns,
          rows,
        }).then((applied) => {
          if (!applied) setError("Failed to resize extension terminal.");
          return applied;
        }),
      );
    };

    const rect = viewport.getBoundingClientRect();
    publishSize(rect.width, rect.height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) publishSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [open, runSerialized, sendAction, surface]);

  if (surface === null) return null;

  return (
    <>
      <button
        type="button"
        className="pi-extension-terminal__launcher"
        onClick={() => setOpen(true)}
      >
        Open extension terminal
      </button>
      <ExperimentalResponsiveDrawer
        open={open}
        onOpenChange={setOpen}
        title="Pi extension terminal"
        contentClassName="pi-extension-terminal__drawer"
      >
        <div className="pi-extension-terminal__header">
          <strong>Pi extension terminal</strong>
          <div className="pi-extension-terminal__actions">
            <button
              type="button"
              onClick={() => {
                void runSerialized(() =>
                  sendAction({ type: "cancel", surfaceId: surface.id }).then(
                    (applied) => {
                      if (applied) setOpen(false);
                      else setError("Failed to cancel extension terminal.");
                      return applied;
                    },
                  ),
                );
              }}
            >
              Cancel
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
        <div
          ref={viewportRef}
          className="pi-extension-terminal__viewport"
          role="application"
          aria-label="Pi extension terminal fallback"
          tabIndex={surface.acceptsInput ? 0 : -1}
          onKeyDown={(event) => {
            if (event.currentTarget !== document.activeElement) return;
            const data = keyEventData(event);
            if (data === null) return;
            event.preventDefault();
            void sendInput(data);
          }}
        >
          <span
            ref={columnProbeRef}
            aria-hidden="true"
            className="pi-extension-terminal__probe"
          >
            0000000000
          </span>
          <pre
            className="pi-extension-terminal__output"
            aria-live="polite"
            dangerouslySetInnerHTML={{ __html: outputHtml }}
          />
        </div>
        {surface.acceptsInput ? (
          <form
            className="pi-extension-terminal__input"
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.length === 0 || sending) return;
              setSending(true);
              void sendInput(draft).then((applied) => {
                if (applied) setDraft("");
                setSending(false);
              });
            }}
          >
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label="Terminal input"
              placeholder="Type or paste terminal input"
              disabled={sending}
              rows={2}
            />
            <button type="submit" disabled={sending || draft.length === 0}>
              {sending ? "Sending…" : "Send"}
            </button>
          </form>
        ) : null}
        {error ? (
          <p className="pi-extension-terminal__error" role="alert">
            {error}
          </p>
        ) : null}
      </ExperimentalResponsiveDrawer>
    </>
  );
}
