"use client";

import { Crosshair, Loader2, Save } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  DEVICE_ID,
  useLatest,
  useSaveThresholds,
  useSetBaseline,
  useThresholds,
  useUpdateDevice,
} from "@/features/monitoring/queries";
import { api, errorMessage } from "@/lib/api";
import { fmt, formatDateTime, timeAgo } from "@/lib/format";
import type { Device, ThresholdRule } from "@/lib/types";

function DeviceCard({ device }: { device: Device }) {
  const [name, setName] = useState(device.name);
  const [location, setLocation] = useState(device.location);
  const update = useUpdateDevice();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sensor node</CardTitle>
        <CardDescription>
          ID <code className="bg-muted rounded px-1">{device.id}</code> · firmware {device.fw_version ?? "unknown"} ·
          last reading {timeAgo(device.last_seen_at)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            update.mutate(
              { name: name.trim(), location: location.trim() },
              { onSuccess: () => toast.success("Saved"), onError: (err) => toast.error(errorMessage(err)) },
            );
          }}
        >
          <FormField label="Name" htmlFor="dev-name">
            <Input id="dev-name" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="Location" htmlFor="dev-loc">
            <Input
              id="dev-loc"
              value={location}
              maxLength={200}
              placeholder="e.g. Ground floor, north wall"
              onChange={(e) => setLocation(e.target.value)}
            />
          </FormField>
          <Button type="submit" disabled={update.isPending || !name.trim()}>
            {update.isPending ? <Loader2 className="animate-spin" /> : <Save />}
            Save
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function BaselineCard({ device, roll, pitch }: { device: Device; roll: number | null; pitch: number | null }) {
  const setBaseline = useSetBaseline();
  return (
    <Card id="baseline" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Tilt baseline</CardTitle>
        <CardDescription>
          The normal resting position of the sensor once it is mounted. Tilt alerts measure how far the building has
          leaned away from this position. Set it again whenever the sensor is moved.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="text-sm">
          <p className="text-muted-foreground text-xs">Saved baseline</p>
          {device.baseline_roll_deg === null ? (
            <p>Not set</p>
          ) : (
            <p className="tabular-nums">
              Roll {fmt(device.baseline_roll_deg, 2)}° · Pitch {fmt(device.baseline_pitch_deg, 2)}°
              <span className="text-muted-foreground block text-xs">set {formatDateTime(device.baseline_set_at)}</span>
            </p>
          )}
        </div>
        <div className="text-sm">
          <p className="text-muted-foreground text-xs">Current position</p>
          <p className="tabular-nums">
            Roll {fmt(roll, 2)}° · Pitch {fmt(pitch, 2)}°
          </p>
        </div>
        <Button
          variant="outline"
          disabled={setBaseline.isPending || roll === null}
          onClick={() =>
            setBaseline.mutate(undefined, {
              onSuccess: () => toast.success("Baseline set to the current position"),
              onError: (e) => toast.error(errorMessage(e)),
            })
          }
        >
          {setBaseline.isPending ? <Loader2 className="animate-spin" /> : <Crosshair />}
          Use current position
        </Button>
      </CardContent>
    </Card>
  );
}

type Draft = Record<string, { enabled: boolean; warning: string; critical: string }>;

function toDraft(rules: ThresholdRule[]): Draft {
  return Object.fromEntries(
    rules.map((r) => [r.kind, { enabled: r.enabled, warning: String(r.warning), critical: String(r.critical) }]),
  );
}

function ThresholdsCard() {
  const { data: rules, isPending } = useThresholds();
  if (isPending || !rules) return <Skeleton className="h-80" />;
  // Re-mount the form (fresh draft) whenever the saved thresholds change.
  return <ThresholdsForm key={JSON.stringify(rules)} rules={rules} />;
}

