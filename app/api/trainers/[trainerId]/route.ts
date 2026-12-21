import { handleError, readJson } from "@/lib/api";
import { deleteTrainer, listTrainers, parseTrainer, updateTrainer } from "@/lib/trainers";

type Ctx = { params: Promise<{ trainerId: string }> };

/** Change a trainer: { name, email?, signature, extras? } */
export async function PUT(request: Request, ctx: Ctx) {
  try {
    const { trainerId } = await ctx.params;
    await updateTrainer(trainerId, parseTrainer(await readJson(request)));
    return Response.json({ trainers: await listTrainers() });
  } catch (err) {
    return handleError(err, "Could not save the trainer.");
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  try {
    const { trainerId } = await ctx.params;
    await deleteTrainer(trainerId);
    return Response.json({ trainers: await listTrainers() });
  } catch (err) {
    return handleError(err, "Could not delete the trainer.");
  }
}
