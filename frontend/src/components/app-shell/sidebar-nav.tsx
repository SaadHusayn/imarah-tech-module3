"use client";

import { ArrowUpRight, Bell, LayoutDashboard, Settings, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useAlerts } from "@/features/monitoring/queries";
import { cn } from "@/lib/utils";

const MAIN_SITE_URL = process.env.NEXT_PUBLIC_MAIN_SITE_URL ?? "http://localhost:3000";

type NavItem = { href: string; label: string; icon: LucideIcon; badge?: "alerts" };

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/alerts", label: "Alerts", icon: Bell, badge: "alerts" },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function Brand() {
  return (
    <Link href="/dashboard" className="flex min-w-0 items-center gap-2 px-2">
      <Image src="/icons/icon-192.png" alt="" width={28} height={28} className="rounded" />
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-semibold">Imarah.Tech</p>
        <p className="text-muted-foreground truncate text-xs">Building monitoring</p>
      </div>
    </Link>
  );
}

function AlertCount() {
  const { data } = useAlerts("open");
  const n = data?.length ?? 0;
  if (!n) return null;
  const critical = data?.some((a) => a.severity === "critical");
  return (
    <span
      className={cn(
        "ml-auto rounded-full px-1.5 py-0.5 text-[11px] leading-none font-semibold tabular-nums",
        critical ? "bg-destructive text-white" : "bg-amber-500 text-amber-950",
      )}
      aria-label={`${n} open alerts`}
    >
      {n}
    </span>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-0.5" aria-label="Main">
      {NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition-colors",
              active
                ? "bg-accent text-accent-foreground font-medium"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            <item.icon className="size-4 shrink-0" />
            {item.label}
            {item.badge === "alerts" ? <AlertCount /> : null}
          </Link>
        );
      })}
      <div className="mt-auto border-t pt-3">
        <a
          href={MAIN_SITE_URL}
          className="text-muted-foreground hover:bg-accent/60 hover:text-foreground flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition-colors"
        >
          <ArrowUpRight className="size-4 shrink-0" />
          Imarah.Tech home
        </a>
      </div>
    </nav>
  );
}
