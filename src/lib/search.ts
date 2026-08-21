import { CATEGORIES } from "@/lib/categories";
import { KNOWN_TAGS, tagKind, type TagKind } from "@/lib/ingest/classify";
import { TECH_NODES } from "@/lib/knowledge/graph";
import type { Source, TechEvent } from "@/lib/types";

/**
 * Search vocabulary and entity resolution.
 *
 * The registries here are the ones that already exist — `KNOWN_TAGS` from the
 * classifier, `CATEGORIES`, `TECH_NODES`, and the live source list. Nothing is
 * re-listed: `tagKind()` remains the sole authority on whether a tag names an
 * organisation, and this module never second-guesses it.
 */

/** The result kinds a search can be narrowed to. */
export const SEARCH_KINDS = [
  "all",
  "article",
  "technology",
  "organization",
  "event",
  "paper",
] as const;

export type SearchKind = (typeof SEARCH_KINDS)[number];

export function isSearchKind(value: string | undefined): value is SearchKind {
  return SEARCH_KINDS.includes((value ?? "") as SearchKind);
}

/**
 * Strips characters that cannot survive the trip to Postgres.
 *
 * PostgREST sends RPC arguments as JSON, and Postgres rejects U+0000 in a
 * JSON string outright — "unsupported Unicode escape sequence". A query
 * containing a NUL therefore failed the RPC and fell through to the ILIKE
 * fallback, which returned nothing: search appeared to work and silently found
 * no results. Other C0 control characters carry no search meaning either.
 *
 * Applied where query text enters the store, so every caller — the search
 * page, the palette, the feed filter — is covered by one rule.
 */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizeQuery(query: string): string {
  return query.replace(CONTROL_CHARS, " ").trim();
}

// ---------------------------------------------------------------------------
// Entity resolution
// ---------------------------------------------------------------------------

export interface ResolvedEntity {
  /** The canonical tag, exactly as stored in `article_tags`. */
  tag: string;
  kind: TagKind;
  /** True when the query matched the whole tag rather than part of it. */
  exact: boolean;
}

/** Canonical tags, indexed by their lowercase form. */
const TAG_BY_LOWER = new Map(KNOWN_TAGS.map((tag) => [tag.toLowerCase(), tag]));

/**
 * Resolves a free-text query to a known tag.
 *
 * Exact matches only, plus a single unambiguous containment fallback: typing
 * "raspberry" should reach RASPBERRY PI, but a query matching several tags
 * resolves to none rather than picking one arbitrarily. There is no fuzzy
 * matching here by design — a wrong entity page is worse than no entity page,
 * and the article results are shown regardless.
 */
export function resolveEntity(query: string): ResolvedEntity | null {
  const trimmed = query.trim();
  if (trimmed.length < 2) return null;

  const lower = trimmed.toLowerCase();
  const exact = TAG_BY_LOWER.get(lower);
  if (exact) return { tag: exact, kind: tagKind(exact), exact: true };

  // Underscored category ids ("PHYSICAL_AI") are emitted as tags with spaces.
  const spaced = TAG_BY_LOWER.get(lower.replace(/[_-]+/g, " "));
  if (spaced) return { tag: spaced, kind: tagKind(spaced), exact: true };

  // Containment runs in two directions, with different rules.
  //
  // "query is part of a tag" is safe at any length — "nvid" should reach
  // NVIDIA. "tag is part of the query" is not: two-letter organisation tags
  // like TI and ST occur inside ordinary words, and without a floor the query
  // "'; drop table articles; --" resolves to Texas Instruments because
  // "articles" contains "ti". A tag must be substantial to be recognised
  // inside a longer phrase.
  const MIN_EMBEDDED_TAG_LENGTH = 4;
  const partial = [...TAG_BY_LOWER.entries()].filter(
    ([key]) =>
      key.includes(lower) ||
      (key.length >= MIN_EMBEDDED_TAG_LENGTH && lower.includes(key)),
  );
  if (partial.length === 1) {
    const [, tag] = partial[0];
    return { tag, kind: tagKind(tag), exact: false };
  }

  return null;
}

/** Canonical route for a resolved entity, by kind. */
export function entityHref(tag: string, kind: TagKind): string {
  if (kind === "organization") return `/organization/${encodeURIComponent(tag)}`;
  return `/technology/${encodeURIComponent(tag)}`;
}

