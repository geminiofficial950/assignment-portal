import { connection } from "next/server";
import { handleError } from "@/lib/api";
import { listRules } from "@/lib/rules";

/** The saved laws of every state and territory. */
export async function GET() {
  await connection(); // outside try: Next.js stops here while building
  try {
    return Response.json({ rules: await listRules() });
  } catch (err) {
    return handleError(err, "Could not load the rules.");
  }
}
