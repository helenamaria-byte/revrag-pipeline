"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { VerifiedToggle } from "./VerifiedToggle";
import { Icon } from "./icons";
import { startTour } from "./Tour";

type NavLink = { href: string; label: string; icon: string; external?: boolean; tour?: string };

const MENU: NavLink[] = [
  { href: "/", label: "Dashboard", icon: "dashboard" },
  { href: "/companies", label: "Companies", icon: "companies", tour: "nav-companies" },
  { href: "/shortlist", label: "Shortlist", icon: "star", tour: "nav-shortlist" },
  { href: "/rejected", label: "Below threshold", icon: "x" },
  { href: "/pipeline", label: "Pipeline", icon: "pipeline", tour: "nav-pipeline" },
  { href: "/alerts", label: "Alerts", icon: "bell" },
  { href: "/icp", label: "ICP", icon: "target" },
];

const GENERAL: NavLink[] = [
  { href: "/methodology", label: "Methodology", icon: "book", tour: "nav-methodology" },
  { href: "/pitch", label: "Pitch kit", icon: "pitch" },
  { href: "/jtbd", label: "Job to be done", icon: "bulb" },
];

const EXPORTS: NavLink[] = [
  { href: "/api/export?kind=research", label: "Research export", icon: "download", external: true },
  { href: "/api/export?kind=crm", label: "CRM export (approved)", icon: "download", external: true },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavItem({ item, pathname, onClick }: { item: NavLink; pathname: string; onClick?: () => void }) {
  const active = !item.external && isActive(pathname, item.href);
  const cls = `group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${
    active ? "bg-brand-50 font-semibold text-brand-800" : "font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-900"
  }`;
  const inner = (
    <>
      {active && <span className="absolute -left-4 top-1.5 bottom-1.5 w-1 rounded-r-full bg-brand-700" />}
      <Icon name={item.icon} className={`h-[18px] w-[18px] ${active ? "text-brand-700" : "text-gray-400 group-hover:text-gray-600"}`} />
      {item.label}
    </>
  );
  if (item.external) {
    return (
      <a href={item.href} className={cls} title={item.label} onClick={onClick} data-tour={item.tour}>
        {inner}
      </a>
    );
  }
  return (
    <Link href={item.href} className={cls} onClick={onClick} data-tour={item.tour}>
      {inner}
    </Link>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-1">
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-800 text-sm font-bold text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
          <path d="M5 7h14l-5 6v5l-4 2v-7z" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-semibold text-gray-900">Pipeline-in-a-Box</span>
        <span className="block text-xs text-gray-400">RevRag</span>
      </span>
    </Link>
  );
}

function NavSections({ pathname, onClick }: { pathname: string; onClick?: () => void }) {
  return (
    <>
      <div className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Menu</div>
      <nav className="space-y-0.5">
        {MENU.map((l) => (
          <NavItem key={l.href} item={l} pathname={pathname} onClick={onClick} />
        ))}
      </nav>
      <div className="px-3 pb-2 pt-6 text-[11px] font-semibold uppercase tracking-wider text-gray-400">General</div>
      <nav className="space-y-0.5">
        {GENERAL.map((l) => (
          <NavItem key={l.href} item={l} pathname={pathname} onClick={onClick} />
        ))}
        <div data-tour="exports" className="space-y-0.5">
          {EXPORTS.map((l) => (
            <NavItem key={l.href} item={l} pathname={pathname} onClick={onClick} />
          ))}
        </div>
      </nav>
    </>
  );
}

/** Starts (or restarts) the guided tour. */
function TourButton({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      data-tour="tour-button"
      onClick={() => {
        onClick?.();
        startTour();
      }}
      className="flex w-full items-center gap-3 rounded-xl border border-dashed border-brand-200 bg-brand-50/50 px-3 py-2 text-sm font-medium text-brand-800 transition hover:border-brand-300 hover:bg-brand-50"
    >
      <Icon name="compass" className="h-[18px] w-[18px] text-brand-700" />
      Take the tour
    </button>
  );
}

/** Renders its children everywhere except the login page (chat launcher, tour). */
export function AppOverlays({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  if (pathname.startsWith("/login")) return null;
  return <>{children}</>;
}

/** Fixed left sidebar (md and up). */
export function Sidebar() {
  const pathname = usePathname() ?? "/";
  if (pathname.startsWith("/login")) return null;
  return (
    <aside data-tour="sidebar" className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-gray-200/70 bg-white px-4 py-6 md:flex">
      <Brand />
      <div className="mt-8 flex-1 overflow-y-auto">
        <NavSections pathname={pathname} />
        <div className="mt-6">
          <TourButton />
        </div>
      </div>
      <div className="mt-4 rounded-2xl bg-brand-800 p-4 text-white">
        <div className="text-sm font-semibold">Human in the loop</div>
        <p className="mt-1 text-xs text-brand-100">Every draft needs review. Nothing is sent automatically.</p>
      </div>
    </aside>
  );
}

/** Top bar inside the content area: page search plus the mobile menu. */
export function TopBar() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const onCompanies = pathname === "/companies";
  const q = onCompanies ? (params?.get("q") ?? "") : "";
  const [draft, setDraft] = useState("");
  if (pathname.startsWith("/login")) return null;

  function onChange(v: string) {
    if (onCompanies) {
      const sp = new URLSearchParams(params?.toString() ?? "");
      if (v) sp.set("q", v);
      else sp.delete("q");
      router.replace(`/companies${sp.toString() ? `?${sp}` : ""}`, { scroll: false });
    } else {
      setDraft(v);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!onCompanies) router.push(`/companies${draft.trim() ? `?q=${encodeURIComponent(draft.trim())}` : ""}`);
  }

  return (
    <header className="sticky top-0 z-20 bg-app/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1400px] items-center gap-3 px-4 py-4 md:px-8">
        <button
          type="button"
          className="flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-700 md:hidden"
          onClick={() => setOpen((o) => !o)}
          aria-label="Menu"
          aria-expanded={open}
          data-tour="menu-button"
        >
          <Icon name="menu" className="h-5 w-5" />
        </button>
        <span className="text-sm font-semibold text-gray-900 md:hidden">Pipeline-in-a-Box</span>
        <form onSubmit={submit} className="ml-auto flex w-full max-w-md items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2 shadow-xs md:ml-0">
          <Icon name="search" className="h-4 w-4 text-gray-400" />
          <input
            className="w-full bg-transparent text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none"
            placeholder={onCompanies ? "Search companies…" : "Search companies (Enter)…"}
            value={onCompanies ? q : draft}
            onChange={(e) => onChange(e.target.value)}
          />
        </form>
        <VerifiedToggle />
      </div>
      {open && (
        <div className="border-y border-gray-200 bg-white px-4 py-4 md:hidden">
          <NavSections pathname={pathname} onClick={() => setOpen(false)} />
          <div className="mt-6">
            <TourButton onClick={() => setOpen(false)} />
          </div>
        </div>
      )}
    </header>
  );
}

/** Back-compat: the old single top nav. */
export function Nav() {
  return <TopBar />;
}
