"use client";

import { Check, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import { CATEGORIES, DEFAULT_INTERESTS } from "@/lib/categories";
import type { CategoryId, UserPreferences } from "@/lib/types";

/**
 * INTEREST PROFILE editor.
 *
 * Weights drive the FOR YOU ranking directly, so the meter is interactive
 * rather than decorative — clicking a segment sets the weight, and the change
 * is visible in the feed on the next load.
 */
export function InterestEditor({ preferences }: { preferences: UserPreferences }) {
  const router = useRouter();
  const [interests, setInterests] = useState<Partial<Record<CategoryId, number>>>(
    preferences.interests,
  );
  const [notifications, setNotifications] = useState<string[]>(
    preferences.notification_categories,
  );
  const [daily, setDaily] = useState(preferences.daily_brief_enabled);
  const [weekly, setWeekly] = useState(preferences.weekly_report_enabled);
  const [displayName, setDisplayName] = useState(preferences.display_name ?? "");

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setWeight(category: CategoryId, weight: number) {
    setInterests((prev) => ({ ...prev, [category]: weight }));
    setSaved(false);
  }

  function toggleNotification(category: string) {
    setNotifications((prev) =>
      prev.includes(category) ? prev.filter((c) => c !== category) : [...prev, category],
    );
    setSaved(false);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/preferences", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          interests,
          notification_categories: notifications,
          daily_brief_enabled: daily,
          weekly_report_enabled: weekly,
          display_name: displayName.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? `Save failed (${res.status})`);
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Panel accent="var(--color-magenta)">
        <PanelHead
          title="INTEREST PROFILE"
          meta="0—10 PER CATEGORY"
          actions={
            <button
              type="button"
              onClick={() => {
                setInterests({ ...DEFAULT_INTERESTS });
                setSaved(false);
              }}
              className="tn-btn !py-0.5"
            >
              <RotateCcw size={10} />
              RESET
            </button>
          }
        />
        <p className="tn-label border-b border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
          These weights feed the FOR YOU ranker alongside what you actually read, save and ask
          about. Click any segment to set a level.
        </p>

        <ul className="flex flex-col gap-2.5 p-3">
          {CATEGORIES.map((meta) => {
            const value = interests[meta.id] ?? 0;
            return (
              <li key={meta.id} style={accentStyle(meta.id)}>
                <div className="mb-1 flex items-center justify-between gap-3">
                  <span className="tn-label truncate !text-[var(--accent)]">{meta.label}</span>
                  <span className="tn-num shrink-0 text-[11px] text-[var(--color-text-dim)]">
                    {value}
                  </span>
                </div>
                <div className="flex gap-[2px]" role="group" aria-label={`${meta.label} interest`}>
                  {Array.from({ length: 10 }, (_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setWeight(meta.id, i + 1 === value ? 0 : i + 1)}
                      aria-label={`Set ${meta.label} to ${i + 1}`}
                      className="h-3 flex-1 transition-colors"
                      style={{
                        background:
                          i < value ? "var(--accent)" : "var(--color-line)",
                        boxShadow: i < value ? "0 0 5px -1px var(--accent)" : undefined,
                      }}
                    />
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel accent="var(--color-cyan)">
        <PanelHead title="NOTIFICATIONS" meta="ARCHITECTURE READY" />
        <p className="tn-label border-b border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
          Choose which categories would trigger a push notification. The preference is stored and
          the service worker is registered; no push service is wired up yet, so nothing is
          delivered — see the README&apos;s known limitations.
        </p>
        <div className="flex flex-wrap gap-1.5 p-3">
          {CATEGORIES.map((meta) => (
            <button
              key={meta.id}
              type="button"
              onClick={() => toggleNotification(meta.id)}
              data-active={notifications.includes(meta.id)}
              className="tn-btn"
              style={accentStyle(meta.id)}
            >
              {meta.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 border-t border-[var(--color-line)] p-3">
          <Toggle label="DAILY TECH BRIEF" checked={daily} onChange={(v) => { setDaily(v); setSaved(false); }} />
          <Toggle
            label="WEEKLY INTELLIGENCE REPORT"
            checked={weekly}
            onChange={(v) => { setWeekly(v); setSaved(false); }}
          />
        </div>
      </Panel>

      <Panel accent="var(--color-teal)">
        <PanelHead title="OPERATOR" />
        <div className="p-3">
          <label className="tn-label mb-1.5 block">DISPLAY NAME</label>
          <input
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              setSaved(false);
            }}
            maxLength={60}
            placeholder="OPERATOR"
            className="tn-input !max-w-xs"
          />
        </div>
      </Panel>

      {error ? (
        <ErrorState title="SAVE FAILED" detail={error} onRetry={save} retryLabel="RETRY SAVE" />
      ) : null}

      <div className="sticky bottom-[76px] flex items-center gap-3 border border-[var(--color-line)] bg-[var(--color-abyss)] p-2.5 lg:bottom-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="tn-btn tn-btn-primary"
          style={{ ["--accent" as string]: "var(--color-cyan)" }}
        >
          {saving ? <Loader2 size={11} className="animate-spin" /> : null}
          SAVE PREFERENCES
        </button>
        {saved ? (
          <span className="tn-label flex items-center gap-1.5 !text-[var(--color-neon)]">
            <Check size={11} />
            SAVED — FEED RANKING UPDATED
          </span>
        ) : (
          <span className="tn-label">CHANGES ARE NOT APPLIED UNTIL SAVED</span>
        )}
      </div>
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center justify-between gap-3 border border-[var(--color-line)] px-2.5 py-2 transition-colors hover:border-[var(--color-line-hi)]"
    >
      <span className="tn-label">{label}</span>
      <span
        className="relative h-4 w-8 shrink-0 border transition-colors"
        style={{
          borderColor: checked ? "var(--color-neon)" : "var(--color-line-hi)",
          background: checked ? "color-mix(in srgb, var(--color-neon) 20%, transparent)" : "transparent",
        }}
      >
        <span
          className="absolute top-[2px] h-[10px] w-[10px] transition-all"
          style={{
            left: checked ? "18px" : "2px",
            background: checked ? "var(--color-neon)" : "var(--color-text-mute)",
            boxShadow: checked ? "0 0 6px var(--color-neon)" : undefined,
          }}
        />
      </span>
    </button>
  );
}
