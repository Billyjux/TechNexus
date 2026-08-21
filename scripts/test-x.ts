/**
 * X integration test.
 *
 *   npm run test:x
 *
 * Exercises the whole X path without X credentials by standing up a local mock
 * that speaks the X API v2 response shape, then pointing the real provider at
 * it. That verifies request construction, auth header, field parsing,
 * rate-limit handling and 429 behaviour, followed by normalization into an
 * Article and cross-source clustering with a real RSS item.
 *
 * The fixtures below are test data, not content shown anywhere in the app.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

// --- mock X API -------------------------------------------------------------

const MOCK_USER = {
  id: "1234567890",
  username: "MockRoboticsCo",
  name: "Mock Robotics Co",
  verified: true,
  description: "Test fixture account",
  profile_image_url: "https://example.invalid/avatar.png",
  public_metrics: { followers_count: 12345 },
};

/** A post that links to a real article URL, so the hard-link cluster path runs. */
const LINKED_ARTICLE_URL = "https://blogs.nvidia.com/blog/example-robotics-platform/";

const MOCK_POSTS = [
  {
    id: "1900000000000000001",
    text: "Our new joint module hits 120 Nm at 2.4 kg using a quasi-direct-drive BLDC and on-joint FOC on an STM32G4. Full write-up:",
    created_at: new Date(Date.now() - 3600_000).toISOString(),
    author_id: MOCK_USER.id,
    conversation_id: "1900000000000000001",
    lang: "en",
    public_metrics: {
      like_count: 4200,
      repost_count: 810,
      reply_count: 96,
      quote_count: 43,
      bookmark_count: 512,
      impression_count: 220000,
    },
    entities: {
      urls: [
        { url: "https://t.co/abc123", expanded_url: LINKED_ARTICLE_URL },
        { url: "https://t.co/shortonly" }, // t.co with no expansion — must be dropped
      ],
    },
    attachments: { media_keys: ["media_1"] },
    referenced_posts: [],
  },
  {
    id: "1900000000000000002",
    text: "Reposting someone else's announcement",
    created_at: new Date(Date.now() - 7200_000).toISOString(),
    author_id: MOCK_USER.id,
    conversation_id: "1900000000000000002",
    public_metrics: { like_count: 3, repost_count: 0, reply_count: 0, quote_count: 0 },
    // A repost carries no new text of its own and must be skipped.
    referenced_posts: [{ type: "retweeted", id: "1899999999999999999" }],
  },
];

const MOCK_MEDIA = [
  { media_key: "media_1", type: "photo", url: "https://example.invalid/joint.jpg", alt_text: "Joint module" },
];

let rateLimitRemaining = 42;
/** Flip to make the next request return 429, exercising the cooldown path. */
let forceRateLimit = false;
let lastRequest: { path: string; auth: string | undefined } | null = null;

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  lastRequest = { path: url.pathname + url.search, auth: req.headers.authorization };

  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-rate-limit-limit": "300",
    "x-rate-limit-remaining": String(rateLimitRemaining),
    "x-rate-limit-reset": String(Math.floor(Date.now() / 1000) + 900),
  };

  if (forceRateLimit) {
    res.writeHead(429, headers);
    res.end(JSON.stringify({ title: "Too Many Requests" }));
    return;
  }

  rateLimitRemaining = Math.max(0, rateLimitRemaining - 1);

  if (url.pathname.startsWith("/2/users/by/username/")) {
    const handle = decodeURIComponent(url.pathname.split("/").pop() ?? "");
    if (handle.toLowerCase() !== MOCK_USER.username.toLowerCase()) {
      res.writeHead(200, headers);
      res.end(JSON.stringify({ errors: [{ detail: "Could not find user" }] }));
      return;
    }
    res.writeHead(200, headers);
    res.end(JSON.stringify({ data: MOCK_USER }));
    return;
  }

  if (/^\/2\/users\/\d+\/tweets$/.test(url.pathname)) {
    res.writeHead(200, headers);
    res.end(
      JSON.stringify({
        data: MOCK_POSTS,
        includes: { users: [MOCK_USER], media: MOCK_MEDIA },
        meta: { result_count: MOCK_POSTS.length },
      }),
    );
    return;
  }

  if (url.pathname === "/2/tweets/search/recent") {
    res.writeHead(200, headers);
    res.end(
      JSON.stringify({
        data: [MOCK_POSTS[0]],
        includes: { users: [MOCK_USER], media: MOCK_MEDIA },
        meta: { result_count: 1 },
      }),
    );
    return;
  }

  res.writeHead(404, headers);
  res.end(JSON.stringify({ errors: [{ detail: "not found" }] }));
});

