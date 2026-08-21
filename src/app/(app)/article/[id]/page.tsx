import { ArrowLeft, Clock, ExternalLink, Tag, User } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ArticleAiPanel } from "@/components/article/ai-panel";
import { ArticleImage } from "@/components/article/article-image";
import { ArticleTools } from "@/components/article/article-tools";
import { ArticleRow } from "@/components/article/article-card";
import { ReadTracker } from "@/components/article/read-tracker";
import { SaveButton } from "@/components/article/save-button";
import {
  CategoryTag,
  Chip,
  DataRow,
  DemoBadge,
  Panel,
  PanelHead,
  SignalMeter,
  accentStyle,
} from "@/components/ui/primitives";
import { SourceBadge, VerificationBadge, verificationAccent } from "@/components/ui/source-badge";
import { XAnalysis } from "@/components/x/x-analysis";
import { formatMetric, xMeta } from "@/lib/x/normalize";
import { getAIProvider } from "@/lib/ai";
import { getSessionUser } from "@/lib/auth";
import { getCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { matchNodes } from "@/lib/knowledge/graph";
import { signalBand } from "@/lib/ingest/score";
import { formatDateStamp, relativeAge, truncate } from "@/lib/utils";
import { TagLink } from "@/components/ui/tag-link";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await getStore();
  const article = await store.getArticle(id);
  return {
    title: article ? truncate(article.title, 60) : "Article",
    description: article?.description ?? undefined,
  };
}

/**
 * Article reader.
 *
 * Desktop: article left, TECH//AI right, per the spec's split layout.
 * Mobile: the AI panel stacks underneath the article.
 */
