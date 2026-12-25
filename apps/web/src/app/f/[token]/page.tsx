import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormShell } from "@/forms/form-shell";
import { PublicFormView } from "@/forms/public-form";
import { hiddenValues } from "@/forms/render";
import { formMetadata } from "@/forms/share-card";
import { formStartToken, loadPublicForm, turnstileSiteKey } from "@/lib/core";
import { currentCaller } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The title and link-preview text (public forms only), read with no session; never indexed (forms/share-card.ts). */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  return formMetadata(await loadPublicForm((await params).token, null));
}

export default async function PublicFormPage({ params, searchParams }: {
  params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const loaded = await loadPublicForm(token, await currentCaller());
  if (loaded.status === "unavailable") notFound();
  if (loaded.status === "sign_in") {
    return (
      <FormShell>
        <h1 className="text-xl font-semibold">Sign in to answer</h1>
        <p className="text-sm text-muted-foreground">This form is for members of its team. Sign in with that team to fill it in.</p>
        <Link href={`/sign-in?next=${encodeURIComponent(`/f/${token}`)}`} target="_top" className="text-sm underline underline-offset-4">Sign in</Link>
      </FormShell>
    );
  }
  return (
    <FormShell>
      <PublicFormView
        form={loaded.form} started={formStartToken(token)} turnstileSiteKey={turnstileSiteKey} hidden={hiddenValues(loaded.form.hidden, await searchParams)}
      />
    </FormShell>
  );
}
