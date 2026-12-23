import { handleError, jsonError, sameOrigin } from "@/lib/api";
import { getAreaRules, refreshArea } from "@/lib/rules";
import { isRulesArea } from "@/lib/state-laws";

// Some official websites ask for a pause of 10 seconds between pages.
export const maxDuration = 300;

/** The Refresh button: stores what is new for one area. No AI is used. */
export async function POST(request: Request, ctx: { params: Promise<{ area: string }> }) {
  try {
    if (!sameOrigin(request)) return jsonError("This request came from another website.", 403);
    const { area } = await ctx.params;
    if (!isRulesArea(area)) return jsonError("Choose a state or territory from the list.", 404);
    const changes = await refreshArea(area);
    return Response.json({ changes, rules: await getAreaRules(area) });
  } catch (err) {
    return handleError(err, "Could not refresh the rules.");
  }
}
