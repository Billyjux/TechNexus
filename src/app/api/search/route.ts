import { handleError, ok, requireUser } from "@/lib/api";
import { getStore } from "@/lib/db";
import { buildSuggestions, filterSuggestions } from "@/lib/search";

/**
 * Lexical article search backing the command palette.
 *
 * Deliberately does not call the AI re-ranker: the palette fires on every
 * keystroke, and paying a model per keystroke is exactly the cost pattern the
 * spec warns against. Semantic ranking lives on /search, which is explicit.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireUser();

    const url = new URL(request.url);
    const query = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 8, 1), 25);

    if (query.length < 2) return ok({ articles: [], suggestions: [] });

    const store = await getStore();
    const [articles, sources] = await Promise.all([
      store.searchArticles(query, limit),
      store.listSources(),
    ]);

    // Suggestions come from registries that already exist — roughly 180 short
    // strings — so autocomplete needs no storage and no search history. The
    // filter is deterministic: prefix beats containment, then shorter labels.
    const suggestions = filterSuggestions(buildSuggestions(sources), query, 6);

    // Trim the payload — the palette only renders these fields.
    return ok({
      suggestions,
      articles: articles.map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category,
        source_name: a.source_name,
        published_at: a.published_at,
        importance_score: a.importance_score,
        // Provenance travels with every result — an X post must never be
        // indistinguishable from a vendor announcement, including in the palette.
        source_type: a.source_type,
      })),
    });
  } catch (err) {
    return handleError(err, "search");
  }
}
