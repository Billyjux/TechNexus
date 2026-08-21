import { XMLParser } from "fast-xml-parser";

import { stripHtml } from "@/lib/utils";

/** A feed item after parsing, before normalization into an Article. */
export interface ParsedItem {
  title: string;
  link: string;
  description: string;
  content: string;
  published_at: string | null;
  author: string | null;
  categories: string[];
  image_url: string | null;
  /** arXiv only — used to build research_papers rows. */
  arxiv_id: string | null;
}

export interface ParsedFeed {
  title: string;
  items: ParsedItem[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: true,
  parseTagValue: false,
  parseAttributeValue: false,
  // Keep namespace prefixes (dc:creator, content:encoded, media:content) intact.
  removeNSPrefix: false,
  processEntities: true,
});

type Node = unknown;

/** Feed elements can be a string, a number, a CDATA object, or an array. */
function text(node: Node): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "boolean") return String(node);
  if (Array.isArray(node)) return text(node[0]);
  if (typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if ("#text" in obj) return text(obj["#text"]);
    if ("@_href" in obj) return String(obj["@_href"]);
    if ("@_url" in obj) return String(obj["@_url"]);
  }
  return "";
}

function asArray<T>(node: T | T[] | undefined | null): T[] {
  if (node == null) return [];
  return Array.isArray(node) ? node : [node];
}

function firstOf(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (obj[key] != null) return obj[key];
  }
  return undefined;
}

/** RFC-822 and ISO-8601 both appear in the wild; Date handles each. */
function parseDate(raw: string): string | null {
  if (!raw) return null;
  const d = new Date(raw.trim());
  if (Number.isNaN(d.getTime())) return null;
  // Reject absurd dates (some feeds emit year 1970 or far-future placeholders).
  const year = d.getUTCFullYear();
  if (year < 1995 || year > new Date().getUTCFullYear() + 1) return null;
  return d.toISOString();
}

/** Atom links: prefer rel="alternate", else the first href. */
function atomLink(node: Node): string {
  const links = asArray(node as Record<string, unknown> | Record<string, unknown>[]);
  const alternate = links.find(
    (l) => typeof l === "object" && l && (l as Record<string, unknown>)["@_rel"] === "alternate",
  );
  const chosen = alternate ?? links[0];
  if (!chosen) return "";
  if (typeof chosen === "string") return chosen;
  const obj = chosen as Record<string, unknown>;
  return String(obj["@_href"] ?? obj["#text"] ?? "");
}

function extractImage(entry: Record<string, unknown>, html: string): string | null {
  const candidates = [
    entry["media:content"],
    entry["media:thumbnail"],
    entry["enclosure"],
    entry["image"],
  ];
  for (const candidate of candidates) {
    for (const node of asArray(candidate as Record<string, unknown>)) {
      if (!node) continue;
      if (typeof node === "string") {
        if (/^https?:\/\//.test(node)) return node;
        continue;
      }
      const obj = node as Record<string, unknown>;
      const url = String(obj["@_url"] ?? obj["@_href"] ?? obj["#text"] ?? "");
      const type = String(obj["@_type"] ?? "");
      if (url && (!type || type.startsWith("image"))) return url;
    }
  }
  const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  return match ? match[1] : null;
}

function extractCategories(entry: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const node of asArray(entry["category"])) {
    if (typeof node === "string") {
      out.push(node);
    } else if (node && typeof node === "object") {
      const obj = node as Record<string, unknown>;
      const value = String(obj["@_term"] ?? obj["@_label"] ?? obj["#text"] ?? "");
      if (value) out.push(value);
    }
  }
  for (const node of asArray(entry["dc:subject"])) {
    const value = text(node);
    if (value) out.push(value);
  }
  return out
    .map((c) => c.trim())
    .filter((c) => c.length > 1 && c.length < 48)
    .slice(0, 12);
}

const ARXIV_ID = /arxiv\.org\/abs\/([0-9]{4}\.[0-9]{4,5}(v\d+)?)/i;

function normalizeItem(entry: Record<string, unknown>, isAtom: boolean): ParsedItem | null {
  const title = stripHtml(text(firstOf(entry, ["title"])));
  if (!title) return null;

  const link = isAtom
    ? atomLink(entry["link"]) || text(entry["id"])
    : text(firstOf(entry, ["link", "guid", "id"]));
  if (!link || !/^https?:\/\//i.test(link)) return null;

  const rawContent = text(
    firstOf(entry, ["content:encoded", "content", "description", "summary"]),
  );
  const rawSummary = text(firstOf(entry, ["description", "summary", "content"]));

  const author =
    stripHtml(
      text(firstOf(entry, ["dc:creator", "author"])) ||
        text((entry["author"] as Record<string, unknown>)?.["name"]),
    ) || null;

  const published =
    parseDate(text(firstOf(entry, ["pubDate", "published", "dc:date", "updated", "date"]))) ??
    null;

  return {
    title,
    link,
    description: stripHtml(rawSummary).slice(0, 1200),
    content: stripHtml(rawContent).slice(0, 12000),
    published_at: published,
    author: author && author.length < 120 ? author : null,
    categories: extractCategories(entry),
    image_url: extractImage(entry, rawContent),
    arxiv_id: ARXIV_ID.exec(link)?.[1] ?? null,
  };
}

/**
 * Parses RSS 2.0, RDF/RSS 1.0 and Atom into a single shape. Returns an empty
 * item list rather than throwing on partially malformed feeds — one bad entry
 * should not lose the other 29.
 */
export function parseFeed(xml: string): ParsedFeed {
  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`XML parse failed: ${(err as Error).message}`);
  }

  const rss = doc["rss"] as Record<string, unknown> | undefined;
  const rdf = (doc["rdf:RDF"] ?? doc["RDF"]) as Record<string, unknown> | undefined;
  const feed = doc["feed"] as Record<string, unknown> | undefined;

  let rawItems: unknown[] = [];
  let feedTitle = "";
  let isAtom = false;

  if (rss) {
    const channel = (rss["channel"] ?? {}) as Record<string, unknown>;
    feedTitle = stripHtml(text(channel["title"]));
    rawItems = asArray(channel["item"]);
  } else if (rdf) {
    const channel = (rdf["channel"] ?? {}) as Record<string, unknown>;
    feedTitle = stripHtml(text(channel["title"]));
    rawItems = asArray(rdf["item"]);
  } else if (feed) {
    isAtom = true;
    feedTitle = stripHtml(text(feed["title"]));
    rawItems = asArray(feed["entry"]);
  } else {
    throw new Error("Unrecognized feed format (no <rss>, <rdf:RDF> or <feed> root)");
  }

  const items: ParsedItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    try {
      const item = normalizeItem(raw as Record<string, unknown>, isAtom);
      if (item) items.push(item);
    } catch {
      // Skip the individual entry; keep the rest of the feed.
    }
  }

  return { title: feedTitle, items };
}
