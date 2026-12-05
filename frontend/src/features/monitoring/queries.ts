"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { Alert, Device, History, Latest, ThresholdRule, User, Weather } from "@/lib/types";

export const DEVICE_ID = process.env.NEXT_PUBLIC_DEVICE_ID ?? "node-1";

export const RANGES = {
  "1h": { label: "1 h", ms: 3600_000, refetch: 10_000 },
  "6h": { label: "6 h", ms: 6 * 3600_000, refetch: 30_000 },
  "24h": { label: "24 h", ms: 24 * 3600_000, refetch: 60_000 },
  "7d": { label: "7 d", ms: 7 * 86400_000, refetch: 300_000 },
  "30d": { label: "30 d", ms: 30 * 86400_000, refetch: 600_000 },
} as const;
export type RangeKey = keyof typeof RANGES;

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: () => api<User>("/api/auth/me"), staleTime: Infinity });
}

/** Live cards: the device sends every ~10 s, so polling every 5 s looks live. */
export function useLatest() {
  return useQuery({
    queryKey: ["latest", DEVICE_ID],
    queryFn: () => api<Latest>(`/api/readings/latest?device_id=${DEVICE_ID}`),
    refetchInterval: 5_000,
    refetchIntervalInBackground: false,
  });
}

export function useHistory(range: RangeKey) {
  const r = RANGES[range];
  return useQuery({
    queryKey: ["history", DEVICE_ID, range],
    queryFn: () => {
      const to = new Date();
      const from = new Date(to.getTime() - r.ms);
      const q = new URLSearchParams({ device_id: DEVICE_ID, from: from.toISOString(), to: to.toISOString() });
      return api<History>(`/api/readings?${q}`);
    },
    refetchInterval: r.refetch,
    placeholderData: keepPreviousData,
  });
}

export function useWeatherLatest() {
  return useQuery({
    queryKey: ["weather", "latest"],
    queryFn: () => api<Weather | null>("/api/weather/latest"),
    refetchInterval: 300_000,
  });
}

export function useWeatherHistory(range: RangeKey) {
  const r = RANGES[range];
  return useQuery({
    queryKey: ["weather", "history", range],
    queryFn: () => {
      const to = new Date();
      const from = new Date(to.getTime() - r.ms - 3600_000); // one extra hour so the line starts at the edge
      const q = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
      return api<{ points: Weather[] }>(`/api/weather?${q}`);
    },
    refetchInterval: 300_000,
    placeholderData: keepPreviousData,
  });
}

export function useAlerts(state: "open" | "resolved" | "all" = "all") {
  return useQuery({
    queryKey: ["alerts", state],
    queryFn: () => api<Alert[]>(`/api/alerts?state=${state}&device_id=${DEVICE_ID}`),
    refetchInterval: 10_000,
  });
}

export function useAckAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api<Alert>(`/api/alerts/${id}/ack`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

export function useThresholds() {
  return useQuery({
    queryKey: ["thresholds", DEVICE_ID],
    queryFn: () => api<ThresholdRule[]>(`/api/devices/${DEVICE_ID}/thresholds`),
    staleTime: 60_000,
  });
}

export function useSaveThresholds() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rules: Record<string, { enabled: boolean; warning: number; critical: number }>) =>
      api<ThresholdRule[]>(`/api/devices/${DEVICE_ID}/thresholds`, { method: "PUT", body: { rules } }),
    onSuccess: (data) => qc.setQueryData(["thresholds", DEVICE_ID], data),
  });
}

export function useSetBaseline() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<Device>(`/api/devices/${DEVICE_ID}/baseline`, { method: "POST", body: {} }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["latest"] });
      void qc.invalidateQueries({ queryKey: ["history"] });
    },
  });
}

export function useUpdateDevice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; location: string }) =>
      api<Device>(`/api/devices/${DEVICE_ID}`, { method: "PATCH", body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["latest"] }),
  });
}
