import { z } from "zod";

export const PI_EXTENSION_UI_STATE_NAME = "extension-ui";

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
  })
  .strict();

export const piExtensionUIStateUpdateSchema =
  piExtensionUIStateSchema.nullable();
export type PiExtensionUIState = z.infer<typeof piExtensionUIStateSchema>;
