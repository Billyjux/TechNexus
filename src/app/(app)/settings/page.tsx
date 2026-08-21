import { LogOut } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { InterestEditor } from "@/components/settings/interest-editor";
import { Chip, DataRow, Panel, PanelHead } from "@/components/ui/primitives";
import { getAIProvider } from "@/lib/ai";
import { getSessionUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import {
  AI_BASE_URL,
  AI_MAX_CONTEXT_CHARS,
  AI_RATE_LIMIT_PER_HOUR,
  X_SYNC_COOLDOWN_MINUTES,
  hasAI,
  hasSupabase,
  hasSupabaseAdmin,
  hasX,
} from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

/**
 * SETTINGS. Left column is the interest/notification profile; right column is a
 * read-only system readout, which doubles as the deployment checklist — every
 * subsystem states whether it is configured and what turns it on.
 */
export default async function SettingsPage() {
  const user = await getSessionUser();
  const store = await getStore();
  const preferences = await store.getPreferences(user!.id);
  const provider = getAIProvider();

  return (
    <>
      <PageHeader
        title="SETTINGS"
        subtitle="PERSONALIZATION AND SYSTEM CONFIGURATION"
        meta={
          <>
            <Chip accent="var(--color-cyan)">
              {user!.is_local ? "LOCAL OPERATOR MODE" : `SIGNED IN: ${user!.email ?? user!.display_name}`}
            </Chip>
            <Chip accent="var(--color-violet)">STORE: {store.kind.toUpperCase()}</Chip>
          </>
        }
        actions={
          !user!.is_local ? (
            <form action="/api/auth/signout" method="post">
              <button type="submit" className="tn-btn">
                <LogOut size={11} />
                SIGN OUT
              </button>
            </form>
          ) : null
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <InterestEditor preferences={preferences} />

        <div className="flex flex-col gap-3">
          <Panel accent="var(--color-neon)">
            <PanelHead title="SYSTEM CONFIGURATION" meta="READ ONLY" />
            <DataRow label="DATA STORE">
              {store.kind === "supabase" ? "SUPABASE POSTGRES" : "IN-PROCESS (NO SUPABASE)"}
            </DataRow>
            <DataRow label="SUPABASE URL">{hasSupabase ? "CONFIGURED" : "NOT SET"}</DataRow>
            <DataRow label="SERVICE ROLE">
              {hasSupabaseAdmin ? "PRESENT — INGESTION ENABLED" : "MISSING — READ ONLY"}
            </DataRow>
            <DataRow label="AUTH">{hasSupabase ? "SUPABASE AUTH" : "LOCAL OPERATOR"}</DataRow>
            <DataRow label="AI PROVIDER">{provider.name}</DataRow>
            <DataRow label="AI MODEL">{provider.model}</DataRow>
            <DataRow label="AI ENDPOINT">{hasAI ? new URL(AI_BASE_URL).host : "—"}</DataRow>
            <DataRow label="AI KEY">{hasAI ? "SET" : "NOT SET — HEURISTIC MODE"}</DataRow>
            <DataRow label="CONTEXT CAP">{AI_MAX_CONTEXT_CHARS} CHARS</DataRow>
            <DataRow label="RATE LIMIT">{AI_RATE_LIMIT_PER_HOUR}/HOUR/USER</DataRow>
            <DataRow label="X API">
              {hasX ? "CONFIGURED — APP-ONLY BEARER" : "NOT SET — X INTELLIGENCE OFF"}
            </DataRow>
            <DataRow label="X COOLDOWN">{X_SYNC_COOLDOWN_MINUTES} MIN / ACCOUNT</DataRow>
          </Panel>

          <Panel accent="var(--color-amber)">
            <PanelHead title="WHAT TURNS THINGS ON" />
            <div className="tn-prose p-3">
              <p>
                <strong>Persistence</strong>
                Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, then apply{" "}
                <code>supabase/schema.sql</code>. Without them the app runs against an in-process
                store that resets when the server restarts.
              </p>
              <p>
                <strong>Ingestion writes</strong>
                Add <code>SUPABASE_SERVICE_ROLE_KEY</code>. It is the only credential allowed to
                write the shared corpus tables, and it never reaches the browser.
              </p>
              <p>
                <strong>Full AI analysis</strong>
                Add <code>AI_API_KEY</code> and optionally <code>AI_MODEL</code> /{" "}
                <code>AI_BASE_URL</code>. Any OpenAI-compatible endpoint works. Without a key the
                app uses a deterministic local engine and labels every output HEURISTIC.
              </p>
              <p>
                <strong>Scheduled sync</strong>
                Set <code>INGEST_SECRET</code> and point a cron at{" "}
                <code>/api/ingest</code> with it as a bearer token.
              </p>
              <p>
                <strong>X intelligence</strong>
                Set <code>X_BEARER_TOKEN</code> — an app-only OAuth 2.0 bearer token from{" "}
                <code>developer.x.com</code>. That one credential covers all read-only monitoring;
                no consumer key or client secret is needed or read. Without it the watchlist is
                read-only and nothing else changes.
              </p>
            </div>
          </Panel>

          <Panel accent="var(--color-teal)">
            <PanelHead title="PRIVACY" />
            <div className="tn-prose p-3">
              <p>
                Reading history, saves and AI conversations are scoped to your user id and
                protected by row-level security. Article text is only sent to the AI provider when
                you ask a question, generate a guide, or open a briefing.
              </p>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
