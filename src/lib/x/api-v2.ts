import { X_API_BASE_URL } from "@/lib/env";

import {
  XApiError,
  XRateLimitError,
  type XPost,
  type XPostMediaRef,
  type XProvider,
  type XRateLimitState,
  type XSearchOptions,
  type XTimelineOptions,
  type XUser,
} from "./provider";

/**
 * Official X API v2 client, app-only OAuth 2.0 (bearer token).
 *
 * Endpoints used, with their documented per-app limits (15-minute windows):
 *   GET /2/users/by/username/:username     300
 *   GET /2/users/:id/tweets             10,000
 *   GET /2/tweets/search/recent            450   (also used for thread fetch)
 *   GET /2/tweets/:id                      450
 *
 * Reads only. No write scopes are requested and no unauthenticated HTML is
 * fetched — if the API declines, the feature degrades rather than working
 * around the refusal.
 *
 * Field naming: the API has been migrating "tweet" nouns to "post"
 * (`referenced_posts`, `repost_count`). Both spellings are accepted below so a
 * mid-flight rename does not silently zero out metrics.
 */

const POST_FIELDS = [
  "created_at",
  "text",
  "public_metrics",
  "entities",
  "attachments",
  "conversation_id",
  "referenced_posts",
  "lang",
  "author_id",
].join(",");

const USER_FIELDS = [
  "name",
  "username",
  "verified",
  "description",
  "profile_image_url",
  "public_metrics",
].join(",");

const MEDIA_FIELDS = ["url", "preview_image_url", "type", "alt_text"].join(",");
const EXPANSIONS = ["author_id", "attachments.media_keys"].join(",");

interface RawUser {
  id: string;
  username: string;
  name: string;
  verified?: boolean;
  description?: string;
  profile_image_url?: string;
  public_metrics?: { followers_count?: number };
}

interface RawMedia {
  media_key: string;
  type?: string;
  url?: string;
  preview_image_url?: string;
  alt_text?: string;
}

interface RawPost {
  id: string;
  text: string;
  created_at?: string;
  author_id?: string;
  conversation_id?: string;
  lang?: string;
  public_metrics?: Record<string, number>;
  entities?: { urls?: Array<{ expanded_url?: string; unwound_url?: string; url?: string }> };
  attachments?: { media_keys?: string[] };
  referenced_posts?: Array<{ type: string; id: string }>;
  referenced_tweets?: Array<{ type: string; id: string }>;
}

interface RawResponse {
  data?: RawPost | RawPost[];
  includes?: { users?: RawUser[]; media?: RawMedia[] };
  meta?: { result_count?: number; next_token?: string };
  errors?: Array<{ detail?: string; title?: string }>;
  title?: string;
  detail?: string;
}

export class XApiV2Provider implements XProvider {
  readonly name = "x-api-v2";
  readonly live = true;

  private rateLimit: XRateLimitState | null = null;

  constructor(private readonly bearerToken: string) {}

  rateLimitState(): XRateLimitState | null {
    return this.rateLimit;
  }

  /** True while a previously observed 429/exhausted window is still in effect. */
  private isCoolingDown(): boolean {
    if (!this.rateLimit?.limited) return false;
    if (!this.rateLimit.reset_at) return true;
    if (new Date(this.rateLimit.reset_at).getTime() > Date.now()) return true;
    this.rateLimit = { ...this.rateLimit, limited: false };
    return false;
  }

  private recordRateLimit(res: Response, limited: boolean) {
    const limit = Number(res.headers.get("x-rate-limit-limit"));
    const remaining = Number(res.headers.get("x-rate-limit-remaining"));
    const resetSeconds = Number(res.headers.get("x-rate-limit-reset"));

    this.rateLimit = {
      limit: Number.isFinite(limit) && limit > 0 ? limit : (this.rateLimit?.limit ?? null),
      remaining: Number.isFinite(remaining) ? remaining : (this.rateLimit?.remaining ?? null),
      reset_at:
        Number.isFinite(resetSeconds) && resetSeconds > 0
          ? new Date(resetSeconds * 1000).toISOString()
          : (this.rateLimit?.reset_at ?? null),
      limited,
    };
  }

