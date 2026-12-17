import { auth } from "@/lib/core";

export const GET = (request: Request) => auth.handler(request);
