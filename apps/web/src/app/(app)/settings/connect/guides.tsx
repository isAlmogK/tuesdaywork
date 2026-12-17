"use client";

import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { ConnectionCheck } from "./connection-check";
import { type ConnectorId, connectorHref } from "./connectors";
import { CopyBlock } from "./copy-block";
import { NewTokenForm } from "./new-token-form";
import { needsPublicAddress } from "./public-address";
import * as s from "./snippets";

interface GuideProps { id: ConnectorId; appUrl: string; openedAt: string; all: boolean }

/** Numbered steps: a neutral circled number, the step's title, then its copyable blocks. */
function Steps({ children }: { children: ReactNode }) {
  return <ol className="space-y-6 [counter-reset:step]">{children}</ol>;
}

function Step({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <li className="relative min-w-0 pl-9 [counter-increment:step] before:absolute before:top-0 before:left-0 before:flex before:size-6 before:items-center before:justify-center before:rounded-full before:border before:text-xs before:font-medium before:text-muted-foreground before:tabular-nums before:content-[counter(step)]">
      <p className="min-h-6 pt-px font-medium">{title}</p>
      {children ? <div className="mt-2 space-y-3 text-muted-foreground">{children}</div> : null}
    </li>
  );
}

function InstallLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="inline-flex h-8 items-center rounded-md border px-3 font-medium text-foreground hover:bg-muted">{children}</a>
  );
}

const CHECK_LABEL: Record<ConnectorId, string> = {
  claude: "Claude", "claude-code": "Claude Code", cursor: "Cursor", vscode: "VS Code", codex: "Codex",
  other: "your app", token: "your token",
};

function Check({ id, openedAt }: { id: ConnectorId; openedAt: string }) {
  return (
    <Step title="Check the connection">
      <p>
        {id === "token"
          ? "Use the token once, for example run the tuesday login command above."
          : `Use Tuesday once from ${CHECK_LABEL[id]}, for example ask it to list your boards.`} This page notices the first call.
      </p>
      <ConnectionCheck appLabel={CHECK_LABEL[id]} openedAt={openedAt} />
    </Step>
  );
}

function ClaudeGuide({ appUrl, openedAt }: GuideProps) {
  return (
    <div className="space-y-6">
      {needsPublicAddress(appUrl) ? (
        <p role="note" className="rounded-md border p-3 text-muted-foreground">
          Claude connects from Anthropic&apos;s servers, so Tuesday needs a public HTTPS address. Claude Code, Cursor, VS
          Code and Codex run on your computer and work with this address.
        </p>
      ) : null}
      <Steps>
        <Step title={<>In Claude, open <strong>Customize → Connectors</strong>, click <strong>+ Add</strong>, then <strong>Add custom connector</strong></>} />
        <Step title={<>Name it <strong>Tuesday</strong>, paste this URL and click <strong>Continue</strong></>}>
          <CopyBlock label="Server URL" value={s.mcpUrl(appUrl)} />
        </Step>
        <Step title={<>Keep sign-in on and click <strong>Add</strong>, then <strong>Connect</strong></>}>
          <p>Tuesday opens. Sign in if asked and approve. Claude comes back with Tuesday connected.</p>
        </Step>
        <Check id="claude" openedAt={openedAt} />
      </Steps>
      <p className="text-xs text-muted-foreground">
        One connector works in claude.ai, Claude Desktop and the mobile apps. On Team and Enterprise plans, an owner adds
        it first in Organization settings → Connectors; then each member clicks Connect.
      </p>
    </div>
  );
}

function ClaudeCodeGuide({ appUrl, openedAt, all }: GuideProps) {
  return (
    <div className="space-y-6">
      <Steps>
        <Step title="Add Tuesday to Claude Code for all your projects">
          <CopyBlock label="Add Tuesday to Claude Code" value={s.claudeCodeAddCommand(appUrl)} />
        </Step>
        <Step title="Sign in">
          <p>Run this, or run <code>/mcp</code> in Claude Code, pick <strong>tuesday</strong> and choose Authenticate.</p>
          <CopyBlock label="Sign in from Claude Code" value={s.CLAUDE_CODE_LOGIN} />
        </Step>
        <Check id="claude-code" openedAt={openedAt} />
      </Steps>
      <details className="group rounded-md border p-3">
        {/* A Lucide chevron in place of the browser's triangle marker. */}
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground transition-transform duration-150 group-open:rotate-90" />
          Use Tuesday from the terminal too
        </summary>
        <ol className="mt-3 list-decimal space-y-3 pl-5 text-muted-foreground">
          <li>Create a <Link href={connectorHref("token", all)} className="text-primary underline-offset-4 hover:underline">personal token</Link>. It shows the <code>tuesday login</code> command.</li>
          <li>
            Give Claude Code Tuesday&apos;s skill so it knows the CLI. From a Tuesday checkout:
            <CopyBlock label="Install the Tuesday skill" value={s.SKILL_INSTALL} />
          </li>
        </ol>
      </details>
    </div>
  );
}

