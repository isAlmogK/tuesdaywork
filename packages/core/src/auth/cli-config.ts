import { createDb } from "../db/client.ts";
import { createAuth } from "./auth.ts";

export const auth = createAuth(createDb(process.env.DATABASE_URL ?? "postgres://localhost/unused"), {
  sendMagicLink: async () => {},
});
