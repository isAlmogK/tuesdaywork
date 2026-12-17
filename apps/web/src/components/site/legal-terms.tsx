import { COMPANY } from "./company";
import { Contact, days, LEGAL_DAYS, LegalLink, LegalList, LegalSection } from "./legal";

// /terms's text. Not legal advice: the owner has it read
// before the first invoice. #logos and #leaving are linked from the invoice form and elsewhere: keep the ids.

/** /terms's text. */
export function TermsText() {
  const { trial, grace, reading, locked, warnings: [first, last] } = LEGAL_DAYS;
  return (
    <>
      <LegalSection title="Who these terms are with">
        <p>
          These terms are between you and {COMPANY.name} (registry code {COMPANY.registryCode}, {COMPANY.address},{" "}
          {COMPANY.country}), which runs Tuesday. By using Tuesday Cloud you agree to them. If you use it for a team or
          company, you confirm you may accept them for it.
        </p>
        <p>
          Tuesday Cloud is for businesses, organisations and people using it for their work. It isn&apos;t offered to
          consumers.
        </p>
      </LegalSection>

      <LegalSection title="Trial">
        <p>
          A new team gets {days(trial)} with everything included, with no card. One trial per person. When it ends, the
          team is locked until an admin takes a plan. Nothing is charged by itself.
        </p>
      </LegalSection>

      <LegalSection title="Plans and paying">
        <LegalList>
          <li>
            Prices and limits are on the <LegalLink href="/pricing">pricing page</LegalLink>. Prices are in US dollars and
            don&apos;t include VAT or other taxes.
          </li>
          <li>We send an invoice by email. A plan starts when the invoice is paid, and runs for the month or year it covers.</li>
          <li>We email a new invoice before a plan ends. If it isn&apos;t paid, the plan ends. We don&apos;t charge you without your action.</li>
          <li>When a plan ends you keep full use for {days(grace)}, then {days(reading)} of reading, then the team is locked.</li>
          <li>A price change applies from your next renewal. We tell you at least 30 days before.</li>
          <li>
            You can stop at any time. We don&apos;t refund time already paid for, except where the law says so, or where we
            end the service or break these terms.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Your data">
        <p>
          What you put into Tuesday is yours. You give us only the permission we need to store it, show it to the people
          you choose and run the features you use. We read it only to give support you ask for, to keep the service safe or
          because the law requires it. Our <LegalLink href="/dpa">data processing agreement</LegalLink> is part of these
          terms.
        </p>
      </LegalSection>

      <LegalSection title="Taking your data out and leaving" id="leaving">
        <LegalList>
          <li>You can take out everything your team put into Tuesday: boards, items, docs, comments and files, in common formats.</li>
          <li>
            You can move to another service, or to your own server, at any time. Tell us up to two months before, and we
            help you finish within 30 days. You can still fetch your data for at least 30 days after that.
          </li>
          <li>Then we delete it and confirm it if you ask. We charge nothing for leaving.</li>
          <li>
            We delete a locked team&apos;s data {days(locked)} after it is locked. We email its admins {days(first)} and{" "}
            {days(last)} before.
          </li>
          <li>
            The service runs on servers in the United States, so US law can apply to them. The{" "}
            <LegalLink href="/dpa">data processing agreement</LegalLink> says how we protect data from foreign government
            requests.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Your account">
        <p>
          Keep your sign-in safe and your details correct. Admins decide who joins a team and what they can do. You are
          responsible for what people and apps you connect do in your team. Tell us quickly if someone got in who
          shouldn&apos;t have.
        </p>
      </LegalSection>

      <LegalSection title="What you can't do">
        <p>Don&apos;t use Tuesday to:</p>
        <LegalList>
          <li>break the law, or other people&apos;s rights;</li>
          <li>
            send spam. Email people only where you may, with your real name, and stop when they ask. This includes US
            CAN-SPAM, EU and UK rules;
          </li>
          <li>store or spread malware, or content that sexualises children;</li>
          <li>
            attack, overload or probe the service, other than under our{" "}
            <LegalLink href="/.well-known/security.txt">security policy</LegalLink>;
          </li>
          <li>get around limits on your plan, or resell the service;</li>
          <li>store health records, card numbers or similar data that needs special protection by law, unless we agreed in writing.</li>
        </LegalList>
        <p>You also confirm you aren&apos;t under EU, UK or US sanctions.</p>
      </LegalSection>

      <LegalSection title="Reporting content, and what we do about it" id="reporting">
        <p>
          To report illegal content, or a copyright claim including a DMCA notice, use the{" "}
          <LegalLink href="/contact">contact form</LegalLink> or write to <Contact />. Say what it is, where it is and why.
          We confirm we got it and tell you what we decided. People decide, not software.
        </p>
        <p>
          If we remove something or suspend an account, we tell you why, unless the law stops us. You can answer, and a
          person looks at it again. We suspend without notice only when there is real danger to people, the service or
          others&apos; data.
        </p>
        <p>Authorities can use the same address, in English or Estonian.</p>
      </LegalSection>

      <LegalSection title="Showing that you're a customer" id="logos">
        <p>
          While your team is on a paid plan, we may show your company&apos;s name and logo on our website and in our
          marketing, to say you use Tuesday. We follow your brand rules if you send them, and we don&apos;t say you
          recommend us or quote you without asking.
        </p>
        <p>
          You can say no at any time, before or after. Write to <Contact />, and we take your name and logo off our website
          and out of new material within 14 days. Printed material and posts already published may stay. It doesn&apos;t
          change your plan or price. You can ask the same in the invoice form&apos;s note.
        </p>
      </LegalSection>

      <LegalSection title="The code">
        <p>
          Tuesday&apos;s source code is licensed under the GNU Affero General Public License, version 3. Running it
          yourself is covered by that licence, not by these terms. The Tuesday name and logo aren&apos;t part of that
          licence.
        </p>
      </LegalSection>

      <LegalSection title="AI and other services">
        <p>
          AI features use your own key and your agreement with that provider. AI makes mistakes, so check what it writes
          or changes. Other services you connect have their own terms, and we aren&apos;t responsible for them.
        </p>
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          We work to keep Tuesday running and back it up, and we tell you about planned downtime when we can. We don&apos;t
          promise that it is always available or free of errors. Apart from what these terms say, we give no other
          warranties, as far as the law allows.
        </p>
      </LegalSection>

      <LegalSection title="Liability">
        <p>
          Neither of us is liable for lost profit, lost business or indirect damage. Our total liability in any 12 months
          is limited to what you paid us in those 12 months, or 100 euros if you paid nothing. Nothing here limits
          liability for intent, gross negligence, death or injury, or anything the law doesn&apos;t allow us to limit.
        </p>
      </LegalSection>

      <LegalSection title="Changes and ending">
        <p>
          We may change these terms. For a change that matters, we email account owners at least 30 days before. If you
          don&apos;t agree, you can leave, and we refund the time left on a paid plan. We may end the service with 90
          days&apos; notice and the same refund. We may end your account if you break these terms seriously, or keep
          breaking them after we told you.
        </p>
      </LegalSection>

      <LegalSection title="Law">
        <p>
          Estonian law applies, without its conflict-of-law rules and the UN sales convention. Harju County Court decides
          disputes. If the law where you are gives you rights that can&apos;t be taken away by contract, you keep them.
          Write to us first: most problems can be solved that way.
        </p>
        <p>If one part of these terms isn&apos;t valid, the rest stays.</p>
      </LegalSection>
    </>
  );
}
