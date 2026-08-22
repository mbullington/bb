import {
  isUserQuestionPendingInteractionResolution,
  USER_QUESTION_MAX_FREE_TEXT_LENGTH,
  type PendingInteractionPayload,
  type PendingInteractionResolution,
  type UserQuestionPendingInteractionResolution,
} from "@bb/domain";
import type {
  ExtensionUIContext,
  ExtensionUIDialogOptions,
} from "@earendil-works/pi-coding-agent";
import type { PiExtensionStateController } from "./extension-state.js";

export class PiExtensionInteractionCancelledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PiExtensionInteractionCancelledError";
  }
}

export interface PiExtensionInteractionRequest {
  cancel(message: string): void;
  response: Promise<PendingInteractionResolution>;
}

export interface PiExtensionInteractionRequester {
  cancel(message: string): void;
  request(payload: PendingInteractionPayload): PiExtensionInteractionRequest;
}

function questionPrompt(title: string, message?: string): string {
  const combined = message === undefined ? title : `${title}\n\n${message}`;
  return combined.trim().length > 0 ? combined : "Input requested";
}

function questionId(serial: number): string {
  return `pi-extension-ui-${serial}`;
}

function userAnswer(
  resolution: PendingInteractionResolution,
): UserQuestionPendingInteractionResolution {
  if (!isUserQuestionPendingInteractionResolution(resolution)) {
    throw new Error("Pi extension UI received a non-question resolution");
  }
  return resolution;
}

function cancelled(opts: ExtensionUIDialogOptions | undefined): boolean {
  return opts?.signal?.aborted === true;
}

/**
 * Overlay Pi's three portable dialog methods onto its existing no-op SDK UI.
 * Every dialog is represented as a canonical user question; provider-specific
 * UI events never cross the provider bridge boundary.
 */
export function createPiExtensionUIContext(
  base: ExtensionUIContext,
  requester: PiExtensionInteractionRequester,
  state: PiExtensionStateController,
): ExtensionUIContext {
  let serial = 0;
  const nextQuestionId = (): string => {
    serial += 1;
    return questionId(serial);
  };
  const request = async (
    payload: PendingInteractionPayload,
    opts: ExtensionUIDialogOptions | undefined,
  ): Promise<PendingInteractionResolution> => {
    const pending = requester.request(payload);
    const abort = () => pending.cancel("Pi extension UI request was cancelled");
    opts?.signal?.addEventListener("abort", abort, { once: true });
    const timeout =
      opts?.timeout !== undefined && opts.timeout > 0
        ? setTimeout(abort, opts.timeout)
        : undefined;
    try {
      return await pending.response;
    } finally {
      opts?.signal?.removeEventListener("abort", abort);
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
    }
  };

  return {
    ...base,
    custom(factory) {
      return state.ui.custom(factory);
    },
    notify(message, level) {
      state.ui.notify(message, level);
    },
    pasteToEditor(text) {
      state.ui.setEditorText(text);
    },
    setEditorText(text) {
      state.ui.setEditorText(text);
    },
    setStatus(key, text) {
      state.ui.setStatus(key, text);
    },
    setTitle(title) {
      state.ui.setTitle(title);
    },
    setWidget(key, content, options) {
      state.ui.setWidget(key, content, options);
    },
    setWorkingMessage(message) {
      state.ui.setWorkingMessage(message);
    },
    async select(title, options, opts) {
      if (cancelled(opts) || options.length === 0) {
        return undefined;
      }
      const id = nextQuestionId();
      const optionByValue = new Map<string, string>(
        options.map((option, index) => [`option-${index}`, option]),
      );
      try {
        const resolution = userAnswer(
          await request(
            {
              kind: "user_question",
              questions: [
                {
                  id,
                  prompt: questionPrompt(title),
                  multiSelect: false,
                  options: [...optionByValue].map(([value, option]) => ({
                    value,
                    label: option.trim().length > 0 ? option : '""',
                  })),
                  allowFreeText: false,
                },
              ],
            },
            opts,
          ),
        );
        const selected = resolution.answers[id]?.selected[0];
        return selected === undefined ? undefined : optionByValue.get(selected);
      } catch (error) {
        if (error instanceof PiExtensionInteractionCancelledError) {
          return undefined;
        }
        throw error;
      }
    },
    async confirm(title, message, opts) {
      if (cancelled(opts)) {
        return false;
      }
      const id = nextQuestionId();
      try {
        const resolution = userAnswer(
          await request(
            {
              kind: "user_question",
              questions: [
                {
                  id,
                  prompt: questionPrompt(title, message),
                  multiSelect: false,
                  options: [
                    { value: "yes", label: "Yes" },
                    { value: "no", label: "No" },
                  ],
                  allowFreeText: false,
                },
              ],
            },
            opts,
          ),
        );
        return resolution.answers[id]?.selected[0] === "yes";
      } catch (error) {
        if (error instanceof PiExtensionInteractionCancelledError) {
          return false;
        }
        throw error;
      }
    },
    async input(title, placeholder, opts) {
      if (cancelled(opts)) {
        return undefined;
      }
      const id = nextQuestionId();
      try {
        const resolution = userAnswer(
          await request(
            {
              kind: "user_question",
              questions: [
                {
                  id,
                  prompt: questionPrompt(title),
                  multiSelect: false,
                  allowFreeText: true,
                  experimental_responseMode: "verbatim",
                  ...(placeholder !== undefined
                    ? { experimental_placeholder: placeholder }
                    : {}),
                },
              ],
            },
            opts,
          ),
        );
        return resolution.answers[id]?.experimental_verbatimText;
      } catch (error) {
        if (error instanceof PiExtensionInteractionCancelledError) {
          return undefined;
        }
        throw error;
      }
    },
    async editor(title, prefill) {
      const id = nextQuestionId();
      try {
        const resolution = userAnswer(
          await request(
            {
              kind: "user_question",
              questions: [
                {
                  id,
                  prompt: questionPrompt(title),
                  multiSelect: false,
                  allowFreeText: true,
                  experimental_responseMode: "verbatim",
                  ...(prefill === undefined
                    ? {}
                    : {
                        experimental_prefill: prefill.slice(
                          0,
                          USER_QUESTION_MAX_FREE_TEXT_LENGTH,
                        ),
                      }),
                },
              ],
            },
            undefined,
          ),
        );
        return resolution.answers[id]?.experimental_verbatimText;
      } catch (error) {
        if (error instanceof PiExtensionInteractionCancelledError) {
          return undefined;
        }
        throw error;
      }
    },
  };
}
