import { z } from "zod";

/** Validated OAuth client-credentials response. */
export const ssoTokenSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.literal("Bearer"),
  expiresIn: z.number().int().positive()
});
export type SsoToken = z.infer<typeof ssoTokenSchema>;