  private async request(path: string, params: Record<string, string | undefined>) {
    // Refuse locally instead of spending a request we know will be rejected.
    if (this.isCoolingDown()) {
      throw new XRateLimitError(this.rateLimit?.reset_at ?? null);
    }

    const url = new URL(path, X_API_BASE_URL);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") url.searchParams.set(key, value);
    }

    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          authorization: `Bearer ${this.bearerToken}`,
          accept: "application/json",
        },
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      });
    } catch (err) {
      const reason = (err as Error)?.name === "TimeoutError" ? "timed out" : "unreachable";
      throw new XApiError(`X API ${reason}`, 504);
    }

    if (res.status === 429) {
      this.recordRateLimit(res, true);
      throw new XRateLimitError(this.rateLimit?.reset_at ?? null);
    }
    this.recordRateLimit(res, false);

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      // Never surface the raw upstream body — it can echo the request headers.
      const hint =
        res.status === 401
          ? "X_BEARER_TOKEN rejected by the X API"
          : res.status === 403
            ? "X API access denied for this endpoint — check your access tier"
            : res.status === 404
              ? "X API resource not found"
              : `X API error ${res.status}`;
      console.error(`[x-api] ${hint}: ${body.slice(0, 300)}`);
      throw new XApiError(hint, res.status);
    }

    const json = (await res.json()) as RawResponse;

    // A 200 can still carry a partial-failure envelope (e.g. suspended account).
    if (!json.data && json.errors?.length) {
      const detail = json.errors[0]?.detail ?? json.errors[0]?.title ?? "unknown";
      throw new XApiError(`X API: ${detail}`.slice(0, 200), 404);
    }
    return json;
  }

  // -------------------------------------------------------------------------

  private static metric(metrics: Record<string, number> | undefined, ...keys: string[]): number {
    if (!metrics) return 0;
    for (const key of keys) {
      const value = metrics[key];
      if (typeof value === "number") return value;
    }
    return 0;
  }

  private static toUser(raw: RawUser): XUser {
    return {
      id: raw.id,
      username: raw.username,
      name: raw.name ?? raw.username,
      verified: Boolean(raw.verified),
      description: raw.description ?? null,
      profile_image_url: raw.profile_image_url ?? null,
      followers: raw.public_metrics?.followers_count ?? null,
      profile_url: `https://x.com/${raw.username}`,
    };
  }

  private static toPost(
    raw: RawPost,
    users: Map<string, RawUser>,
    media: Map<string, RawMedia>,
  ): XPost {
    const referenced = raw.referenced_posts ?? raw.referenced_tweets ?? [];
    const author = raw.author_id ? users.get(raw.author_id) : undefined;

    const outbound = (raw.entities?.urls ?? [])
      .map((entry) => entry.unwound_url || entry.expanded_url || entry.url || "")
      // t.co shorteners carry no information; only keep resolved destinations.
      .filter((href) => href && !/^https?:\/\/t\.co\//i.test(href));

    const attached: XPostMediaRef[] = (raw.attachments?.media_keys ?? [])
      .map((key) => media.get(key))
      .filter((item): item is RawMedia => Boolean(item))
      .map((item) => ({
        url: item.url || item.preview_image_url || "",
        type: item.type ?? "photo",
        alt: item.alt_text ?? null,
      }))
      .filter((item) => item.url);

    return {
      id: raw.id,
      text: raw.text ?? "",
      created_at: raw.created_at ?? new Date().toISOString(),
      author_id: raw.author_id ?? "",
      author_username: author?.username ?? null,
      author_name: author?.name ?? null,
      author_verified: author ? Boolean(author.verified) : null,
      conversation_id: raw.conversation_id ?? raw.id,
      metrics: {
        likes: XApiV2Provider.metric(raw.public_metrics, "like_count"),
        reposts: XApiV2Provider.metric(raw.public_metrics, "repost_count", "retweet_count"),
        replies: XApiV2Provider.metric(raw.public_metrics, "reply_count"),
        quotes: XApiV2Provider.metric(raw.public_metrics, "quote_count"),
        bookmarks: XApiV2Provider.metric(raw.public_metrics, "bookmark_count"),
        impressions: XApiV2Provider.metric(raw.public_metrics, "impression_count"),
      },
      outbound_urls: [...new Set(outbound)].slice(0, 8),
      media: attached.slice(0, 4),
      is_reply: referenced.some((r) => r.type === "replied_to"),
      is_repost: referenced.some((r) => r.type === "retweeted" || r.type === "reposted"),
      is_quote: referenced.some((r) => r.type === "quoted"),
      lang: raw.lang ?? null,
    };
  }

  private static collect(json: RawResponse): XPost[] {
    const users = new Map((json.includes?.users ?? []).map((u) => [u.id, u]));
    const media = new Map((json.includes?.media ?? []).map((m) => [m.media_key, m]));
    const rows = Array.isArray(json.data) ? json.data : json.data ? [json.data] : [];
    return rows.map((row) => XApiV2Provider.toPost(row, users, media));
  }

  // -------------------------------------------------------------------------

  async getUser(username: string): Promise<XUser | null> {
    try {
      const json = await this.request(`/2/users/by/username/${encodeURIComponent(username)}`, {
        "user.fields": USER_FIELDS,
      });
      const raw = json.data as unknown as RawUser | undefined;
      return raw?.id ? XApiV2Provider.toUser(raw) : null;
    } catch (err) {
      // A missing or suspended handle is a normal answer, not a failure.
      if (err instanceof XApiError && err.status === 404) return null;
      throw err;
    }
  }

  async getUserPosts(userId: string, options: XTimelineOptions = {}): Promise<XPost[]> {
    const exclude = [
      options.excludeReplies === false ? null : "replies",
      options.excludeReposts === false ? null : "retweets",
    ].filter(Boolean) as string[];

    const json = await this.request(`/2/users/${encodeURIComponent(userId)}/tweets`, {
      max_results: String(Math.min(Math.max(options.maxResults ?? 20, 5), 100)),
      "post.fields": POST_FIELDS,
      "user.fields": USER_FIELDS,
      "media.fields": MEDIA_FIELDS,
      expansions: EXPANSIONS,
      exclude: exclude.length ? exclude.join(",") : undefined,
      // since_id makes the sync incremental: only what arrived since last time.
      since_id: options.sinceId ?? undefined,
    });
    return XApiV2Provider.collect(json);
  }

  async searchPosts(query: string, options: XSearchOptions = {}): Promise<XPost[]> {
    const json = await this.request("/2/tweets/search/recent", {
      query: query.slice(0, 512),
      max_results: String(Math.min(Math.max(options.maxResults ?? 20, 10), 100)),
      "post.fields": POST_FIELDS,
      "user.fields": USER_FIELDS,
      "media.fields": MEDIA_FIELDS,
      expansions: EXPANSIONS,
    });
    return XApiV2Provider.collect(json);
  }

  async getPost(postId: string): Promise<XPost | null> {
    try {
      const json = await this.request(`/2/tweets/${encodeURIComponent(postId)}`, {
        "post.fields": POST_FIELDS,
        "user.fields": USER_FIELDS,
        "media.fields": MEDIA_FIELDS,
        expansions: EXPANSIONS,
      });
      return XApiV2Provider.collect(json)[0] ?? null;
    } catch (err) {
      if (err instanceof XApiError && err.status === 404) return null;
      throw err;
    }
  }

  /**
   * Thread retrieval via the `conversation_id:` search operator. Recent search
   * only covers the last 7 days, so older threads return whatever is still in
   * the window — the caller reports the count rather than implying completeness.
   */
  async getThread(conversationId: string, options: XSearchOptions = {}): Promise<XPost[]> {
    const posts = await this.searchPosts(`conversation_id:${conversationId}`, {
      maxResults: options.maxResults ?? 50,
    });
    return posts.sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
}
