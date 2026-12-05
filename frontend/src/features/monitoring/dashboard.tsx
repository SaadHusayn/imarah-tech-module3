"use client";

import { Activity, CloudSun, Droplets, Gauge, MoveDiagonal, Radio, Thermometer, Waves } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { DeviceStatus, MetricCard, OpenAlertsStrip } from "@/features/monitoring/cards";
import { buildRows } from "@/features/monitoring/chart-data";
import { C1, C2, C3, CRIT, TimeChart, WARN, type RefLine } from "@/features/monitoring/charts";
import { levelFor, readingValue } from "@/features/monitoring/levels";
import {
  RANGES,
  useAlerts,
  useHistory,
  useLatest,
  useThresholds,
  useWeatherHistory,
  useWeatherLatest,
  type RangeKey,
} from "@/features/monitoring/queries";
import { fmt, timeAgo, weatherLabel } from "@/lib/format";
import type { AlertKind, ThresholdRule } from "@/lib/types";
import { cn } from "@/lib/utils";

function thresholdRefs(rules: ThresholdRule[] | undefined, kind: AlertKind): RefLine[] {
  const r = rules?.find((x) => x.kind === kind);
  if (!r || !r.enabled) return [];
  return [
    { y: r.warning, label: `Warning (${r.warning}${r.unit})`, color: WARN },
    { y: r.critical, label: `Critical (${r.critical}${r.unit})`, color: CRIT },
  ];
}

function RangePicker({ value, onChange }: { value: RangeKey; onChange: (r: RangeKey) => void }) {
  return (
    <div className="bg-card inline-flex rounded-lg border p-0.5" role="group" aria-label="Time range">
      {(Object.keys(RANGES) as RangeKey[]).map((k) => (
        <Button
          key={k}
          size="sm"
          variant={k === value ? "secondary" : "ghost"}
          aria-pressed={k === value}
          className={cn("px-2.5", k === value && "font-semibold")}
          onClick={() => onChange(k)}
        >
          {RANGES[k].label}
        </Button>
      ))}
    </div>
  );
}

function ChartCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function Dashboard() {
  const [range, setRange] = useState<RangeKey>("live");
  const latest = useLatest();
  const history = useHistory(range);
  const weatherNow = useWeatherLatest();
  const weatherHist = useWeatherHistory(range);
  const { data: rules } = useThresholds();
  const { data: openAlerts = [] } = useAlerts("open");

  const h = history.data;
  const fromMs = h ? new Date(h.from_ts).getTime() : 0;
  const toMs = h ? new Date(h.to_ts).getTime() : 0;
  const rows = useMemo(
    () => (h ? buildRows(h.points, weatherHist.data?.points ?? [], h.bucket_s, fromMs, toMs) : []),
    [h, weatherHist.data, fromMs, toMs],
  );

  if (latest.isPending) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      </div>
    );
  }
  if (latest.isError || !latest.data) {
    return <EmptyState icon={Radio} title="Can't load the sensor node" description={latest.error?.message} />;
  }

  const { device, reading: r } = latest.data;
  const level = (k: AlertKind) => levelFor(rules, k, readingValue(k, r));
  const hasBaseline = device.baseline_roll_deg !== null;
  const w = weatherNow.data;
  const commonChart = { rows, fromMs, toMs, bucketS: h?.bucket_s ?? 0 };

  return (
    <>
      <PageHeader
        title="Building monitoring"
        description={`${device.name}${device.location ? ` · ${device.location}` : ""}`}
        actions={<DeviceStatus device={device} />}
      />

      <OpenAlertsStrip alerts={openAlerts} />

      {!r ? (
        <EmptyState
          icon={Radio}
          title="No readings yet"
          description="Power on the ESP32 sensor node. Readings appear here a few seconds after it connects to WiFi."
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard
            icon={MoveDiagonal}
            label={hasBaseline ? "Tilt change from baseline" : "Tilt"}
            value={hasBaseline ? fmt(r.tilt_change_deg, 2) : `${fmt(r.roll_deg)} / ${fmt(r.pitch_deg)}`}
            unit="°"
            level={level("tilt")}
            sub={
              hasBaseline ? (
                <>
                  Roll {fmt(r.roll_deg, 2)}° · Pitch {fmt(r.pitch_deg, 2)}°
                </>
              ) : (
                <>
                  Roll / pitch.{" "}
                  <Link href="/settings#baseline" className="text-primary underline-offset-4 hover:underline">
                    Set a baseline
                  </Link>{" "}
                  to track change.
                </>
              )
            }
          />
          <MetricCard
            icon={Activity}
            label="Vibration"
            value={fmt(r.vib_g, 3)}
            unit="g"
            level={level("vibration")}
            sub="Biggest shake since last reading (0 = still)"
          />
          <MetricCard
            icon={Droplets}
            label="Wall moisture (raw)"
            value={r.moisture_raw === null ? "—" : String(r.moisture_raw)}
            level={level("moisture")}
            sub="0–4095 · lower = wetter"
          />
          <MetricCard
            icon={Thermometer}
            label="Indoor temperature"
            value={fmt(r.temp_c)}
            unit="°C"
            level={level("temperature")}
            sub={w ? `Outdoor ${fmt(w.temp_c)} °C` : "BME280"}
          />
          <MetricCard
            icon={Waves}
            label="Indoor humidity"
            value={fmt(r.humidity_pct, 0)}
            unit="%"
            level={level("humidity")}
            sub={w ? `Outdoor ${fmt(w.humidity_pct, 0)} %` : "BME280"}
          />
          <MetricCard
            icon={Gauge}
            label="Air pressure"
            value={fmt(r.pressure_hpa)}
            unit="hPa"
            sub={w ? `Outdoor (surface) ${fmt(w.pressure_hpa)} hPa` : "BME280"}
          />
          <MetricCard
            icon={CloudSun}
            label="Outdoor · Karachi"
            value={w ? fmt(w.temp_c) : "—"}
            unit="°C"
            sub={
              w ? (
                <>
                  {weatherLabel(w.weather_code)} · rain {fmt(w.rain_mm)} mm · wind {fmt(w.wind_kmh, 0)} km/h
                </>
              ) : (
                "Open-Meteo not reached yet"
              )
            }
          />
          <MetricCard
            icon={Radio}
            label="Sensor node"
            value={r.rssi_dbm === null ? "—" : String(r.rssi_dbm)}
            unit="dBm"
            sub={
              <>
                WiFi signal · fw {device.fw_version ?? "?"} · {timeAgo(r.ts)}
              </>
            }
          />
        </div>
      )}

      <div className="mt-8 mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold">History</h2>
          <p className="text-muted-foreground text-sm">
            {range === "live"
              ? "Last 5 minutes, every reading, updating live."
              : h && h.bucket_s > 0
                ? `Averaged over ${h.bucket_s >= 3600 ? `${h.bucket_s / 3600} h` : `${h.bucket_s / 60} min`} windows (vibration shows the peak).`
                : "Every reading."}{" "}
            Outdoor values from Open-Meteo.
          </p>
        </div>
        <RangePicker value={range} onChange={setRange} />
      </div>

      {!h ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      ) : (
        <div
          className={cn("grid gap-4 lg:grid-cols-2", history.isFetching && history.isPlaceholderData && "opacity-60")}
        >
          <ChartCard
            title="Tilt"
            description={hasBaseline ? "Dashed lines: baseline position" : "Roll and pitch angle of the sensor"}
          >
            <TimeChart
              {...commonChart}
              series={[
                { key: "roll", label: "Roll", color: C1, unit: "°", digits: 2 },
                { key: "pitch", label: "Pitch", color: C2, unit: "°", digits: 2 },
              ]}
              refs={
                hasBaseline
                  ? [
                      { y: device.baseline_roll_deg!, label: "Roll baseline", color: C1 },
                      { y: device.baseline_pitch_deg!, label: "Pitch baseline", color: C2 },
                    ]
                  : []
              }
            />
          </ChartCard>
          <ChartCard title="Vibration" description="Biggest shake in each reading window">
            <TimeChart
              {...commonChart}
              series={[{ key: "vib", label: "Vibration", color: C1, unit: " g", digits: 3 }]}
              refs={thresholdRefs(rules, "vibration")}
              yDomain={[0, "auto"]}
            />
          </ChartCard>
          <ChartCard
            title="Wall moisture vs rain"
            description="Raw sensor value (lower = wetter) and outdoor rain per hour"
          >
            <TimeChart
              {...commonChart}
              series={[
                { key: "moist", label: "Moisture (raw)", color: C1, unit: "", digits: 0 },
                { key: "rain", label: "Rain (mm/h)", color: C3, unit: " mm", area: true, connect: true },
              ]}
              refs={thresholdRefs(rules, "moisture")}
              rightUnit=""
            />
          </ChartCard>
          <ChartCard title="Temperature" description="Indoor sensor vs outdoor">
            <TimeChart
              {...commonChart}
              series={[
                { key: "temp", label: "Indoor", color: C1, unit: " °C" },
                { key: "out_temp", label: "Outdoor", color: C2, unit: " °C", dashed: true, connect: true },
              ]}
            />
          </ChartCard>
          <ChartCard title="Humidity" description="Indoor sensor vs outdoor">
            <TimeChart
              {...commonChart}
              series={[
                { key: "hum", label: "Indoor", color: C1, unit: " %", digits: 0 },
                { key: "out_hum", label: "Outdoor", color: C2, unit: " %", digits: 0, dashed: true, connect: true },
              ]}
            />
          </ChartCard>
          <ChartCard title="Air pressure" description="Indoor sensor vs outdoor surface pressure">
            <TimeChart
              {...commonChart}
              series={[
                { key: "pres", label: "Indoor", color: C1, unit: " hPa" },
                { key: "out_pres", label: "Outdoor", color: C2, unit: " hPa", dashed: true, connect: true },
              ]}
            />
          </ChartCard>
        </div>
      )}
    </>
  );
}
