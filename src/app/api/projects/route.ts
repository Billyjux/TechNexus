import { z } from "zod";

import { handleError, idSchema, ok, parseBody, requireUser } from "@/lib/api";
import { getStore } from "@/lib/db";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  project_id: idSchema,
  status: z.enum(["IDEA", "PLANNED", "BUILDING", "DONE", "PARKED"]).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  summary: z.string().trim().max(2000).optional(),
});

const deleteSchema = z.object({ project_id: idSchema });

export async function PATCH(request: Request) {
  try {
    const user = await requireUser();
    const { project_id, ...patch } = await parseBody(request, patchSchema);
    const store = await getStore();
    const project = await store.updateProject(user.id, project_id, patch);
    if (!project) return ok({ error: "Project not found" }, { status: 404 });
    return ok({ project });
  } catch (err) {
    return handleError(err, "projects:patch");
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireUser();
    const { project_id } = await parseBody(request, deleteSchema);
    const store = await getStore();
    await store.deleteProject(user.id, project_id);
    return ok({ deleted: true });
  } catch (err) {
    return handleError(err, "projects:delete");
  }
}