function CursorGuide({ appUrl, openedAt }: GuideProps) {
  return (
    <Steps>
      <Step title={<>Click <strong>Add to Cursor</strong></>}>
        <InstallLink href={s.cursorInstallLink(appUrl)}>Add to Cursor</InstallLink>
        <p>Or add this to <code>~/.cursor/mcp.json</code>:</p>
        <CopyBlock label="~/.cursor/mcp.json" value={s.cursorMcpJson(appUrl)} />
      </Step>
      <Step title="Sign in">
        <p>The first time Cursor uses Tuesday, it opens a sign-in page. Sign in and approve.</p>
      </Step>
      <Check id="cursor" openedAt={openedAt} />
    </Steps>
  );
}

function VsCodeGuide({ appUrl, openedAt }: GuideProps) {
  return (
    <Steps>
      <Step title={<>Click <strong>Add to VS Code</strong></>}>
        <InstallLink href={s.vscodeInstallLink(appUrl)}>Add to VS Code</InstallLink>
        <p>Or add this to <code>.vscode/mcp.json</code>:</p>
        <CopyBlock label=".vscode/mcp.json" value={s.vscodeMcpJson(appUrl)} />
      </Step>
      <Step title="Sign in">
        <p>The first time VS Code uses Tuesday, it opens a sign-in page. Sign in and approve.</p>
      </Step>
      <Check id="vscode" openedAt={openedAt} />
    </Steps>
  );
}

function CodexGuide({ appUrl, openedAt }: GuideProps) {
  return (
    <Steps>
      <Step title="Add Tuesday to Codex">
        <CopyBlock label="Add Tuesday to Codex" value={s.codexAddCommand(appUrl)} />
        <p>Or add it to <code>~/.codex/config.toml</code>:</p>
        <CopyBlock label="~/.codex/config.toml" value={s.codexConfigToml(appUrl)} />
      </Step>
      <Step title="Sign in">
        <CopyBlock label="Sign in from Codex" value={s.CODEX_LOGIN} />
      </Step>
      <Check id="codex" openedAt={openedAt} />
    </Steps>
  );
}

function OtherGuide({ appUrl, openedAt, all }: GuideProps) {
  return (
    <Steps>
      <Step title="Give your app this URL">
        <p>Tuesday supports OAuth 2.1 with dynamic client registration, so most apps need only the URL and sign in on first use.</p>
        <CopyBlock label="Server URL" value={s.mcpUrl(appUrl)} />
      </Step>
      <Step title="If your app only takes a header, use a token">
        <p>
          Create a <Link href={connectorHref("token", all)} className="text-primary underline-offset-4 hover:underline">personal token</Link> and
          send it like this:
        </p>
        <CopyBlock label="Header" value={s.BEARER_HEADER} />
      </Step>
      <Check id="other" openedAt={openedAt} />
    </Steps>
  );
}

/** Creates a token in the panel and shows it once, with ready-to-paste setup for the CLI and Claude Code. */
function TokenGuide({ appUrl, openedAt }: GuideProps) {
  const [token, setToken] = useState<string | null>(null);
  return (
    <Steps>
      <Step title="Name a token and create it">
        <p>A token acts as you in this team. Treat it like a password.</p>
        <NewTokenForm onCreated={setToken} />
      </Step>
      <Step title="Copy it into your tool">
        {token ? (
          <div role="region" aria-label="Your new token" className="space-y-3">
            <p className="font-medium text-foreground">Copy it now. You won&apos;t see it again.</p>
            <CopyBlock label="Token" value={token} />
            <CopyBlock label="tuesday CLI" value={s.cliLoginCommand(appUrl, token)} />
            <CopyBlock label="Claude Code" value={s.claudeMcpAddCommand(appUrl, token)} />
            <CopyBlock label=".mcp.json" value={s.claudeCodeMcpJson(appUrl, token)} />
          </div>
        ) : (
          <p>The token and its commands show here once it&apos;s created.</p>
        )}
      </Step>
      <Check id="token" openedAt={openedAt} />
    </Steps>
  );
}

const GUIDES: Record<ConnectorId, (props: GuideProps) => ReactNode> = {
  claude: ClaudeGuide, "claude-code": ClaudeCodeGuide, cursor: CursorGuide, vscode: VsCodeGuide, codex: CodexGuide,
  other: OtherGuide, token: TokenGuide,
};

export function Guide(props: GuideProps) {
  const Body = GUIDES[props.id];
  return <Body {...props} />;
}
