import { ArrowLeft, ExternalLink, Radio, Star } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/layout/page-header";
import {
  CategoryTag,
  Chip,
  DataRow,
  Panel,
  PanelHead,
  StatusDot,
  accentStyle,
} from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/states";
import { VerificationBadge } from "@/components/ui/source-badge";
import { XPostCard } from "@/components/x/x-post-card";
import { getSessionUser } from "@/lib/auth";
import { getCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { xSourceId } from "@/lib/x/watchlist";
import { formatDateStamp, relativeAge } from "@/lib/utils";
import { TagLink } from "@/components/ui/tag-link";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return { title: `@${username}` };
}

/**
 * X//ACCOUNT — what this account actually talks about.
 *
 * Topics, technologies and related events are derived from the posts already
 * ingested, so the profile is a measurement of the account rather than a
 * description of it.
 */
export default async function XAccountPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const user = await getSessionUser();
  const store = await getStore();

  const account = await store.getSource(xSourceId(username));
  if (!account || account.source_type !== "X") notFound();

  const [posts, savedIds, readIds] = await Promise.all([
    store.listArticles({ source_id: account.id, limit: 40, rank: "recent" }),
    store.savedIds(user!.id),
    store.readIds(user!.id),
  ]);

  // Topic and technology profile, measured from what the account has posted.
  const categoryCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  for (const post of posts.items) {
    categoryCounts.set(post.category, (categoryCounts.get(post.category) ?? 0) + 1);
    for (const tag of post.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const topics = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const technologies = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);

  const important = [...posts.items]
    .sort((a, b) => b.importance_score - a.importance_score)
    .slice(0, 5);

  // Events this account contributed to.
  const eventIds = [...new Set(posts.items.map((p) => p.event_id).filter(Boolean))] as string[];
  const events = (
    await Promise.all(eventIds.slice(0, 8).map((id) => store.getTechEvent(id)))
  ).filter((e): e is NonNullable<typeof e> => Boolean(e));

  const tone =
    !account.enabled
      ? "idle"
      : account.status === "ONLINE"
        ? "online"
        : account.status === "RATE_LIMITED"
          ? "degraded"
          : account.status === "OFFLINE"
            ? "offline"
            : "idle";

  return (
    <>
      <div className="flex items-center gap-3 border-b border-[var(--color-line)] px-3 py-2 sm:px-5">
        <Link href="/x" className="tn-btn !border-transparent">
          <ArrowLeft size={12} />
          WATCHLIST
        </Link>
      </div>

      <PageHeader
        title={
          <>
            X<span className="text-[var(--color-magenta)]">{"//"}</span>
            {account.x_username}
          </>
        }
        subtitle={(account.x_display_name ?? "").toUpperCase()}
        meta={
          <>
            <span className="flex items-center gap-2">
              <StatusDot tone={tone} live={tone === "online"} />
              <span className="tn-label">
                {account.enabled ? account.status.replace(/_/g, " ") : "DISABLED"}
              </span>
            </span>
            <Chip accent="var(--color-magenta)">{posts.total} POSTS</Chip>
            <CategoryTag category={account.category} />
            {account.x_verified ? <Chip accent="var(--color-cyan)">VERIFIED ON X</Chip> : null}
            {account.priority ? (
              <Chip accent="var(--color-amber)">
                <Star size={8} />
                HIGH PRIORITY
              </Chip>
            ) : null}
          </>
        }
        actions={
          <a
            href={account.x_profile_url ?? account.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tn-btn"
          >
            <ExternalLink size={11} />
            OPEN ON X
          </a>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel accent="var(--color-magenta)">
            <PanelHead title="RECENT SIGNALS" icon={<Radio size={12} />} meta="NEWEST FIRST" />
            {posts.items.length === 0 ? (
              <EmptyState
                title="NO POSTS INGESTED"
                message="This account is on the watchlist but nothing has been fetched yet. Run a watchlist sync."
                action={{ label: "OPEN WATCHLIST", href: "/x" }}
              />
            ) : (
              posts.items
                .slice(0, 20)
                .map((post) => (
                  <XPostCard
                    key={post.id}
                    article={post}
                    saved={savedIds.has(post.id)}
                    read={readIds.has(post.id)}
                  />
                ))
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-3">
          <Panel accent="var(--color-cyan)">
            <PanelHead title="TOPICS" meta="MEASURED FROM POSTS" />
            {topics.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">Not enough posts to profile yet.</p>
            ) : (
              <ul className="p-2">
                {topics.map(([category, count]) => {
                  const max = topics[0][1] || 1;
                  return (
                    <li
                      key={category}
                      className="flex items-center gap-2 px-1 py-1"
                      style={accentStyle(category as never)}
                    >
                      <span className="tn-label w-[104px] shrink-0 truncate !text-[var(--accent)]">
                        {getCategory(category as never).label}
                      </span>
                      <span className="tn-bar flex-1">
                        <span
                          className="tn-bar-fill"
                          style={{ width: `${Math.round((count / max) * 100)}%` }}
                        />
                      </span>
                      <span className="tn-num w-5 shrink-0 text-right text-[10px] text-[var(--color-text-dim)]">
                        {count}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel accent="var(--color-teal)">
            <PanelHead title="TECHNOLOGIES MENTIONED" meta={String(technologies.length)} />
            {technologies.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">None detected yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5 p-3">
                {technologies.map(([tag, count]) => (
                  <TagLink key={tag} tag={tag}>
                    <Chip accent="var(--color-teal)">
                      {tag} · {count}
                    </Chip>
                  </TagLink>
                ))}
              </div>
            )}
          </Panel>

          <Panel accent="var(--color-amber)">
            <PanelHead title="IMPORTANT POSTS" meta="BY SIGNAL" />
            {important.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">No posts yet.</p>
            ) : (
              <ul>
                {important.map((post) => (
                  <li key={post.id}>
                    <Link
                      href={`/article/${post.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                      style={accentStyle(null, "var(--color-amber)")}
                    >
                      <span className="mb-0.5 flex items-center gap-2">
                        <span className="tn-num text-[10px] text-[var(--color-amber)]">
                          {post.importance_score}
                        </span>
                        <span className="tn-meta !text-[10px]">
                          {relativeAge(post.published_at)} AGO
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[12px] leading-snug text-[var(--color-text-dim)]">
                        {post.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel accent="var(--color-violet)">
            <PanelHead title="RELATED EVENTS" meta={String(events.length)} />
            {events.length === 0 ? (
              <p className="tn-meta px-3 py-4 text-center">
                No posts from this account have been clustered into a cross-source event yet.
              </p>
            ) : (
              <ul>
                {events.map((event) => (
                  <li key={event.id}>
                    <Link
                      href={`/events/${event.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                      style={accentStyle(null, "var(--color-violet)")}
                    >
                      <span className="mb-1 flex items-center gap-2">
                        <VerificationBadge state={event.verification} />
                        <span className="tn-meta !text-[10px]">{event.member_count} SOURCES</span>
                      </span>
                      <span className="line-clamp-2 text-[12px] leading-snug text-[var(--color-text-dim)]">
                        {event.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel accent="var(--color-neon)">
            <PanelHead title="ACCOUNT RECORD" />
            <DataRow label="HANDLE">@{account.x_username}</DataRow>
            <DataRow label="X USER ID">{account.x_user_id ?? "—"}</DataRow>
            <DataRow label="DISPLAY NAME">{account.x_display_name ?? "—"}</DataRow>
            <DataRow label="VERIFIED">{account.x_verified ? "YES" : "NO"}</DataRow>
            <DataRow label="SOURCE WEIGHT">{account.weight.toFixed(2)}</DataRow>
            <DataRow label="LAST SYNC">
              {account.last_synced
                ? `${formatDateStamp(account.last_synced)} · ${relativeAge(account.last_synced)} AGO`
                : "NEVER"}
            </DataRow>
          </Panel>
        </div>
      </div>
    </>
  );
}
