import { COMPANY } from "./company";
import { Contact, days, LEGAL_DAYS, LegalLink, LegalList, LegalSection, LegalTable, VAT_NUMBER } from "./legal";

// /privacy's text. Not legal advice: the owner has it
// read before the first invoice. Change the words, change /privacy's date in pages.ts.

/** /privacy's text. `vat`: the company's VAT number, or null to leave the mention out (tests pass both). */
export function PrivacyText({ vat = VAT_NUMBER }: { vat?: string | null }) {
  const { grace, reading, locked, filesKept, warnings: [first, last], autoRepliesKept } = LEGAL_DAYS;
  return (
    <>
      <LegalSection title="Who we are">
        <p>
          Tuesday is run by {COMPANY.name}, a company registered in Estonia (registry code {COMPANY.registryCode},{" "}
          {COMPANY.address}{vat ? `, VAT ${vat}` : ""}). Write to <Contact /> about anything on this page.
        </p>
      </LegalSection>

      <LegalSection title="Two kinds of data">
        <p>
          <strong>Data about you as our customer or visitor:</strong> your account, invoices, messages to us and visits to
          this site. We decide how it is used, and this page explains it.
        </p>
        <p>
          <strong>What a team puts into Tuesday:</strong> boards, items, docs, files, comments, forms and connected email.
          The team decides how it is used. We handle it only to run the service for them, under our data processing
          agreement. If a company uses Tuesday to hold data about you, ask that company first. We&apos;ll help them answer.
        </p>
      </LegalSection>

      <LegalSection title="What we collect and why">
        <LegalTable
          label="What we collect and why"
          head={["What", "Why", "Legal basis"]}
          rows={[
            ["Name, email, teams and role, sign-in records (IP address, browser, time)", "To give you an account and keep it safe", "Our contract with you or your team; our interest in security"],
            ["Company name, billing address, country, VAT number, invoices", "To invoice you and keep accounts", "Contract; legal duty"],
            ["Support and contact messages: your name, email, team, plan, the page you were on, screenshots you add", "To answer you", "Our interest in helping you; contract"],
            ["Waiting list: name, work email, role, team size, tools, hosting choice, optional answers, the page and link you came from", "To tell you about the launch and build the right things first", "Your consent, which you can take back at any time"],
            ["Page views on this site, and whether a form or demo was opened and finished, without cookies", "To see which pages are useful", "Our interest in improving the site"],
            ["A one-way code made from your IP address when you send a form", "To stop spam", "Our interest in security"],
          ]}
        />
        <p>
          We send service emails (sign-in links, invitations, plan dates, notices you turned on). We don&apos;t send
          marketing email unless you asked for it.
        </p>
      </LegalSection>

      <LegalSection title="What we don't do">
        <p>We don&apos;t sell or share personal data, show ads, or use what teams put into Tuesday to train AI models.</p>
      </LegalSection>

      <LegalSection title="Email, calendar and AI connections">
        <p>These are off until someone in a team turns them on.</p>
        <p>
          <strong>Connected mailboxes.</strong> An admin can connect a Google mailbox with an app password, which we store
          encrypted. We keep emails to or from addresses on the connected boards, and replies to mail that mailbox sent,
          with the earlier messages of that conversation. We don&apos;t store the rest of the mailbox. Disconnecting
          deletes the app password and the replies that are on no item. Emails on an item stay until the item or the team
          is deleted. A reply that is on no item
          and was read as out of office, automatic or not relevant is deleted {days(autoRepliesKept)} after it was sent.
        </p>
        <p>
          <strong>Google Calendar.</strong> If you connect it, we read the calendars you choose to show your events beside
          your work, and write the items you sync to a calendar we create. Disconnecting deletes our access.
          Tuesday&apos;s use and transfer of information received from Google APIs follows the{" "}
          <LegalLink href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</LegalLink>,
          including the Limited Use requirements.
        </p>
        <p>
          <strong>AI features.</strong> They run only with the team&apos;s own Anthropic key. What a feature needs is
          sent to Anthropic under the team&apos;s own agreement with Anthropic: the reply to label; the items to choose a
          day&apos;s focus from; or the line you type in quick add, with the names of the team&apos;s boards, groups and
          members. Without a key, nothing is sent.
        </p>
        <p>
          <strong>AI apps and other tools.</strong> When you connect an app such as Claude or ChatGPT, or make an API
          token, that app can read and change what you can. Remove it in Settings at any time.
        </p>
        <p>
          <strong>Sender lookups.</strong> An admin can add a lookup service. We then send it the sender&apos;s email
          address, name and subject line when mail comes from someone new.
        </p>
      </LegalSection>

      <LegalSection title="Who else handles data">
        <p>
          The companies that run parts of Tuesday for us are listed in the{" "}
          <LegalLink href="/dpa#companies">data processing agreement</LegalLink>, with what each does and where. We also
          give data to our accountant, and to authorities when the law requires it. If the company is sold, the buyer must
          keep these promises.
        </p>
      </LegalSection>

      <LegalSection title="Where it is kept">
        <p>
          The database and servers are in the United States (Virginia). Files are kept with Cloudflare. Our people work
          from the EU. For data from the EU, UK and Switzerland we rely on the Data Privacy Framework where a provider is
          certified, and on the European Commission&apos;s standard contractual clauses otherwise. Ask us for a copy.
        </p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <LegalList>
          <li><strong>Account:</strong> until you delete it. You can do that in Settings → Preferences.</li>
          <li>
            <strong>A team&apos;s data:</strong> while the team has a trial or a plan. After a trial ends, {days(locked)}.
            After a paid plan ends, {days(grace)} of full use, {days(reading)} of reading, then {days(locked)} locked. We
            email the admins {days(first)} and {days(last)} before deleting.
          </li>
          <li>
            <strong>Items, boards and docs you delete</strong> stay hidden in the database, so a deletion can be undone,
            until the team is deleted. Deleted files are removed from storage after {days(filesKept)}.
          </li>
          <li><strong>Invoices:</strong> 7 years, as Estonian law requires.</li>
          <li><strong>Support and contact messages:</strong> 3 years after the last message.</li>
          <li><strong>Waiting list:</strong> until 12 months after launch, or when you ask to be removed.</li>
          <li><strong>Backups:</strong> deleted data leaves them within 30 days.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          You can ask for a copy of your data, have it corrected or deleted, limit or object to its use, move it
          elsewhere, and take back consent. Write to <Contact />. We answer within one month, and it&apos;s free. These
          rights are for everyone, wherever you live, including under US state privacy laws. We won&apos;t treat you
          differently for using them.
        </p>
        <p>
          You can complain to the Estonian Data Protection Inspectorate (aki.ee), or to the authority where you live, such
          as the ICO in the UK.
        </p>
      </LegalSection>

      <LegalSection title="Cookies">
        <p>
          We set cookies only to sign you in safely and keep you signed in, to connect Google when you ask for it, and to
          remember how you arranged the sidebar. There are no advertising
          or tracking cookies, so there is no cookie banner. Forms and sign-in may run Cloudflare Turnstile, which
          checks that you&apos;re not a bot.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>Tuesday is for work. It&apos;s not for anyone under 16.</p>
      </LegalSection>

      <LegalSection title="Self-hosting">
        <p>If you run Tuesday on your own server, we receive nothing from it. You are responsible for the data on it.</p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>We put the date at the top when this page changes, and email account owners before a change that matters.</p>
      </LegalSection>
    </>
  );
}
