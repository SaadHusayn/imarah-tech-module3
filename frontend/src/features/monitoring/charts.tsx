"use client";

/**
 * Time-series charts. Colors come from the --chart-N tokens (same validated palette as
 * the main app); text uses text tokens. Every chart with ≥ 2 series has a legend, and
 * one tooltip lists all series at the hovered time.
 */
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { Row } from "@/features/monitoring/chart-data";

export const C1 = "var(--chart-1)";
export const C2 = "var(--chart-2)";
export const C3 = "var(--chart-3)";
export const WARN = "#d97706";
export const CRIT = "var(--destructive)";
const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" };

export type SeriesDef = {
  key: keyof Row;
  label: string;
  color: string;
  unit: string;
  digits?: number;
  dashed?: boolean;
  /** draw as a stepped, filled area on the right axis (rain) */
  area?: boolean;
  /** weather series are interpolated, so they may bridge sensor gaps */
  connect?: boolean;
};

export type RefLine = { y: number; label: string; color: string; dashed?: boolean };

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean; area?: boolean }[] }) {
  return (
    <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.dashed ? (
            <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: i.color }} />
          ) : i.area ? (
            <span className="inline-block size-2.5 rounded-sm opacity-60" style={{ background: i.color }} />
          ) : (
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: i.color }} />
          )}
          {i.label}
        </span>
      ))}
    </div>
  );
}

function tickFormatter(spanMs: number) {
  const f =
    spanMs <= 36 * 3600_000
      ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })
      : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
  return (t: number) => f.format(new Date(t));
}

const tipTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/* eslint-disable @typescript-eslint/no-explicit-any -- recharts tooltip payload typing */
function makeTip(series: SeriesDef[], bucketS: number) {
  return function Tip({ active, payload, label }: any) {
    if (!active || !payload?.length) return null;
    const row = payload[0]?.payload as Row;
    const shown = series.filter((s) => row[s.key] !== null && row[s.key] !== undefined);
    if (!shown.length) return null;
    return (
      <div className="bg-popover text-popover-foreground rounded-md border px-2.5 py-1.5 text-xs shadow-md">
        <p className="mb-1 font-medium">{tipTime.format(new Date(Number(label)))}</p>
        {shown.map((s) => (
          <p key={String(s.key)} className="flex items-center gap-2">
            <span className="inline-block size-2 rounded-sm" style={{ background: s.color }} />
            <span className="text-muted-foreground">{s.label}</span>
            <span className="ml-auto pl-3 tabular-nums">
              {Number(row[s.key]).toFixed(s.digits ?? 1)}
              {s.unit}
            </span>
          </p>
        ))}
        {bucketS > 0 && row.samples ? (
          <p className="text-muted-foreground mt-1">
            {bucketS >= 3600 ? `${bucketS / 3600} h` : `${bucketS / 60} min`} average · {row.samples} readings
          </p>
        ) : null}
      </div>
    );
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

type Props = {
  rows: Row[];
  series: SeriesDef[];
  fromMs: number;
  toMs: number;
  bucketS: number;
  refs?: RefLine[];
  height?: number;
  yDomain?: [number | string, number | string];
  rightUnit?: string;
};

export function TimeChart({ rows, series, fromMs, toMs, bucketS, refs = [], height = 200, yDomain, rightUnit }: Props) {
  const hasRight = series.some((s) => s.area);
  const left = series.filter((s) => !s.area);
  const hasData = rows.some((r) => left.some((s) => r[s.key] !== null && r[s.key] !== undefined));

  return (
    <div className="grid gap-2">
      <Legend
        items={[
          ...series.map((s) => ({ label: s.label, color: s.color, dashed: s.dashed, area: s.area })),
          ...refs.map((r) => ({ label: r.label, color: r.color, dashed: true })),
        ]}
      />
      <div style={{ height }} className="relative">
        {!hasData ? (
          <p className="text-muted-foreground absolute inset-0 z-10 flex items-center justify-center text-sm">
            No readings in this period
          </p>
        ) : null}
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 6, right: hasRight ? 0 : 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={[fromMs, toMs]}
              tickFormatter={tickFormatter(toMs - fromMs)}
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              minTickGap={40}
            />
            <YAxis
              yAxisId="l"
              domain={yDomain ?? ["auto", "auto"]}
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              width={48}
              allowDecimals
            />
            {hasRight ? (
              <YAxis
                yAxisId="r"
                orientation="right"
                domain={[0, (max: number) => Math.max(1, Math.ceil(max))]}
                tick={AXIS}
                tickLine={false}
                axisLine={false}
                width={36}
                unit={rightUnit}
              />
            ) : null}
            <Tooltip
              cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
              content={makeTip(series, bucketS)}
              isAnimationActive={false}
            />
            {refs.map((r) => (
              <ReferenceLine
                key={r.label}
                yAxisId="l"
                y={r.y}
                stroke={r.color}
                strokeDasharray="5 4"
                strokeWidth={1.25}
                ifOverflow="extendDomain"
              />
            ))}
            {series.map((s) =>
              s.area ? (
                <Area
                  key={String(s.key)}
                  yAxisId="r"
                  dataKey={s.key}
                  name={s.label}
                  type="stepAfter"
                  stroke={s.color}
                  fill={s.color}
                  fillOpacity={0.25}
                  strokeWidth={1}
                  connectNulls
                  isAnimationActive={false}
                  activeDot={false}
                />
              ) : (
                <Line
                  key={String(s.key)}
                  yAxisId="l"
                  dataKey={s.key}
                  name={s.label}
                  type="monotone"
                  stroke={s.color}
                  strokeWidth={s.dashed ? 1.5 : 2}
                  strokeDasharray={s.dashed ? "4 4" : undefined}
                  dot={false}
                  connectNulls={!!s.connect}
                  isAnimationActive={false}
                  activeDot={{ r: 3.5, stroke: "var(--card)", strokeWidth: 2 }}
                />
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
