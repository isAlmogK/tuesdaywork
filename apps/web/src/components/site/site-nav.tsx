"use client";

import { MenuIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { CompareMenu } from "./compare-menu";
import { NAV, VS_LINKS } from "./content";
import { TrialLink } from "./trial-link";
import { Logo } from "./logo";
import { Container } from "./section";

const focus = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const navLink = cn("inline-flex h-11 items-center rounded-md px-2 text-[0.9375rem] whitespace-nowrap text-muted-foreground xl:px-3 transition-colors duration-150 hover:text-foreground", focus);

/**
 * The site's top bar. Below 1024px the anchors fold into a Menu disclosure (no library: a button and a panel); from
 * 768px Sign in and Join stay in the bar beside Menu (the anchors, Sign in and Join don't fit one row at 768px). Off
 * the landing page (a /vs page) the section anchors point back at the landing page's sections.
 */
export function SiteNav() {
  const [open, setOpen] = useState(false);
  const home = usePathname() === "/";
  const anchor = (href: string) => (home ? href : `/${href}`);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <Container className="flex h-16 items-center gap-2">
        <Link href="/" aria-label={NAV.home} className={cn("-ml-1 inline-flex h-11 items-center rounded-md px-1", focus)}>
          <Logo />
        </Link>
        <nav aria-label={NAV.label} className="ml-6 hidden lg:block">
          <ul className="flex items-center">
            {NAV.links.map((l) => <li key={l.href}><a href={anchor(l.href)} className={navLink}>{l.label}</a></li>)}
            <li><Link href={NAV.caseStudy.href} className={navLink}>{NAV.caseStudy.label}</Link></li>
            <li><CompareMenu /></li>
            <li><Link href={NAV.contact.href} className={navLink}>{NAV.contact.label}</Link></li>
          </ul>
        </nav>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          {/* Not at 1024 to 1279px, where the row is full, nor beside Menu, which has it. */}
          <a href={NAV.github.href} {...newTab(NAV.github.href)} className={cn(navLink, "hidden xl:inline-flex")}>{NAV.github.label}</a>
          <Link href="/sign-in" className={navLink}>{NAV.signIn}</Link>
          <TrialLink source="nav" variant="outline" className="px-4 text-[0.9375rem]" />
        </div>
        <button
          type="button" aria-expanded={open} aria-controls="site-menu" onClick={() => setOpen((o) => !o)}
          className={cn("inline-flex h-11 items-center gap-2 rounded-md px-3 text-[0.9375rem] font-medium max-md:ml-auto lg:hidden", focus)}
        >
          {open ? <XIcon className="size-4" aria-hidden /> : <MenuIcon className="size-4" aria-hidden />}
          {NAV.menu}
        </button>
      </Container>
      <div id="site-menu" hidden={!open} className="border-t lg:hidden">
        <Container className="py-3">
          <nav aria-label={NAV.label}>
            <ul className="divide-y">
              {NAV.links.map((l) => (
                <li key={l.href}>
                  <a href={anchor(l.href)} onClick={() => setOpen(false)} className={cn("flex h-12 items-center rounded-md text-base", focus)}>{l.label}</a>
                </li>
              ))}
              <li>
                <Link href={NAV.caseStudy.href} onClick={() => setOpen(false)} className={cn("flex h-12 items-center rounded-md text-base", focus)}>{NAV.caseStudy.label}</Link>
              </li>
              {VS_LINKS.map((v) => (
                <li key={v.slug}>
                  <Link href={`/vs/${v.slug}`} onClick={() => setOpen(false)} className={cn("flex h-12 items-center rounded-md text-base", focus)}>{v.label}</Link>
                </li>
              ))}
              <li>
                <Link href={NAV.contact.href} onClick={() => setOpen(false)} className={cn("flex h-12 items-center rounded-md text-base", focus)}>{NAV.contact.label}</Link>
              </li>
              <li>
                <a href={NAV.github.href} {...newTab(NAV.github.href)} className={cn("flex h-12 items-center rounded-md text-base", focus)}>{NAV.github.label}</a>
              </li>
              <li className="md:hidden"><Link href="/sign-in" className={cn("flex h-12 items-center rounded-md text-base", focus)}>{NAV.signIn}</Link></li>
            </ul>
          </nav>
          <TrialLink source="menu" onNavigate={() => setOpen(false)} className="mt-3 mb-1 w-full md:hidden" />
        </Container>
      </div>
    </header>
  );
}
