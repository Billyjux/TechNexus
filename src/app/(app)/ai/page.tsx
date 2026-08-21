import { Database, Layers } from "lucide-react";

import { CorpusChat } from "@/components/ai/corpus-chat";
import { PageHeader } from "@/components/layout/page-header";
import { Chip, DataRow, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { getAIProvider } from "@/lib/ai";
import { getCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { AI_MAX_CONTEXT_CHARS, AI_RATE_LIMIT_PER_HOUR } from "@/lib/env";
import { categoryVolume } from "@/lib/intelligence/signals";
import { isoDaysAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "TECH//AI" };

/**
 * TECH//AI page. The right rail states exactly what the assistant can see —
 * corpus size, coverage and the cost controls in force — so its answers can be
 * interpreted rather than trusted blindly.
 */
export default async function AiPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const store = await getStore();
  const provider = getAIProvider();

  const [total, week] = await Promise.all([
    store.totalArticles(),
    store.recentArticles(isoDaysAgo(7), 400),
  ]);

  const volume = categoryVolume(week).slice(0, 8);

  return (
    <>
      <PageHeader
        title={
          <>
            TECH<span className="text-[var(--color-violet)]">{"//"}</span>AI
          </>
        }
        subtitle="GENERAL INTELLIGENCE MODE // ASK ACROSS EVERY COLLECTED ARTICLE"
        meta={
          <>
            <Chip accent={provider.live ? "var(--color-neon)" : "var(--color-amber)"}>
              {provider.live ? `MODEL: ${provider.model}` : "HEURISTIC MODE — NO AI_API_KEY"}
            </Chip>
            <Chip accent="var(--color-cyan)">{total} ARTICLES INDEXED</Chip>
            <Chip accent="var(--color-electric)">{week.length} THIS WEEK</Chip>
          </>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <CorpusChat aiLive={provider.live} initialQuery={q} />

        <div className="flex flex-col gap-3">
          <Panel accent="var(--color-cyan)">
            <PanelHead title="CORPUS COVERAGE" icon={<Layers size={12} />} meta="7D" />
            {volume.length === 0 ? (
              <p className="tn-meta px-3 py-5 text-center">
                No recent articles. Run a sync so the assistant has something to reason over.
              </p>
            ) : (
              <ul className="p-2">
                {volume.map(({ category, count }) => {
                  const max = volume[0].count || 1;
                  return (
                    <li
                      key={category}
                      className="flex items-center gap-2 px-1 py-1"
                      style={accentStyle(category)}
                    >
                      <span className="tn-label w-[104px] shrink-0 truncate !text-[var(--accent)]">
                        {getCategory(category).label}
                      </span>
                      <span className="tn-bar flex-1">
                        <span
                          className="tn-bar-fill"
                          style={{ width: `${Math.round((count / max) * 100)}%` }}
                        />
                      </span>
                      <span className="tn-num w-6 shrink-0 text-right text-[10px] text-[var(--color-text-dim)]">
                        {count}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel accent="var(--color-violet)">
            <PanelHead title="AI CONFIGURATION" icon={<Database size={12} />} />
            <DataRow label="PROVIDER">{provider.name}</DataRow>
            <DataRow label="MODEL">{provider.model}</DataRow>
            <DataRow label="MODE">{provider.live ? "LIVE MODEL" : "LOCAL HEURISTIC"}</DataRow>
            <DataRow label="CONTEXT CAP">{AI_MAX_CONTEXT_CHARS} CHARS / ARTICLE</DataRow>
            <DataRow label="RETRIEVAL">12 ARTICLES / QUESTION</DataRow>
            <DataRow label="HISTORY WINDOW">6 TURNS</DataRow>
            <DataRow label="RATE LIMIT">{AI_RATE_LIMIT_PER_HOUR} REQ / HOUR</DataRow>
          </Panel>

          <Panel accent="var(--color-amber)">
            <PanelHead title="HOW ANSWERS ARE PRODUCED" />
            <div className="tn-prose p-3">
              <p>
                Each question runs a lexical shortlist over the corpus, then a re-ranking pass to
                pick the twelve most relevant articles. Only those articles are sent to the model,
                which is what keeps cost per question flat as the corpus grows.
              </p>
              <p>
                Retrieved articles are listed under every answer. If the assistant states something
                that is not in one of them, treat it as background rather than reported news.
              </p>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
