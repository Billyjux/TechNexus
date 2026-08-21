import { z } from "zod";

import { explainPaper, getAIProvider } from "@/lib/ai";
import {
  enforceAiLimit,
  fail,
  handleError,
  idSchema,
  ok,
  parseBody,
  requireUser,
} from "@/lib/api";
import { getStore } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const schema = z.object({
  paper_id: idSchema,
  mode: z.enum(["summary", "mathematics", "beginner", "engineering"]),
});

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const { paper_id, mode } = await parseBody(request, schema);
    enforceAiLimit(user, "ai-paper");

    const store = await getStore();
    const paper = await store.getPaper(paper_id);
    if (!paper) return fail("Paper not found", 404);

    const content = await explainPaper(store, paper, mode);
    return ok({ content, mode, live: getAIProvider().live });
  } catch (err) {
    return handleError(err, "ai/paper");
  }
}
