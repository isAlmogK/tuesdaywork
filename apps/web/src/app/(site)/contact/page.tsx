import type { Metadata } from "next";
import { ContactPage } from "@/components/site/contact";
import { contactHidden, loadContactForm } from "@/components/site/contact-form";
import { CONTACT } from "@/components/site/content";
import { breadcrumbJsonLd, jsonLdScript } from "@/components/site/json-ld";

export const metadata: Metadata = {
  title: CONTACT.meta.title,
  description: CONTACT.meta.description,
  alternates: { canonical: "/contact" },
};

// The form's start token is signed on each visit (the fill-time check), and the address is read at request time.
export const dynamic = "force-dynamic";

export default async function Contact({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const contact = await loadContactForm();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(breadcrumbJsonLd("Contact", "/contact")) }} />
      <ContactPage contact={contact} hidden={contact ? contactHidden(contact.sourceColumnId, await searchParams) : {}} />
    </>
  );
}
