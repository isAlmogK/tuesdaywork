import { COMPANY } from "./company";
import { Contact, LegalLink, LegalList, LegalSection, LegalTable } from "./legal";

// /dpa's text. Not legal advice: the owner has it read
// before the first invoice. /privacy links to #companies: keep the id.

/** /dpa's text: the data processing agreement, part of the terms. */
export function DpaText() {
  return (
    <>
      <LegalSection title="What this is">
        <p>
          This agreement is part of the <LegalLink href="/terms">terms</LegalLink>. It applies when a team puts personal
          data into Tuesday Cloud. The team is the controller and {COMPANY.name} is the processor. If the team handles the
          data for someone else, it passes these duties on. No signature is needed. For a signed copy, write to{" "}
          <Contact />.
        </p>
      </LegalSection>

      <LegalSection title="What we process">
        <LegalTable
          label="What we process"
          head={null}
          rows={[
            ["Purpose", "Running Tuesday Cloud for the team, and support it asks for"],
            ["People", "The team's members, and anyone in its boards, docs, files, forms and connected email"],
            ["Data", "What the team enters or connects: names, contact details, work, messages, files"],
            ["Special categories", "Not intended. Don't put them in without our written agreement"],
            ["How long", "While the team exists, and until deletion as the terms say"],
          ]}
        />
      </LegalSection>

      <LegalSection title="What we promise">
        <LegalList>
          <li>
            We process the data only as the team instructs: through the terms, the app&apos;s settings and written
            requests. If the law requires more, we tell the team first, unless the law stops us. If an instruction seems to
            break the law, we say so.
          </li>
          <li>Everyone with access is bound to keep it secret, and has only the access they need.</li>
          <li>We keep the security measures below.</li>
          <li>We help the team answer requests from people about their data, do impact assessments and speak to authorities.</li>
          <li>
            We tell the team about a personal data breach without undue delay, and within 48 hours of knowing about it,
            with what we know so far.
          </li>
          <li>When the team ends, we send you a copy of the data if you ask for one, then delete it, unless the law makes us keep it.</li>
          <li>
            We give the team what it needs to check this. It can audit us once a year with 30 days&apos; notice, at its own
            cost, or at any time after a breach.
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Government requests">
        <p>
          We give a government data only when the law forces us to. We check that the request is valid, challenge it when
          there is a good reason, give the least we can and tell the team first, unless the law stops us.
        </p>
      </LegalSection>

      <LegalSection title="Sending data outside the EU">
        <p>The service runs in the United States. For data under EU, UK or Swiss law:</p>
        <LegalList>
          <li>
            when the team is in the EU and we send data to a company below, we rely on its Data Privacy Framework
            certificate or on the European Commission&apos;s standard contractual clauses (decision 2021/914, module 3);
          </li>
          <li>when we return data to a team outside the EU, module 4 of those clauses is part of this agreement;</li>
          <li>the UK addendum and the changes the Swiss authority asks for apply in the same way.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="US state privacy laws">
        <p>
          For data under these laws we are the team&apos;s service provider or processor. We don&apos;t sell or share it,
          use it outside our work for the team or combine it with other data, except as those laws allow. We tell the team
          if we can&apos;t keep to this.
        </p>
      </LegalSection>

      <LegalSection title="Companies that process data for us" id="companies">
        <LegalTable
          label="Companies that process data for us"
          head={["Company", "What it does", "Where"]}
          rows={[
            ["Vercel Inc.", "Runs the app, and counts visits to the public site", "United States (Virginia)"],
            ["Neon, Inc. (Databricks)", "Database and its backups", "United States (Virginia)"],
            ["Cloudflare, Inc.", "File storage, and the bot check on forms", "United States and worldwide"],
            ["Amazon Web Services", "Sending email", "United States (Virginia)"],
            ["Google LLC", "Signing in with Google, connected mailboxes and calendars, when used", "United States and worldwide"],
            ["OpenStreetMap Foundation", "Finding an address typed into a Location cell", "European Union and United Kingdom"],
          ]}
        />
        <p>
          We email account owners at least 30 days before adding or replacing one. A team can object for a good reason. If
          we can&apos;t solve it, the team can leave and get back what it paid for the time left.
        </p>
        <p>Anthropic and lookup services a team connects with its own key or account work for that team, not for us.</p>
      </LegalSection>

      <LegalSection title="Security measures">
        <LegalList>
          <li>All traffic is encrypted, and so are the database and file storage.</li>
          <li>Mailbox passwords, AI keys and calendar access are encrypted again with a separate key.</li>
          <li>Every team&apos;s rows are kept apart by the database itself (row-level security), not only by the app.</li>
          <li>There are no passwords to steal: people sign in with an email link or Google.</li>
          <li>Only people who need it can reach production, with two-step sign-in.</li>
          <li>Changes are reviewed and tested before release. The code is open for anyone to check.</li>
          <li>The database can be restored to an earlier point in time.</li>
        </LegalList>
      </LegalSection>

      <LegalSection title="Order">
        <p>
          If this agreement and the terms disagree about personal data, this agreement wins. The standard contractual
          clauses win over both.
        </p>
      </LegalSection>
    </>
  );
}
