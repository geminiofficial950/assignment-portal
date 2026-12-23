import { handleError, jsonError, readJson, sameOrigin } from "@/lib/api";
import { deleteLaw, getAreaRules, parseLaw, updateLaw } from "@/lib/rules";
import { isRulesArea } from "@/lib/state-laws";

type Ctx = { params: Promise<{ area: string; lawId: string }> };

/** Change a law: { topic, name, note?, url? } */
export async function PUT(request: Request, ctx: Ctx) {
  try {
    if (!sameOrigin(request)) return jsonError("This request came from another website.", 403);
    const { area, lawId } = await ctx.params;
    if (!isRulesArea(area)) return jsonError("Choose a state or territory from the list.", 404);
    await updateLaw(area, lawId, parseLaw(await readJson(request)));
    return Response.json({ rules: await getAreaRules(area) });
  } catch (err) {
    return handleError(err, "Could not save the law.");
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  try {
    if (!sameOrigin(request)) return jsonError("This request came from another website.", 403);
    const { area, lawId } = await ctx.params;
    if (!isRulesArea(area)) return jsonError("Choose a state or territory from the list.", 404);
    await deleteLaw(area, lawId);
    return Response.json({ rules: await getAreaRules(area) });
  } catch (err) {
    return handleError(err, "Could not delete the law.");
  }
}
