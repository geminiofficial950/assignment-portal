import { handleError } from "@/lib/api";
import { rulesStatus } from "@/lib/rules";
import { connection } from "next/server";

/** For the menu: number of updates waiting, and the areas due for their weekly check. */
export async function GET() {
  await connection(); // outside try: Next.js stops here while building
  try {
    return Response.json(await rulesStatus());
  } catch (err) {
    return handleError(err, "Could not load the rules.");
  }
}
