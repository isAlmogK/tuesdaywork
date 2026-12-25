import { toast } from "sonner";

/** The page's origin; empty while server-rendering. */
export const pageOrigin = () => (typeof window === "undefined" ? "" : window.location.origin);

export async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy. Select the link and copy it yourself.");
  }
}

export async function copyEmbedCode(code: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(code);
    toast.success("Embed code copied", { description: "Paste it into your site's HTML." });
  } catch {
    toast.error("Couldn't copy the embed code. Allow clipboard access and try again.");
  }
}
