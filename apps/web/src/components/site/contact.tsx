import { PublicFormView } from "@/forms/public-form";
import { cn } from "@/lib/utils";
import type { ContactForm } from "./contact-form";
import { CONTACT } from "./content";
import { Contact, contactEmail } from "./legal";
import { bodyClass, Container, h2Class, ledeClass } from "./section";
import { SiteFooter } from "./site-footer";
import { SiteNav } from "./site-nav";

/**
 * The public form's own view, at the site's sizes: labels, fields and the sent message at 16px or more on every width
 * (so iOS doesn't zoom), text fields, the topic select and buttons 44px tall. Scoped here, so /f pages and the
 * builder's preview keep their look.
 */
const SITE_FORM = cn(
  "[&_label]:text-base [&_legend]:text-base [&_input]:text-base [&_textarea]:text-base [&_[role=status]]:text-[1.0625rem]",
  "[&_input[type=text]]:h-11 [&_input[type=email]]:h-11 [&_input[type=tel]]:h-11 [&_input[type=url]]:h-11 [&_input[type=date]]:h-11",
  "[&_button]:min-h-11 [&_button]:text-base [&_textarea]:min-h-32",
);

/**
 * /contact: the title, one line and the address on the left; the contact form on the right, with no heading of its own
 * and no card. No form: the address alone; no address either: the site's fallback phrase (legal.tsx).
 */
export function ContactPage({ contact, hidden }: { contact: ContactForm | null; hidden: Record<string, string> }) {
  const email = contactEmail();
  return (
    <>
      <SiteNav />
      <main>
        <Container className="grid gap-10 py-14 md:grid-cols-12 md:py-20">
          <div className="md:col-span-5">
            <h1 className={cn(h2Class, "md:text-[2.75rem]")}>{CONTACT.title}</h1>
            <p className={cn(ledeClass, "mt-4 max-w-[30rem] text-muted-foreground")}>{CONTACT.line}</p>
            {contact && !email ? null : (
              <p className={cn(bodyClass, "mt-6")}>
                {contact ? CONTACT.orWriteTo : CONTACT.writeTo}{" "}
                <Contact className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50" />.
              </p>
            )}
          </div>
          {contact ? (
            <div className={cn("max-w-[36rem] md:col-span-7", SITE_FORM)}>
              <PublicFormView
                form={contact.form} started={contact.started} turnstileSiteKey={contact.turnstileSiteKey} hidden={hidden}
                heading={false} sentText={CONTACT.sent} submitLabel={CONTACT.send} idPrefix="contact"
              />
            </div>
          ) : null}
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
