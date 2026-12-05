// Mirrors backend/app/schemas.py.

export type User = { id: number; email: string; full_name: string };

export type Device = {
  id: string;
  name: string;
  location: string;
  fw_version: string | null;
  last_seen_at: string | null;
  online: boolean;
  offline_after_s: number;
  baseline_roll_deg: number | null;
  baseline_pitch_deg: number | null;
  baseline_set_at: string | null;
};

export type Reading = {
  ts: string;
  roll_deg: number | null;
  pitch_deg: number | null;
  vib_g: number | null;
  moisture_raw: number | null;
  temp_c: number | null;
  humidity_pct: number | null;
  pressure_hpa: number | null;
  rssi_dbm: number | null;
  fw_version: string | null;
  tilt_change_deg: number | null;
};

export type Latest = { device: Device; reading: Reading | null; open_alerts: number };

export type HistoryPoint = {
  ts: string;
  roll_deg: number | null;
  pitch_deg: number | null;
  tilt_change_deg: number | null;
  vib_g: number | null;
  moisture_raw: number | null;
  temp_c: number | null;
  humidity_pct: number | null;
  pressure_hpa: number | null;
  samples: number;
};

export type History = {
  device_id: string;
  from_ts: string;
  to_ts: string;
  bucket_s: number;
  points: HistoryPoint[];
};

export type Weather = {
  ts: string;
  temp_c: number | null;
  humidity_pct: number | null;
  rain_mm: number | null;
  wind_kmh: number | null;
  pressure_hpa: number | null;
  weather_code: number | null;
};

export type AlertKind = "tilt" | "vibration" | "moisture" | "humidity" | "temperature";
export type Severity = "warning" | "critical";

export type Alert = {
  id: number;
  device_id: string;
  kind: AlertKind;
  severity: Severity;
  message: string;
  value: number;
  peak_value: number;
  threshold: number;
  started_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  acknowledged_at: string | null;
};

export type ThresholdRule = {
  kind: AlertKind;
  label: string;
  unit: string;
  direction: "above" | "below";
  help: string;
  enabled: boolean;
  warning: number;
  critical: number;
};
