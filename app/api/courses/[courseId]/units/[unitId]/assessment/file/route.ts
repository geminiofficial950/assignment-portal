import { handleError, jsonError } from "@/lib/api";
import { UPLOAD_PART_BYTES } from "@/lib/course-types";
import { getAssessment, readFilePart } from "@/lib/store";

type Ctx = { params: Promise<{ courseId: string; unitId: string }> };

/**
 * The unit's uploaded assessment file, so the browser can fill it in: GET ?part=0, 1, 2…
 * Sent in parts of UPLOAD_PART_BYTES because Vercel refuses response bodies over 4.5 MB.
 * Headers: X-File-Size (the whole file), X-Part-Size.
 */
export async function GET(request: Request, ctx: Ctx) {
  try {
    const { courseId, unitId } = await ctx.params;
    const raw = new URL(request.url).searchParams.get("part") ?? "0";
    if (!/^\d{1,4}$/.test(raw)) return jsonError("The part is not valid.", 400);
    const assessment = await getAssessment(courseId, unitId);
    const { bytes, size } = await readFilePart(assessment.storedFile, Number(raw) * UPLOAD_PART_BYTES, UPLOAD_PART_BYTES);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
        "X-File-Size": String(size),
        "X-Part-Size": String(UPLOAD_PART_BYTES),
      },
    });
  } catch (err) {
    return handleError(err, "Could not load the assessment file.");
  }
}
