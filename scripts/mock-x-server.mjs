/**
 * Standalone mock of the X API v2, for end-to-end testing without credentials.
 *
 *   node scripts/mock-x-server.mjs [port]
 *
 * Point the app at it with:
 *   X_BEARER_TOKEN=mock-token
 *   X_API_BASE_URL=http://127.0.0.1:3999
 *
 * Serves fixture accounts and posts in the real response shape. This exists so
 * the full path — add account → sync → normalize → cluster → render — can be
 * exercised locally. It is a test harness, never wired into the app itself.
 */
import { createServer } from "node:http";

const PORT = Number(process.argv[2] || 3999);

const USERS = {
  mockroboticsco: {
    id: "1000000000000000001",
    username: "MockRoboticsCo",
    name: "Mock Robotics Co",
    verified: true,
    description: "Fixture account for local testing",
    profile_image_url: "https://example.invalid/a.png",
    public_metrics: { followers_count: 84210 },
  },
  mocksiliconlab: {
    id: "1000000000000000002",
    username: "MockSiliconLab",
    name: "Mock Silicon Lab",
    verified: false,
    description: "Fixture account for local testing",
    profile_image_url: "https://example.invalid/b.png",
    public_metrics: { followers_count: 12034 },
  },
};

const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

const POSTS = {
  "1000000000000000001": [
    {
      id: "1900000000000000011",
      text: "Our new humanoid joint module delivers 120 Nm peak at 2.4 kg. Quasi-direct-drive BLDC, dual encoders, field-oriented control running at 20 kHz on an STM32G4 co-located with the motor. Joint state goes out over CAN FD at 1 kHz. Full teardown and control loop details:",
      created_at: hoursAgo(2),
      author_id: "1000000000000000001",
      conversation_id: "1900000000000000011",
      lang: "en",
      public_metrics: {
        like_count: 3120, repost_count: 640, reply_count: 88,
        quote_count: 51, bookmark_count: 430, impression_count: 184000,
      },
      entities: {
        urls: [{ url: "https://t.co/x1", expanded_url: "https://blogs.nvidia.com/blog/robotics-joint-module/" }],
      },
      attachments: { media_keys: ["m1"] },
      referenced_posts: [],
    },
    {
      id: "1900000000000000012",
      text: "Thrilled to announce that our simulation stack now supports contact-rich manipulation out of the box. Incredible work by the team. More soon!",
      created_at: hoursAgo(9),
      author_id: "1000000000000000001",
      conversation_id: "1900000000000000012",
      lang: "en",
      public_metrics: {
        like_count: 410, repost_count: 42, reply_count: 15,
        quote_count: 3, bookmark_count: 28, impression_count: 21000,
      },
      entities: { urls: [] },
      referenced_posts: [],
    },
    {
      id: "1900000000000000013",
      text: "ROS 2 integration for the joint module is up. rclcpp lifecycle node, ros2_control hardware interface, 1 kHz update. Repo is Apache 2.0.",
      created_at: hoursAgo(20),
      author_id: "1000000000000000001",
      conversation_id: "1900000000000000011",
      lang: "en",
      public_metrics: {
        like_count: 880, repost_count: 190, reply_count: 24,
        quote_count: 11, bookmark_count: 160, impression_count: 48000,
      },
      entities: { urls: [{ url: "https://t.co/x2", expanded_url: "https://github.com/example/joint-ros2" }] },
      referenced_posts: [{ type: "replied_to", id: "1900000000000000011" }],
    },
  ],
  "1000000000000000002": [
    {
      id: "1900000000000000021",
      text: "Taping out a 22 nm mixed-signal part with an integrated CORDIC block for FOC math. Current loop math moves off the CPU entirely — 8 us end to end.",
      created_at: hoursAgo(5),
      author_id: "1000000000000000002",
      conversation_id: "1900000000000000021",
      lang: "en",
      public_metrics: {
        like_count: 640, repost_count: 120, reply_count: 31,
        quote_count: 8, bookmark_count: 95, impression_count: 33000,
      },
      entities: { urls: [] },
      referenced_posts: [],
    },
  ],
};

const MEDIA = [
  { media_key: "m1", type: "photo", url: "https://example.invalid/joint.jpg", alt_text: "Joint module cutaway" },
];

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  const headers = {
    "content-type": "application/json",
    "x-rate-limit-limit": "300",
    "x-rate-limit-remaining": "287",
    "x-rate-limit-reset": String(Math.floor(Date.now() / 1000) + 780),
  };

  if (!req.headers.authorization?.startsWith("Bearer ")) {
    res.writeHead(401, headers);
    res.end(JSON.stringify({ title: "Unauthorized" }));
    return;
  }

  if (url.pathname.startsWith("/2/users/by/username/")) {
    const handle = decodeURIComponent(url.pathname.split("/").pop() ?? "").toLowerCase();
    const user = USERS[handle];
    res.writeHead(200, headers);
    res.end(JSON.stringify(user ? { data: user } : { errors: [{ detail: "Could not find user" }] }));
    return;
  }

  const timeline = /^\/2\/users\/(\d+)\/tweets$/.exec(url.pathname);
  if (timeline) {
    const posts = POSTS[timeline[1]] ?? [];
    const user = Object.values(USERS).find((u) => u.id === timeline[1]);
    res.writeHead(200, headers);
    res.end(JSON.stringify({
      data: posts,
      includes: { users: user ? [user] : [], media: MEDIA },
      meta: { result_count: posts.length },
    }));
    return;
  }

  if (url.pathname === "/2/tweets/search/recent") {
    const query = url.searchParams.get("query") ?? "";
    const convo = /conversation_id:(\d+)/.exec(query)?.[1];
    const all = Object.values(POSTS).flat();
    const matched = convo ? all.filter((p) => p.conversation_id === convo) : all.slice(0, 5);
    res.writeHead(200, headers);
    res.end(JSON.stringify({
      data: matched,
      includes: { users: Object.values(USERS), media: MEDIA },
      meta: { result_count: matched.length },
    }));
    return;
  }

  res.writeHead(404, headers);
  res.end(JSON.stringify({ errors: [{ detail: "not found" }] }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Mock X API listening on http://127.0.0.1:${PORT}`);
  console.log(`Accounts: ${Object.values(USERS).map((u) => "@" + u.username).join(", ")}`);
});
