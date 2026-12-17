import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/core";

export const { GET, POST } = toNextJsHandler(auth);
