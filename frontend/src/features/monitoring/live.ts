"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import type { History, HistoryPoint, Latest } from "@/lib/types";

/** Window of the "Live" chart range; must match RANGES.live in queries.ts. */
export const LIVE_WINDOW_MS = 5 * 60_000;

// ---- connection state, readable from any component ----
let connected = false;
const listeners = new Set<() => void>();
function setConnected(v: boolean) {
  if (v === connected) return;
  connected = v;
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function useLiveConnected() {
  return useSyncExternalStore(
    subscribe,
    () => connected,
    () => false,
  );
}

function toPoint(l: Latest): HistoryPoint | null {
  const r = l.reading;
  if (!r) return null;
  return {
    ts: r.ts,
    roll_deg: r.roll_deg,
    pitch_deg: r.pitch_deg,
    tilt_change_deg: r.tilt_change_deg,
    vib_g: r.vib_g,
    moisture_raw: r.moisture_raw,
    temp_c: r.temp_c,
    humidity_pct: r.humidity_pct,
    pressure_hpa: r.pressure_hpa,
    samples: 1,
  };
}

/**
 * Opens one Server-Sent Events connection (/api/stream) and writes every pushed reading
 * straight into the React Query cache, so cards and the Live chart update the moment the
 * sensor node posts. The browser reconnects by itself; after a reconnect the caches are
 * refetched to fill anything missed while disconnected.
 */
export function useLiveStream(deviceId: string) {
  const qc = useQueryClient();

  useEffect(() => {
    let es: EventSource | null = null;
    let wasDown = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const open = () => {
      es = new EventSource("/api/stream");
      es.onopen = () => {
        setConnected(true);
        if (wasDown) {
          void qc.invalidateQueries({ queryKey: ["latest"] });
          void qc.invalidateQueries({ queryKey: ["history"] });
          void qc.invalidateQueries({ queryKey: ["alerts"] });
        }
        wasDown = false;
      };
      es.onerror = () => {
        setConnected(false);
        wasDown = true;
        // EventSource retries by itself, except after an HTTP error (e.g. 401) where it gives up.
        if (es?.readyState === EventSource.CLOSED) {
          es.close();
          retryTimer = setTimeout(open, 5000);
        }
      };
      es.addEventListener("reading", (e) => {
        const latest = JSON.parse((e as MessageEvent<string>).data) as Latest;
        if (latest.device.id !== deviceId) return;
        qc.setQueryData(["latest", deviceId], latest);
        const point = toPoint(latest);
        if (!point) return;
        qc.setQueryData<History>(["history", deviceId, "live"], (old) => {
          if (!old) return old;
          const to = new Date(point.ts).getTime();
          const from = to - LIVE_WINDOW_MS;
          return {
            ...old,
            from_ts: new Date(from).toISOString(),
            to_ts: point.ts,
            points: [...old.points.filter((p) => new Date(p.ts).getTime() >= from), point],
          };
        });
      });
      es.addEventListener("alerts", () => {
        void qc.invalidateQueries({ queryKey: ["alerts"] });
      });
    };

    open();
    return () => {
      clearTimeout(retryTimer);
      es?.close();
      setConnected(false);
    };
  }, [qc, deviceId]);
}
