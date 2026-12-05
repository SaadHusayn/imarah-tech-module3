"use client";

import { BellOff, Check, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useNow } from "@/features/monitoring/cards";
import { useAckAlert, useAlerts } from "@/features/monitoring/queries";
import { errorMessage } from "@/lib/api";
import { duration, formatDateTime } from "@/lib/format";
import type { Alert } from "@/lib/types";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<Alert["kind"], string> = {
  tilt: "Tilt",
  vibration: "Vibration",
  moisture: "Moisture",
  humidity: "Humidity",
  temperature: "Temperature",
};

const UNIT: Record<Alert["kind"], string> = {
  tilt: "°",
  vibration: " g",
  moisture: "",
  humidity: " %",
  temperature: " °C",
};

function num(kind: Alert["kind"], v: number) {
  const d = kind === "vibration" ? 3 : kind === "moisture" ? 0 : kind === "tilt" ? 2 : 1;
  return `${v.toFixed(d)}${UNIT[kind]}`;
}

function AlertRow({ a, now }: { a: Alert; now: number }) {
  const ack = useAckAlert();
  const open = a.resolved_at === null;
  return (
    <Card size="sm" className={cn(open && a.severity === "critical" && "ring-destructive/50 ring-2")}>
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="flex shrink-0 gap-2 sm:w-44 sm:flex-col sm:items-start">
          <Badge
            variant={a.severity === "critical" ? "destructive" : "secondary"}
            className={cn(a.severity === "warning" && "bg-amber-500/15 text-amber-800 dark:text-amber-300")}
          >
            {a.severity === "critical" ? "Critical" : "Warning"}
          </Badge>
          <span className="text-sm font-medium">{KIND_LABEL[a.kind]}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm">{a.message}</p>
          <p className="text-muted-foreground mt-1 text-xs tabular-nums">
            Started {formatDateTime(a.started_at)} · {open ? "open for" : "lasted"}{" "}
            {duration(a.started_at, a.resolved_at, now)} · worst {num(a.kind, a.peak_value)} · now{" "}
            {num(a.kind, a.value)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {open ? (
            a.acknowledged_at ? (
              <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                <Check className="size-3.5" /> Acknowledged
              </span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={ack.isPending}
                onClick={() => ack.mutate(a.id, { onError: (e) => toast.error(errorMessage(e)) })}
              >
                {ack.isPending ? <Loader2 className="animate-spin" /> : <Check />}
                Acknowledge
              </Button>
            )
          ) : (
            <span className="text-muted-foreground text-xs">Resolved {formatDateTime(a.resolved_at)}</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

const TABS = [
  { key: "open", label: "Open" },
  { key: "resolved", label: "Resolved" },
  { key: "all", label: "All" },
] as const;

export function AlertsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("open");
  const { data, isPending } = useAlerts(tab);
  const now = useNow(5000);

  return (
    <>
      <PageHeader
        title="Alerts"
        description="Raised when a reading crosses a threshold; resolved automatically once it has been back to normal for a minute."
        actions={
          <div className="bg-card inline-flex rounded-lg border p-0.5" role="group" aria-label="Filter">
            {TABS.map((t) => (
              <Button
                key={t.key}
                size="sm"
                variant={tab === t.key ? "secondary" : "ghost"}
                aria-pressed={tab === t.key}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </Button>
            ))}
          </div>
        }
      />
      {isPending ? (
        <div className="grid gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState
          icon={BellOff}
          title={tab === "open" ? "No open alerts" : "No alerts"}
          description={tab === "open" ? "All readings are within the thresholds." : undefined}
        />
      ) : (
        <div className="grid gap-3">
          {data.map((a) => (
            <AlertRow key={a.id} a={a} now={now} />
          ))}
        </div>
      )}
    </>
  );
}