// --- test run ---------------------------------------------------------------

let passed = 0;
let failed = 0;

function check(label: string, condition: boolean, detail = "") {
  if (condition) {
    passed++;
    console.log(`OK   ${label}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed++;
    console.log(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  // Env must be set before the modules that read it are imported.
  process.env.X_BEARER_TOKEN = "test-bearer-token";
  process.env.X_API_BASE_URL = `http://127.0.0.1:${port}`;

  const { XApiV2Provider } = await import("../src/lib/x/api-v2");
  const { normalizeXPost, xMeta } = await import("../src/lib/x/normalize");
  const { MemoryStore } = await import("../src/lib/db/memory-store");
  const { clusterArticles } = await import("../src/lib/intelligence/events");
  const { canonicalizeUrl, hashString } = await import("../src/lib/utils");
  const { XRateLimitError } = await import("../src/lib/x/provider");
  const { xSourceId } = await import("../src/lib/x/watchlist");
  const type = await import("../src/lib/types");
  void type;

  const provider = new XApiV2Provider("test-bearer-token");

  console.log("\n--- PROVIDER: user lookup ---");
  const user = await provider.getUser("MockRoboticsCo");
  check("getUser resolves the handle", user?.id === MOCK_USER.id, user?.username);
  check("bearer token is sent", lastRequest?.auth === "Bearer test-bearer-token");
  check("user.fields requested", (lastRequest?.path ?? "").includes("user.fields="));
  check("verified flag parsed", user?.verified === true);
  check("profile url built", user?.profile_url === "https://x.com/MockRoboticsCo");

  const missing = await provider.getUser("DoesNotExistHandle");
  check("unknown handle returns null (not a throw)", missing === null);

  console.log("\n--- PROVIDER: timeline ---");
  const posts = await provider.getUserPosts(MOCK_USER.id, { maxResults: 20, sinceId: "1800" });
  check("timeline returns posts", posts.length === 2, `${posts.length} posts`);
  check("since_id forwarded", (lastRequest?.path ?? "").includes("since_id=1800"));
  check("reposts/replies excluded via query", (lastRequest?.path ?? "").includes("exclude="));
  check("expansions requested", (lastRequest?.path ?? "").includes("expansions=author_id"));

  const first = posts[0];
  check("author joined from includes", first.author_username === MOCK_USER.username);
  check("metrics parsed", first.metrics.likes === 4200 && first.metrics.reposts === 810,
    `${first.metrics.likes} likes / ${first.metrics.reposts} reposts`);
  check("t.co links dropped, expanded kept",
    first.outbound_urls.length === 1 && first.outbound_urls[0] === LINKED_ARTICLE_URL);
  check("media attached", first.media.length === 1 && first.media[0].alt === "Joint module");
  check("repost flagged on second post", posts[1].is_repost === true);

  console.log("\n--- PROVIDER: rate limits ---");
  const rl = provider.rateLimitState();
  check("rate limit headers captured", rl?.limit === 300 && typeof rl?.remaining === "number",
    `limit=${rl?.limit} remaining=${rl?.remaining}`);

  forceRateLimit = true;
  let threw429 = false;
  try {
    await provider.getUserPosts(MOCK_USER.id);
  } catch (err) {
    threw429 = err instanceof XRateLimitError;
  }
  check("429 raises XRateLimitError", threw429);
  check("provider marks itself rate limited", provider.rateLimitState()?.limited === true);

  // The provider must now refuse locally without spending another request.
  const before = lastRequest?.path;
  let refusedLocally = false;
  try {
    await provider.getUserPosts(MOCK_USER.id);
  } catch (err) {
    refusedLocally = err instanceof XRateLimitError;
  }
  check("cooldown short-circuits without a request",
    refusedLocally && lastRequest?.path === before);
  forceRateLimit = false;

  console.log("\n--- NORMALIZATION ---");
  const source = {
    id: xSourceId(MOCK_USER.username),
    name: `@${MOCK_USER.username}`,
    url: `https://x.com/${MOCK_USER.username}`,
    rss_url: null,
    source_type: "X" as const,
    category: "ROBOTICS" as const,
    logo: "MOCK",
    enabled: true,
    last_synced: null,
    status: "IDLE" as const,
    last_error: null,
    article_count: 0,
    weight: 0.82,
    priority: true,
    x_user_id: MOCK_USER.id,
    x_username: MOCK_USER.username,
    x_display_name: MOCK_USER.name,
    x_profile_url: `https://x.com/${MOCK_USER.username}`,
    x_verified: true,
  };

  const normalized = normalizeXPost(first, source);
  check("post normalizes to an Article", normalized !== null);
  const article = normalized!.article;
  check("source_type is X", article.source_type === "X");
  check("url points at the post",
    article.url.includes(`/${MOCK_USER.username}/status/${first.id}`), article.url);
  check("title derived from post text", article.title.length > 10 && article.title.length <= 150,
    article.title);
  check("classified into a category", Boolean(article.category), article.category);
  check("technology tags extracted", article.tags.length > 0, article.tags.join(" · "));
  check("STM32 detected in tags", article.tags.includes("STM32"));
  check("FOC detected in tags", article.tags.includes("FOC"));
  check("importance scored", article.importance_score > 0 && article.importance_score <= 100,
    `signal ${article.importance_score}`);
  check("X payload stored in metadata", xMeta(article)?.post_id === first.id);
  check("engagement carried through", xMeta(article)?.metrics.likes === 4200);
  check("outbound link retained", normalized!.outboundHashes.length === 1);
  check("reposts are skipped", normalizeXPost(posts[1], source) === null);

  console.log("\n--- CLUSTERING: X post + linked article ---");
  const store = new MemoryStore();
  const now = new Date().toISOString();
  // A real-shaped RSS article at exactly the URL the post links to.
  const linkedArticle = {
    id: "art_linked_fixture",
    title: "Example robotics platform announced with new joint module",
    url: canonicalizeUrl(LINKED_ARTICLE_URL),
    source_id: "nvidia-blog",
    source_name: "NVIDIA Blog",
    author: null,
    published_at: new Date(Date.now() - 1800_000).toISOString(),
    description: "Announcement of a robotics platform.",
    content: "Announcement of a robotics platform with a new joint module.",
    image_url: null,
    category: "ROBOTICS" as const,
    tags: ["ACTUATORS", "NVIDIA"],
    importance_score: 70,
    ai_summary: null,
    url_hash: hashString(canonicalizeUrl(LINKED_ARTICLE_URL)),
    is_demo: false,
    source_type: "WEBSITE" as const,
    metadata: {},
    event_id: null,
    created_at: now,
    updated_at: now,
  };

  await store.insertArticles([article, linkedArticle]);
  const corpus = await store.listArticles({ limit: 100 });
  const { events, assignments } = clusterArticles(corpus.items);

  check("hard link produced an event", events.length >= 1, `${events.length} event(s)`);
  const event = events[0];
  if (event) {
    check("both items clustered", event.member_count === 2, `${event.member_count} members`);
    check("event spans X and COMPANY",
      event.source_types.includes("X") && event.source_types.includes("WEBSITE"),
      event.source_types.join("/"));
    check("first-party presence marks it CONFIRMED", event.verification === "CONFIRMED",
      event.verification);
    check("event titled from the non-X member", event.title === linkedArticle.title, event.title);
    check("assignments cover both", assignments.size === 2);
  }

  console.log("\n--- CLUSTERING: hard link only (no lexical overlap) ---");
  // Isolates the outbound-link path. The two items share no meaningful headline
  // words, tags or organisations, so the ONLY thing that can join them is the
  // link — and the link is written in a non-canonical form (www., tracking
  // params, trailing slash) that must be normalized before hashing.
  const RAW_LINK = "https://www.example-robotics.invalid/news/alpha-release/?utm_source=twitter&utm_campaign=launch";
  const CANONICAL_LINK = canonicalizeUrl(RAW_LINK);
  check("fixture link is genuinely non-canonical", RAW_LINK !== CANONICAL_LINK, CANONICAL_LINK);

  const linkOnlyPost = {
    id: "1900000000000000003",
    text: "Something we have been quietly working on for eighteen months. Details:",
    created_at: new Date(Date.now() - 5400_000).toISOString(),
    author_id: MOCK_USER.id,
    author_username: MOCK_USER.username,
    author_name: MOCK_USER.name,
    author_verified: true,
    conversation_id: "1900000000000000003",
    metrics: { likes: 10, reposts: 2, replies: 1, quotes: 0, bookmarks: 0, impressions: 900 },
    outbound_urls: [RAW_LINK],
    media: [],
    is_reply: false,
    is_repost: false,
    is_quote: false,
    lang: "en",
  };

  const linkOnlyArticle = {
    ...linkedArticle,
    id: "art_linkonly_fixture",
    title: "Wafer-level packaging yields improve at the Dresden fabrication plant",
    url: CANONICAL_LINK,
    url_hash: hashString(CANONICAL_LINK),
    source_id: "semiengineering",
    source_name: "Semiconductor Engineering",
    category: "SEMICONDUCTORS" as const,
    tags: ["FOUNDRY", "PACKAGING"],
    published_at: new Date(Date.now() - 5000_000).toISOString(),
    source_type: "RSS" as const,
  };

  const linkOnlyNormalized = normalizeXPost(linkOnlyPost, source);
  // Clustered directly rather than through a store: MemoryStore deliberately
  // keeps its state on globalThis, so a second instance would still see the
  // articles inserted above and this case would not be isolated.
  const isolated = clusterArticles([linkOnlyNormalized!.article, linkOnlyArticle]);

  check("non-canonical outbound link still clusters", isolated.events.length === 1,
    `${isolated.events.length} event(s)`);
  if (isolated.events[0]) {
    check("link-only cluster has both members", isolated.events[0].member_count === 2);
    check("X + news is CORROBORATED, not CONFIRMED",
      isolated.events[0].verification === "CORROBORATED", isolated.events[0].verification);
  }

  console.log("\n--- VERIFICATION STATES ---");
  const { verificationFor } = await import("../src/lib/intelligence/events");
  check("X alone stays EARLY_SIGNAL", verificationFor(["X"]) === "EARLY_SIGNAL");
  check("X + X still EARLY_SIGNAL", verificationFor(["X", "X"]) === "EARLY_SIGNAL");
  check("X + news is CORROBORATED", verificationFor(["X", "RSS"]) === "CORROBORATED");
  check("X + company is CONFIRMED", verificationFor(["X", "WEBSITE"]) === "CONFIRMED");
  check("X + arXiv is CONFIRMED", verificationFor(["X", "ARXIV"]) === "CONFIRMED");

  server.close();
  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  server.close();
  process.exit(1);
});
