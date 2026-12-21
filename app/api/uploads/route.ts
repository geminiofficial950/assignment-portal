import { handleError, jsonError, sameOrigin } from "@/lib/api";
import { UPLOAD_PART_BYTES } from "@/lib/course-types";
import { checkPartIndex, checkUploadId, MAX_PARTS, savePart } from "@/lib/uploads";

/**
 * Receives one part of a large file: PUT /api/uploads?id=<uuid>&index=<n> with the raw bytes as the body.
 * The parts are joined when the scan is asked for (see the unit assessment route).
 */
export async function PUT(request: Request) {
  try {
    if (!sameOrigin(request)) return jsonError("You don't have access to this.", 403);
    const url = new URL(request.url);
    const uploadId = checkUploadId(url.searchParams.get("id"));
    const index = checkPartIndex(url.searchParams.get("index"), "The part number", MAX_PARTS - 1);
    const length = Number(request.headers.get("content-length"));
    if (length > UPLOAD_PART_BYTES) return jsonError("The upload part is too large.", 413);
    await savePart(uploadId, index, Buffer.from(await request.arrayBuffer()));
    return Response.json({ ok: true });
  } catch (err) {
    return handleError(err, "Could not upload the file.");
  }
}
