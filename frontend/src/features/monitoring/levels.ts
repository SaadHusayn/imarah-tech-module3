import type { AlertKind, Reading, Severity, ThresholdRule } from "@/lib/types";

export type Level = "normal" | Severity;

/** Same rule as the backend (app/alerts.py classify), for colouring the live cards. */
export function levelFor(rules: ThresholdRule[] | undefined, kind: AlertKind, value: number | null): Level {
  const rule = rules?.find((r) => r.kind === kind);
  if (!rule || !rule.enabled || value === null) return "normal";
  if (rule.direction === "above") {
    if (value >= rule.critical) return "critical";
    if (value >= rule.warning) return "warning";
  } else {
    if (value <= rule.critical) return "critical";
    if (value <= rule.warning) return "warning";
  }
  return "normal";
}

export function readingValue(kind: AlertKind, r: Reading | null): number | null {
  if (!r) return null;
  switch (kind) {
    case "tilt":
      return r.tilt_change_deg;
    case "vibration":
      return r.vib_g;
    case "moisture":
      return r.moisture_raw;
    case "humidity":
      return r.humidity_pct;
    case "temperature":
      return r.temp_c;
  }
}

export const LEVEL_TEXT: Record<Level, string> = {
  normal: "",
  warning: "text-amber-700 dark:text-amber-400",
  critical: "text-destructive",
};

export const LEVEL_RING: Record<Level, string> = {
  normal: "",
  warning: "ring-amber-500/60",
  critical: "ring-destructive/60",
};
