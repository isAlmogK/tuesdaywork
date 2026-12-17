import { OG_SIZE } from "@/components/site/og-image";
import { formCard } from "@/forms/form-card";
import { formCardText } from "@/forms/share-card";
import { loadPublicForm } from "@/lib/core";

// Generic, because the image's alt is fixed: only the card itself names a public form.
export const alt = "A Tuesday form";
export const size = OG_SIZE;
export const contentType = "image/png";
// The form is read on each request (it can be renamed, closed or made team-only).
export const dynamic = "force-dynamic";

/** A form link's card. Read with no session, so a team-only form reads as sign_in and gets the generic card. */
export default async function Image({ params }: { params: Promise<{ token: string }> }) {
  return formCard(formCardText(await loadPublicForm((await params).token, null)));
}