export default async function ArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  const store = await getStore();

  const article = await store.getArticle(id);
  if (!article) notFound();

  const [savedIds, related, conversation, techEvent] = await Promise.all([
    store.savedIds(user!.id),
    store.listArticles({ category: article.category, limit: 7 }),
    store.getOrCreateConversation(user!.id, article.id, truncate(article.title, 120)),
    article.event_id ? store.getTechEvent(article.event_id) : Promise.resolve(null),
  ]);

  const xPost = xMeta(article);
  // Sibling reports from the same event, for the RELATED SOURCES panel.
  const eventMembers = techEvent
    ? (await store.listArticles({ event_id: techEvent.id, limit: 12 })).items.filter(
        (m) => m.id !== article.id,
      )
    : [];

  const priorTurns = (await store.listMessages(conversation.id, 20)).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const meta = getCategory(article.category);
  const nodes = matchNodes(`${article.title} ${article.tags.join(" ")} ${article.content ?? ""}`, 3);
  const aiLive = getAIProvider().live;

  // Feed content is often just an excerpt — say so rather than implying it is full text.
  const body = article.content ?? article.description ?? "";
  const paragraphs = body.split(/\n{2,}|(?<=\.)\s{2,}/).filter((p) => p.trim().length > 0);

  return (
    <>
      <ReadTracker articleId={article.id} />

      <div className="flex items-center gap-3 border-b border-[var(--color-line)] px-3 py-2 sm:px-5">
        <Link href="/feed" className="tn-btn !border-transparent">
          <ArrowLeft size={12} />
          FEED
        </Link>
        <span className="tn-label truncate">
          {meta.label} / {article.source_name}
        </span>
      </div>

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        {/* ---------------- article ---------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          <Panel category={article.category}>
            <PanelHead
              title={xPost ? "X POST" : "ARTICLE"}
              meta={`${signalBand(article.importance_score)} SIGNAL`}
              actions={<SignalMeter score={article.importance_score} showLabel={false} />}
            />

            <div className="p-3 sm:p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <SourceBadge type={article.source_type} />
                <CategoryTag category={article.category} />
                {xPost ? (
                  <>
                    <Link
                      href={`/x/${xPost.author_username}`}
                      className="tn-meta font-semibold !text-[var(--color-magenta)] hover:opacity-80"
                    >
                      @{xPost.author_username}
                    </Link>
                    {xPost.author_verified ? (
                      <span className="tn-label !text-[var(--color-cyan)]">✓ VERIFIED</span>
                    ) : null}
                  </>
                ) : null}
                {article.is_demo ? <DemoBadge /> : null}
                <span className="tn-meta flex items-center gap-1">
                  <Clock size={10} />
                  {formatDateStamp(article.published_at)} · {relativeAge(article.published_at)} AGO
                </span>
                {article.author ? (
                  <span className="tn-meta flex items-center gap-1">
                    <User size={10} />
                    {article.author}
                  </span>
                ) : null}
              </div>

              <h1 className="tn-title mb-3 text-[20px] sm:text-[26px]">{article.title}</h1>

              {article.is_demo ? (
                <p
                  className="tn-hatch mb-3 border border-[var(--color-amber)]/40 px-3 py-2 text-[12px] text-[var(--color-amber)]"
                >
                  DEMO RECORD — this is sample data written for development, not a real news story.
                  Run a feed sync to replace it with live articles.
                </p>
              ) : null}

              {xPost ? (
                <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-[var(--color-line)] py-2">
                  <span className="tn-label !text-[var(--color-amber)]">
                    EARLY SIGNAL — NOT A VERIFIED SOURCE
                  </span>
                  <span className="tn-meta !text-[11px]">
                    {formatMetric(xPost.metrics.likes)} LIKES ·{" "}
                    {formatMetric(xPost.metrics.reposts)} REPOSTS ·{" "}
                    {formatMetric(xPost.metrics.replies)} REPLIES
                    {xPost.metrics.impressions
                      ? ` · ${formatMetric(xPost.metrics.impressions)} VIEWS`
                      : ""}
                  </span>
                </div>
              ) : null}

              {/* Lead artwork. X posts render their own media in the card above,
                  so this is only for feed-sourced articles. */}
              {!xPost && article.image_url ? (
                <div className="group mb-4">
                  <ArticleImage
                    src={article.image_url}
                    alt={`Lead image for: ${article.title}`}
                    sizes="lead"
                  />
                  <p className="tn-label mt-1 !text-[9px]">
                    IMAGE VIA {article.source_name.toUpperCase()}
                  </p>
                </div>
              ) : null}

              {article.tags.length ? (
                <div className="mb-4 flex flex-wrap gap-1.5">
                  {article.tags.map((tag) => (
                    <TagLink key={tag} tag={tag}>
                      <Chip category={article.category}>
                        <Tag size={8} />
                        {tag}
                      </Chip>
                    </TagLink>
                  ))}
                </div>
              ) : null}

              <div className="tn-prose max-w-[70ch] border-t border-[var(--color-line)] pt-4">
                {paragraphs.length ? (
                  paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)
                ) : (
                  <p className="tn-meta">
                    This feed provided only a headline. Open the original to read the full article.
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--color-line)] pt-3">
                <a
                  href={article.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tn-btn tn-btn-primary"
                  style={accentStyle(article.category)}
                >
                  <ExternalLink size={11} />
                  READ AT {article.source_name.toUpperCase()}
                </a>
                <SaveButton articleId={article.id} initialSaved={savedIds.has(article.id)} />
                <span className="tn-label ml-auto">
                  {xPost
                    ? "POSTS OMIT THE DETAIL AN ARTICLE CARRIES — VERIFY BEFORE RELYING ON IT"
                    : "FULL TEXT LIVES AT THE SOURCE — THIS IS THE FEED EXCERPT"}
                </span>
              </div>
            </div>
          </Panel>

          {xPost ? <XAnalysis articleId={article.id} aiLive={aiLive} /> : null}

          <ArticleTools articleId={article.id} aiLive={aiLive} />

          {techEvent ? (
            <Panel accent={verificationAccent(techEvent.verification)}>
              <PanelHead
                title="RELATED SOURCES"
                meta="TECH//EVENT CLUSTER"
                actions={
                  <Link href={`/events/${techEvent.id}`} className="tn-btn !py-0.5">
                    OPEN EVENT
                  </Link>
                }
              />
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-line)] px-3 py-2">
                <VerificationBadge state={techEvent.verification} />
                <span className="tn-meta">
                  {techEvent.member_count} SOURCES · FIRST SEEN{" "}
                  {relativeAge(techEvent.first_seen_at)} AGO
                </span>
              </div>
              {eventMembers.length === 0 ? (
                <p className="tn-meta px-3 py-4 text-center">
                  This is currently the only report in the cluster.
                </p>
              ) : (
                eventMembers.map((member, index) => (
                  <Link
                    key={member.id}
                    href={`/article/${member.id}`}
                    className="tn-row flex items-start gap-2.5 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                    style={accentStyle(null, verificationAccent(techEvent.verification))}
                  >
                    <span className="tn-num mt-0.5 w-5 shrink-0 text-[10px] text-[var(--color-text-mute)]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="mb-0.5 flex flex-wrap items-center gap-2">
                        <SourceBadge type={member.source_type} />
                        <span className="tn-meta !text-[10px]">
                          {member.source_name} · {relativeAge(member.published_at)} AGO
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[12.5px] leading-snug text-[var(--color-text-dim)]">
                        {member.title}
                      </span>
                    </span>
                  </Link>
                ))
              )}
            </Panel>
          ) : null}

          <Panel accent="var(--color-teal)">
            <PanelHead title="TECHNICAL RECORD" meta="INGESTION METADATA" />
            <DataRow label="SOURCE">{article.source_name}</DataRow>
            <DataRow label="CATEGORY">{meta.label}</DataRow>
            <DataRow label="SIGNAL SCORE">
              {article.importance_score}/100 · {signalBand(article.importance_score)}
            </DataRow>
            <DataRow label="PUBLISHED">{new Date(article.published_at).toISOString()}</DataRow>
            <DataRow label="INGESTED">{new Date(article.created_at).toISOString()}</DataRow>
            <DataRow label="TAGS">{article.tags.join(" · ") || "none"}</DataRow>
            <DataRow label="RECORD ID">{article.id}</DataRow>
          </Panel>

          {nodes.length ? (
            <Panel accent="var(--color-violet)">
              <PanelHead title="TECHNOLOGY MAP" meta="MATCHED NODES" />
              <ul>
                {nodes.map((node) => (
                  <li key={node.id}>
                    <Link
                      href={`/map?node=${node.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
                      style={accentStyle(node.category)}
                    >
                      <span className="tn-label !text-[var(--accent)]">{node.label}</span>
                      <p className="mt-1 text-[12px] text-[var(--color-text-dim)]">{node.blurb}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>

        {/* ---------------- AI panel ---------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          <ArticleAiPanel
            articleId={article.id}
            articleTitle={truncate(article.title, 80)}
            aiLive={aiLive}
            initialTurns={priorTurns}
          />

          <Panel accent="var(--color-cyan)">
            <PanelHead title={`MORE IN ${meta.label}`} meta={`${related.total} TOTAL`} />
            {related.items
              .filter((a) => a.id !== article.id)
              .slice(0, 6)
              .map((a, index) => (
                <ArticleRow key={a.id} article={a} index={index + 1} />
              ))}
          </Panel>
        </div>
      </div>
    </>
  );
}