/**
 * Where a tag chip anywhere in the product should link.
 *
 * The single rule for every tag chip, so no surface has to decide for itself:
 *
 *   organization  → /organization/[tag]
 *   technology    → /technology/[tag]
 *   category      → /topics/[slug], the established category page, which
 *                   carries the stream, signals, learning nodes and the
 *                   follow/mute controls that a category actually needs
 *   unknown       → /feed?tag=, the pre-existing safe behaviour
 *
 * `tagKind()` remains the authority; nothing here re-lists a vendor. The
 * fallback matters: `extractTags` can emit a label the registry has not caught
 * up with, and a chip that 404s would be worse than a filtered feed.
 */
export function tagHref(tag: string): string {
  if (!TAG_BY_LOWER.has(tag.toLowerCase())) {
    return `/feed?tag=${encodeURIComponent(tag)}`;
  }

  const kind = tagKind(tag);
  if (kind === "category") {
    // Category-kind tags are emitted with spaces ("PHYSICAL AI"); the topic
    // route uses the slug form of the category id.
    return `/topics/${tag.toLowerCase().replace(/\s+/g, "-")}`;
  }
  return entityHref(tag, kind);
}

// ---------------------------------------------------------------------------
// Event matching
// ---------------------------------------------------------------------------

/**
 * Whether an event matches a query.
 *
 * A pure predicate rather than a database filter: there are a handful of
 * events, and both stores can apply the identical rule in memory. That keeps
 * MemoryStore and SupabaseStore exactly equivalent, and it keeps arbitrary
 * query text out of a hand-built PostgREST filter — the hazard that already
 * shaped how signals and affinity are pruned.
 */
export function matchesEventQuery(event: TechEvent, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return false;

  if (event.title.toLowerCase().includes(needle)) return true;
  if (event.summary?.toLowerCase().includes(needle)) return true;
  if (event.tags.some((tag) => tag.toLowerCase().includes(needle))) return true;

  // A resolved entity matches its events even when the wording differs —
  // searching "nvidia" should reach an event tagged NVIDIA.
  const entity = resolveEntity(query);
  return entity ? event.tags.includes(entity.tag) : false;
}

// ---------------------------------------------------------------------------
// Autocomplete
// ---------------------------------------------------------------------------

export interface Suggestion {
  label: string;
  /** What the suggestion navigates to. */
  href: string;
  /** Rendered as the row's kind badge. */
  kind: "technology" | "organization" | "category" | "node" | "source";
  /** Secondary line — a description or count. */
  detail?: string;
}

/**
 * The complete suggestion vocabulary.
 *
 * Around 180 short strings drawn entirely from registries that already exist,
 * so this needs no storage and no search-history table. Built once per call
 * from static data plus the source list; filtering happens in the caller.
 */
export function buildSuggestions(sources: Source[] = []): Suggestion[] {
  const out: Suggestion[] = [];

  for (const tag of KNOWN_TAGS) {
    const kind = tagKind(tag);
    // Category-kind tags are surfaced through CATEGORIES below, which carries
    // a proper label and description; listing them twice would be noise.
    if (kind === "category") continue;
    out.push({
      label: tag,
      href: entityHref(tag, kind),
      kind: kind === "organization" ? "organization" : "technology",
    });
  }

  for (const meta of CATEGORIES) {
    out.push({
      label: meta.label,
      href: `/topics/${meta.id.toLowerCase().replace(/_/g, "-")}`,
      kind: "category",
      detail: meta.description,
    });
  }

  for (const node of TECH_NODES) {
    out.push({
      label: node.label,
      href: `/map?node=${node.id}`,
      kind: "node",
      detail: node.blurb,
    });
  }

  for (const source of sources) {
    out.push({
      label: source.name,
      href: `/feed?source=${source.id}`,
      kind: "source",
      detail: `${source.article_count} articles`,
    });
  }

  return out;
}

/**
 * Filters the vocabulary for a query.
 *
 * Deterministic and bounded: prefix matches rank above containment, then
 * shorter labels, then alphabetical. No scoring model, so the same query always
 * produces the same list in the same order.
 */
export function filterSuggestions(
  suggestions: Suggestion[],
  query: string,
  limit = 8,
): Suggestion[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 1) return [];

  return suggestions
    .map((s) => {
      const label = s.label.toLowerCase();
      if (label === needle) return { s, rank: 0 };
      if (label.startsWith(needle)) return { s, rank: 1 };
      if (label.includes(needle)) return { s, rank: 2 };
      return null;
    })
    .filter((entry): entry is { s: Suggestion; rank: number } => entry !== null)
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.s.label.length - b.s.label.length ||
        a.s.label.localeCompare(b.s.label),
    )
    .slice(0, limit)
    .map((entry) => entry.s);
}
