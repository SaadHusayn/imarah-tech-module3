"use client";

import { type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Card, CardContent } from "@/components/ui/card";
import { useLiveConnected } from "@/features/monitoring/live";
import { LEVEL_RING, LEVEL_TEXT, type Level } from "@/features/monitoring/levels";
import { timeAgo } from "@/lib/format";
import type { Alert, Device } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Re-renders every `ms` so "x s ago" labels stay current. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

const LEVEL_LABEL: Record<Level, string> = { normal: "", warning: "Warning", critical: "Critical" };

export function MetricCard({
  icon: Icon,
  label,
  value,
  unit,
  sub,
  level = "normal",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  unit?: string;
  sub?: React.ReactNode;
  level?: Level;
}) {
  return (
    <Card size="sm" className={cn("h-full", level !== "normal" && "ring-2", LEVEL_RING[level])}>
      <CardContent className="flex h-full flex-col gap-1">
        <div className="text-muted-foreground flex items-center gap-2 text-xs">
          <Icon className="size-4" />
          <span className="truncate">{label}</span>
          {level !== "normal" ? (
            <span className={cn("ml-auto font-semibold", LEVEL_TEXT[level])}>{LEVEL_LABEL[level]}</span>
          ) : null}
        </div>
        <p className={cn("text-2xl font-semibold tabular-nums sm:text-3xl", LEVEL_TEXT[level])}>
          {value}
          {unit && value !== "—" ? (
            <span className="text-muted-foreground ml-1 text-base font-normal">{unit}</span>
          ) : null}
        </p>
        {sub ? <div className="text-muted-foreground mt-auto text-xs">{sub}</div> : null}
      </CardContent>
    </Card>
  );
}

export function DeviceStatus({ device }: { device: Device }) {
  const now = useNow();
  const live = useLiveConnected();
  // Recompute online locally so the badge flips even between polls.
  const online =
    device.last_seen_at !== null && (now - new Date(device.last_seen_at).getTime()) / 1000 <= device.offline_after_s;
  return (
    <div className="bg-card flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm">
      <span className="relative flex size-2.5">
        {online ? (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500 opacity-60" />
        ) : null}
        <span
          className={cn(
            "relative inline-flex size-2.5 rounded-full",
            online ? "bg-emerald-500" : "bg-muted-foreground/50",
          )}
        />
      </span>
      <span className="font-medium">{online ? "Online" : "Offline"}</span>
      <span className="text-muted-foreground tabular-nums">· last reading {timeAgo(device.last_seen_at, now)}</span>
      <span
        className={cn(
          "ml-1 rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase",
          live ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
        )}
        title={
          live
            ? "Readings are pushed to this page the moment they arrive"
            : "Live updates reconnecting; polling every 5 s"
        }
      >
        {live ? "Live" : "Polling"}
      </span>
    </div>
  );
}

export function OpenAlertsStrip({ alerts }: { alerts: Alert[] }) {
  if (!alerts.length) return null;
  const critical = alerts.some((a) => a.severity === "critical");
  return (
    <div
      role="status"
      className={cn(
        "mb-6 flex flex-col gap-1 rounded-xl border px-4 py-3 text-sm sm:flex-row sm:items-center sm:gap-4",
        critical ? "border-destructive/40 bg-destructive/10" : "border-amber-500/40 bg-amber-500/10",
      )}
    >
      <p className={cn("font-semibold", critical ? "text-destructive" : "text-amber-800 dark:text-amber-300")}>
        {alerts.length} open alert{alerts.length > 1 ? "s" : ""}
      </p>
      <p className="min-w-0 flex-1 truncate">{alerts.map((a) => a.message).join(" · ")}</p>
      <Link href="/alerts" className="text-primary shrink-0 font-medium underline-offset-4 hover:underline">
        View alerts
      </Link>
    </div>
  );
}
