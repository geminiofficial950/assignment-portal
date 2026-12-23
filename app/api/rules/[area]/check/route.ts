import { handleError, jsonError, sameOrigin } from "@/lib/api";
import { checkArea, rulesStatus } from "@/lib/rules";
import { isRulesArea } from "@/lib/state-laws";

// Some official websites ask for a pause of 10 seconds between pages.
export const maxDuration = 300;

/** The weekly check of one area. Does nothing when it is not due. No AI is used. */
export async function POST(request: Request, ctx: { params: Promise<{ area: string }> }) {
  try {
    if (!sameOrigin(request)) return jsonError("This request came from another website.", 403);
    const { area } = await ctx.params;
    if (!isRulesArea(area)) return jsonError("Choose a state or territory from the list.", 404);
    await checkArea(area);
    return Response.json(await rulesStatus());
  } catch (err) {
    return handleError(err, "Could not check for updates.");
  }
}
