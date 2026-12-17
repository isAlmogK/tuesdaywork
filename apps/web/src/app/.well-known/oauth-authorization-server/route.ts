import { oauthProviderAuthServerMetadata } from "@tuesday/core";
import { auth } from "@/lib/core";

export const GET = oauthProviderAuthServerMetadata(auth);
