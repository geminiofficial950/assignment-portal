import { handleError, jsonError, readJson, sameOrigin } from "@/lib/api";
import { addLaw, getAreaRules, parseLaw } from "@/lib/rules";
import { isRulesArea } from "@/lib/state-laws";

/** Add a law: { topic, name, note?, url? } */
export async function POST(request: Request, ctx: { params: Promise<{ area: string }> }) {
  try {
    if (!sameOrigin(request)) return jsonError("This request came from another website.", 403);
    const { area } = await ctx.params;
    if (!isRulesArea(area)) return jsonError("Choose a state or territory from the list.", 404);
    await addLaw(area, parseLaw(await readJson(request)));
    return Response.json({ rules: await getAreaRules(area) }, { status: 201 });
  } catch (err) {
    return handleError(err, "Could not add the law.");
  }
}