function ThresholdsForm({ rules }: { rules: ThresholdRule[] }) {
  const save = useSaveThresholds();
  const [draft, setDraft] = useState<Draft>(() => toDraft(rules));

  const set = (kind: string, patch: Partial<Draft[string]>) =>
    setDraft((d) => ({ ...d, [kind]: { ...d[kind]!, ...patch } }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(rules));

  const onSave = () => {
    const out: Record<string, { enabled: boolean; warning: number; critical: number }> = {};
    for (const r of rules) {
      const d = draft[r.kind]!;
      const warning = Number(d.warning);
      const critical = Number(d.critical);
      if (d.warning.trim() === "" || d.critical.trim() === "" || Number.isNaN(warning) || Number.isNaN(critical)) {
        toast.error(`${r.label}: enter numbers for both levels`);
        return;
      }
      out[r.kind] = { enabled: d.enabled, warning, critical };
    }
    save.mutate(out, {
      onSuccess: () => toast.success("Thresholds saved"),
      onError: (e) => toast.error(errorMessage(e)),
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Alert thresholds</CardTitle>
        <CardDescription>
          Checked on every reading. Starting values are rough defaults: tune them on the test rig. Moisture alerts fire
          when the raw value drops <em>below</em> the level, because lower means wetter.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-1">
        <div className="text-muted-foreground hidden grid-cols-[1fr_7rem_7rem] gap-3 px-1 pb-1 text-xs sm:grid">
          <span>Reading</span>
          <span>Warning {"(≥ / ≤)"}</span>
          <span>Critical</span>
        </div>
        {rules.map((r) => {
          const d = draft[r.kind];
          if (!d) return null;
          const sign = r.direction === "above" ? "≥" : "≤";
          return (
            <div
              key={r.kind}
              className="grid items-center gap-3 rounded-lg px-1 py-2 sm:grid-cols-[1fr_7rem_7rem] even:bg-muted/40"
            >
              <div className="flex items-start gap-3">
                <Switch
                  checked={d.enabled}
                  onCheckedChange={(v) => set(r.kind, { enabled: v })}
                  aria-label={`${r.label} alerts on`}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {r.label}
                    {r.unit ? <span className="text-muted-foreground font-normal"> ({r.unit.trim()})</span> : null}
                  </p>
                  <p className="text-muted-foreground text-xs">{r.help}</p>
                </div>
              </div>
              <label className="flex items-center gap-1.5 text-sm">
                <span className="text-muted-foreground w-4 sm:hidden">W</span>
                <span className="text-muted-foreground">{sign}</span>
                <Input
                  inputMode="decimal"
                  value={d.warning}
                  disabled={!d.enabled}
                  onChange={(e) => set(r.kind, { warning: e.target.value })}
                  aria-label={`${r.label} warning level`}
                  className="tabular-nums"
                />
              </label>
              <label className="flex items-center gap-1.5 text-sm">
                <span className="text-muted-foreground w-4 sm:hidden">C</span>
                <span className="text-muted-foreground">{sign}</span>
                <Input
                  inputMode="decimal"
                  value={d.critical}
                  disabled={!d.enabled}
                  onChange={(e) => set(r.kind, { critical: e.target.value })}
                  aria-label={`${r.label} critical level`}
                  className="tabular-nums"
                />
              </label>
            </div>
          );
        })}
        <div className="flex justify-end gap-2 pt-3">
          <Button variant="ghost" disabled={!dirty || save.isPending} onClick={() => setDraft(toDraft(rules))}>
            Reset
          </Button>
          <Button disabled={!dirty || save.isPending} onClick={onSave}>
            {save.isPending ? <Loader2 className="animate-spin" /> : <Save />}
            Save thresholds
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Card id="password" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Change password</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api("/api/auth/change-password", {
                method: "POST",
                body: { current_password: current, new_password: next },
              });
              toast.success("Password changed");
              setCurrent("");
              setNext("");
            } catch (err) {
              toast.error(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <FormField label="Current password" htmlFor="pw-cur">
            <Input
              id="pw-cur"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
          </FormField>
          <FormField label="New password" htmlFor="pw-new">
            <Input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              minLength={8}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              required
            />
          </FormField>
          <Button type="submit" disabled={busy || !current || next.length < 8}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            Change
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ConnectionCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Connecting the ESP32</CardTitle>
        <CardDescription>
          What goes in <code>firmware/sensor_node/secrets.h</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <p>
          <span className="text-muted-foreground">SERVER_HOST: </span>
          the laptop&apos;s name (run <code className="bg-muted rounded px-1">hostname</code>), port 8003
        </p>
        <p>
          <span className="text-muted-foreground">DEVICE_ID: </span>
          <code className="bg-muted rounded px-1">{DEVICE_ID}</code>
        </p>
        <p>
          <span className="text-muted-foreground">DEVICE_KEY: </span>
          the <code className="bg-muted rounded px-1">DEVICE_KEY</code> value in <code>backend/.env</code>
        </p>
        <p className="text-muted-foreground text-xs">
          The node finds the laptop by name (mDNS), so a new IP after restarting the hotspot needs no re-upload. If a
          hotspot blocks that, type <code>server &lt;laptop-ip&gt;</code> in the Serial Monitor.
        </p>
      </CardContent>
    </Card>
  );
}

export function SettingsPage() {
  const latest = useLatest();
  const device = latest.data?.device;
  return (
    <>
      <PageHeader title="Settings" description="Sensor node, tilt baseline, alert thresholds and your account." />
      {!device ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="grid gap-4">
          <DeviceCard key={`${device.name}|${device.location}`} device={device} />
          <BaselineCard
            device={device}
            roll={latest.data?.reading?.roll_deg ?? null}
            pitch={latest.data?.reading?.pitch_deg ?? null}
          />
          <ThresholdsCard />
          <div className="grid gap-4 lg:grid-cols-2">
            <ConnectionCard />
            <PasswordCard />
          </div>
        </div>
      )}
    </>
  );
}
