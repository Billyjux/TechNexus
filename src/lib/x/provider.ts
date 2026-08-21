/**
 * X provider contract.
 *
 * Nothing outside `src/lib/x` may import the API implementation directly — the
 * ingestion engine, routes and pages all depend on this interface, so the
 * transport can be swapped (different API version, a proxy, a recorded fixture)
 * without touching feature code.
 *
 * Only public, read-only endpoints of the official X API are modelled here.
 * There is deliberately no scraping path and no write capability.
 */

export interface XUser {
  id: string;
  username: string;
  name: string;
  verified: boolean;
  description: string | null;
  profile_image_url: string | null;
  followers: number | null;
  profile_url: string;
}

export interface XPostMediaRef {
  url: string;
  type: string;
  alt: string | null;
}

export interface XPost {
  id: string;
  text: string;
  created_at: string;
  author_id: string;
  /** Present when the author was returned in `includes.users`. */
  author_username: string | null;
  author_name: string | null;
  author_verified: boolean | null;
  conversation_id: string;
  metrics: {
    likes: number;
    reposts: number;
    replies: number;
    quotes: number;
    bookmarks: number;
    impressions: number;
  };
  /** Expanded (not t.co) outbound links found in the post entities. */
  outbound_urls: string[];
  media: XPostMediaRef[];
  is_reply: boolean;
  is_repost: boolean;
  is_quote: boolean;
  lang: string | null;
}

export interface XRateLimitState {
  /** Requests permitted in the current window, as reported by the API. */
  limit: number | null;
  remaining: number | null;
  /** When the window resets. */
  reset_at: string | null;
  /** Set after a 429 until `reset_at` passes. */
  limited: boolean;
}

export interface XTimelineOptions {
  /** Only return posts newer than this post id — the incremental sync key. */
  sinceId?: string | null;
  maxResults?: number;
  excludeReplies?: boolean;
  excludeReposts?: boolean;
}

export interface XSearchOptions {
  maxResults?: number;
}

export interface XProvider {
  readonly name: string;
  /** False when no credentials are configured; every call then returns empty. */
  readonly live: boolean;

  getUser(username: string): Promise<XUser | null>;
  getUserPosts(userId: string, options?: XTimelineOptions): Promise<XPost[]>;
  searchPosts(query: string, options?: XSearchOptions): Promise<XPost[]>;
  getPost(postId: string): Promise<XPost | null>;
  /** All retrievable posts in a conversation, oldest first. */
  getThread(conversationId: string, options?: XSearchOptions): Promise<XPost[]>;

  /** Latest known quota state, for SOURCE HEALTH. Null if nothing observed yet. */
  rateLimitState(): XRateLimitState | null;
}

export class XNotConfiguredError extends Error {
  readonly status = 503;
  readonly code = "X_NOT_CONFIGURED";
  constructor() {
    super("X API is not configured. Set X_BEARER_TOKEN to enable X intelligence.");
    this.name = "XNotConfiguredError";
  }
}

export class XRateLimitError extends Error {
  readonly status = 429;
  readonly code = "X_RATE_LIMITED";
  constructor(readonly resetAt: string | null) {
    super(
      resetAt
        ? `X API rate limit reached. Resets at ${resetAt}.`
        : "X API rate limit reached.",
    );
    this.name = "XRateLimitError";
  }
}

export class XApiError extends Error {
  readonly code = "X_API_ERROR";
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "XApiError";
  }
}
