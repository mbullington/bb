import { useEffect, useRef } from "react";
import {
  definePluginApp,
  useComposer,
  useComposerView,
  type ExperimentalProviderExtensionStateProps,
} from "@get-bb/plugin-sdk/app";
import {
  PI_EXTENSION_UI_STATE_NAME,
  piExtensionUIStateSchema,
  type PiExtensionUIState,
} from "./src/extension-state.js";
import { PiExtensionTerminalSurface } from "./src/terminal-surface.js";
import { PiModelSettingsEditor } from "./src/model-settings-editor.js";
import "./app.css";

function PiExtensionState({
  payload,
  placement,
  experimental_dispatchAction,
}: ExperimentalProviderExtensionStateProps) {
  const composer = useComposer();
  const composerView = useComposerView();
  const appliedEditorRevision = useRef<number | null>(null);
  const parsed = piExtensionUIStateSchema.safeParse(payload);
  const state: PiExtensionUIState | null = parsed.success ? parsed.data : null;
  const editor = state?.editor ?? null;
  const title = state?.title ?? null;

  useEffect(() => {
    if (placement !== "aboveEditor") return;
    if (editor === null) {
      appliedEditorRevision.current = null;
      return;
    }
    if (appliedEditorRevision.current === editor.revision) return;
    appliedEditorRevision.current = editor.revision;
    composer.setText(editor.text);
  }, [composer, editor, placement]);

  useEffect(() => {
    if (placement !== "aboveEditor" || title === null) return;
    const previousTitle = document.title;
    document.title = title;
    return () => {
      if (document.title === title) document.title = previousTitle;
    };
  }, [placement, title]);

  if (state === null) return null;
  const widgets = state.widgets.filter(
    (widget) => widget.placement === placement,
  );
  const showWorkingMessage =
    placement === "aboveEditor" &&
    composerView.run.isRunning &&
    state.workingMessage !== null;
  const showMetadata =
    placement === "aboveEditor" &&
    (state.notifications.length > 0 ||
      state.statuses.length > 0 ||
      showWorkingMessage ||
      state.title !== null);
  const showTerminal = placement === "belowEditor" && state.terminal !== null;

  if (!showMetadata && widgets.length === 0 && !showTerminal) return null;

  return (
    <div className="pi-extension-state" data-pi-extension-placement={placement}>
      {showMetadata ? (
        <div className="pi-extension-state__metadata">
          {state.title !== null ? (
            <div className="pi-extension-state__title">{state.title}</div>
          ) : null}
          {showWorkingMessage ? (
            <div className="pi-extension-state__working" aria-live="polite">
              <span className="pi-extension-state__pulse" aria-hidden="true" />
              {state.workingMessage}
            </div>
          ) : null}
          {state.statuses.map((status) => (
            <div className="pi-extension-state__status" key={status.key}>
              {status.text}
            </div>
          ))}
          {state.notifications.map((notification) => (
            <div
              className="pi-extension-state__notification"
              data-level={notification.level}
              key={notification.id}
              role={notification.level === "error" ? "alert" : "status"}
            >
              {notification.message}
            </div>
          ))}
        </div>
      ) : null}
      {widgets.map((widget) => (
        <div className="pi-extension-state__widget" key={widget.key}>
          {widget.lines.map((line, index) => (
            <div key={`${widget.key}:${index}`}>{line || "\u00a0"}</div>
          ))}
        </div>
      ))}
      {showTerminal ? (
        <PiExtensionTerminalSurface
          key={state.terminal?.id}
          state={state}
          dispatchAction={experimental_dispatchAction}
        />
      ) : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.settingsSection({
    id: "models",
    title: "Models",
    description:
      "Choose the authenticated models available in Pi's picker and model cycling.",
    component: PiModelSettingsEditor,
  });
  app.slots.experimental_providerExtensionState({
    name: PI_EXTENSION_UI_STATE_NAME,
    component: PiExtensionState,
  });
});
