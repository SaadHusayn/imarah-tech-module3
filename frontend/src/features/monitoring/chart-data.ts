import type { HistoryPoint, Weather } from "@/lib/types";

export type Row = {
  t: number; // epoch ms
  roll?: number | null;
  pitch?: number | null;
  tilt?: number | null;
  vib?: number | null;
  moist?: number | null;
  temp?: number | null;
  hum?: number | null;
  pres?: number | null;
  out_temp?: number | null;
  out_hum?: number | null;
  out_pres?: number | null;
  rain?: number | null;
  samples?: number;
};

function lerp(ws: { t: number; v: number | null }[], t: number): number | null {
  if (!ws.length) return null;
  if (t <= ws[0]!.t) return ws[0]!.v;
  for (let i = 1; i < ws.length; i++) {
    const a = ws[i - 1]!;
    const b = ws[i]!;
    if (t <= b.t) {
      if (a.v === null || b.v === null) return a.v ?? b.v;
      return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
    }
  }
  return ws[ws.length - 1]!.v;
}

/** Rain is a per-hour amount: show the value of the hour the time falls in. */
function stepValue(ws: { t: number; v: number | null }[], t: number): number | null {
  let v: number | null = null;
  for (const w of ws) {
    if (w.t > t) break;
    v = w.v;
  }
  return v;
}

/**
 * One row per sensor point, with outdoor weather interpolated onto the same timestamps
 * so one tooltip shows both. A null row is inserted where the device was silent, so
 * the lines break instead of drawing a straight line across the outage.
 */
export function buildRows(
  points: HistoryPoint[],
  weather: Weather[],
  bucketS: number,
  fromMs: number,
  toMs: number,
): Row[] {
  const hourly = weather.filter((w) => new Date(w.ts).getUTCMinutes() === 0);
  const series = (key: keyof Weather) =>
    weather.map((w) => ({ t: new Date(w.ts).getTime(), v: w[key] as number | null }));
  const wT = series("temp_c");
  const wH = series("humidity_pct");
  const wP = series("pressure_hpa");
  const wR = hourly.map((w) => ({ t: new Date(w.ts).getTime(), v: w.rain_mm }));
  const withWeather = (t: number): Partial<Row> => ({
    out_temp: lerp(wT, t),
    out_hum: lerp(wH, t),
    out_pres: lerp(wP, t),
    rain: stepValue(wR, t),
  });

  if (!points.length) {
    // No sensor data in range: still show outdoor weather.
    return weather
      .map((w) => new Date(w.ts).getTime())
      .filter((t) => t >= fromMs && t <= toMs)
      .map((t) => ({ t, ...withWeather(t) }));
  }

  const ts = points.map((p) => new Date(p.ts).getTime());
  const steps = ts
    .slice(1)
    .map((t, i) => t - ts[i]!)
    .sort((a, b) => a - b);
  const typical = bucketS ? bucketS * 1000 : (steps[Math.floor(steps.length / 2)] ?? 10_000);
  const gapMs = Math.max(typical * 3, 60_000);

  const rows: Row[] = [];
  points.forEach((p, i) => {
    const t = ts[i]!;
    if (i > 0 && t - ts[i - 1]! > gapMs) {
      const mid = (t + ts[i - 1]!) / 2;
      rows.push({ t: mid, ...withWeather(mid) });
    }
    rows.push({
      t,
      roll: p.roll_deg,
      pitch: p.pitch_deg,
      tilt: p.tilt_change_deg,
      vib: p.vib_g,
      moist: p.moisture_raw,
      temp: p.temp_c,
      hum: p.humidity_pct,
      pres: p.pressure_hpa,
      samples: p.samples,
      ...withWeather(t),
    });
  });
  return rows;
}
