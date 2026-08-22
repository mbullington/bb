import { z } from "zod";

export const PI_EXTENSION_UI_STATE_NAME = "extension-ui";

export const PI_EXTENSION_TERMINAL_COLUMNS_MAX = 300;
export const PI_EXTENSION_TERMINAL_ROWS_MAX = 120;
export const PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES = 4 * 1024;
export const PI_EXTENSION_TERMINAL_INPUT_MAX_BYTES = 64 * 1024;
export const PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES = 8 * 1024;
export const PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX_BYTES = 4 * 1024;
export const PI_EXTENSION_TERMINAL_OUTPUT_LINE_MAX = 256;

const utf8ByteLength = (value: string): number =>
  new TextEncoder().encode(value).byteLength;

const terminalIdentifierSchema = z.string().min(1).max(64);
const terminalInputSchema = z
  .string()
  .refine(
    (value) =>
      utf8ByteLength(value) <= PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES,
    `terminal input exceeds ${PI_EXTENSION_TERMINAL_INPUT_CHUNK_MAX_BYTES} UTF-8 bytes`,
  );
const terminalOutputSchema = z
  .string()
  .refine(
    (value) => utf8ByteLength(value) <= PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES,
    `terminal output exceeds ${PI_EXTENSION_TERMINAL_OUTPUT_MAX_BYTES} UTF-8 bytes`,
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
    .object({
      type: z.literal("cancel"),
      surfaceId: terminalIdentifierSchema,
    })
    .strict(),
]);
export type PiExtensionTerminalAction = z.infer<
  typeof piExtensionTerminalActionSchema
>;

const terminalStateSchema = z
  .object({
    id: terminalIdentifierSchema,
    columns: z
      .number()
      .int()
      .positive()
      .max(PI_EXTENSION_TERMINAL_COLUMNS_MAX)
      .nullable(),
    rows: z
      .number()
      .int()
      .positive()
      .max(PI_EXTENSION_TERMINAL_ROWS_MAX)
      .nullable(),
    output: terminalOutputSchema,
    acceptsInput: z.boolean(),
  })
  .strict();

const statusSchema = z
  .object({
    key: z.string().max(128),
    text: z.string().max(512),
  })
  .strict();

const widgetSchema = z
  .object({
    key: z.string().max(128),
    lines: z.array(z.string().max(1_024)).max(32),
    placement: z.enum(["aboveEditor", "belowEditor"]),
  })
  .strict();

const notificationSchema = z
  .object({
    id: z.number().int().positive(),
    message: z.string().max(1_024),
    level: z.enum(["info", "warning", "error"]),
  })
  .strict();

export const piExtensionUIStateSchema = z
  .object({
    statuses: z.array(statusSchema).max(16),
    widgets: z.array(widgetSchema).max(16),
    notifications: z.array(notificationSchema).max(8),
    workingMessage: z.string().max(1_024).nullable(),
    title: z.string().max(1_024).nullable(),
    editor: z
      .object({
        revision: z.number().int().positive(),
        text: z.string().max(16_384),
      })
      .strict()
      .nullable(),
    terminal: terminalStateSchema.nullable(),
  })
  .strict();

export const piExtensionUIStateUpdateSchema =
  piExtensionUIStateSchema.nullable();
export type PiExtensionUIState = z.infer<typeof piExtensionUIStateSchema>;
