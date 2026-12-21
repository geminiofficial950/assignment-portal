import { handleError, readJson } from "@/lib/api";
import { createTrainer, listTrainers, parseTrainer } from "@/lib/trainers";

export async function GET() {
  try {
    return Response.json({ trainers: await listTrainers() });
  } catch (err) {
    return handleError(err, "Could not load trainers.");
  }
}

/** Add a trainer: { name, email?, signature, extras? } */
export async function POST(request: Request) {
  try {
    const input = parseTrainer(await readJson(request));
    const id = await createTrainer(input);
    return Response.json({ id, trainers: await listTrainers() }, { status: 201 });
  } catch (err) {
    return handleError(err, "Could not add the trainer.");
  }
}
