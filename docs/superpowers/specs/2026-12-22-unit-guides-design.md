# Unit guides (Trainer Guide and Assessment Guide)

## Intent
Every unit in every course comes with a Trainer Guide and an Assessment Guide (Word files). They hold the
expected answers and the points assessors look for, so answer writing should lean on them. But copies
must not read like the guide: about 45% of each answer's points come from the guides, reworded, and the
rest is the AI's own points and examples.

## Goals
- Each unit gets two extra uploads: Trainer Guide and Assessment Guide. Each can be replaced or removed.
- Files up to 20 MB upload on Vercel without errors (Vercel refuses request bodies over 4.5 MB).
- Writing answers uses the matching parts of the guides: about 45% of the points come from them, in new
  words, and no sentence is copied.
- Tested in the browser with small files, plus one large file (about 19 MB, mostly an image, so it costs
  almost no AI tokens) to prove the 20 MB path.

## Non-goals
- No change to how the assessment itself is scanned, or to how copies are reworded per student.
- The guides are not filled in or exported. Only their text is used.

## Anti-goals
- Answers that copy guide sentences.
- Sending whole guides with every AI request: the free AI plan allows few requests a day, and long
  prompts fail or run slowly.
- Breaking the course record: MongoDB documents are capped at 16 MB, and a course holds up to 60 units.

## Approaches considered
1. **Ideas (picked by the user):** about 45% of each answer's points come from the guide, written in
   fresh words. The other ~55% are the AI's own points and examples.
2. Wording: up to ~45% of the guide's actual phrases are reused. Rejected: closer to the guide, but
   easier to spot as copied.

To pick which part of the guide goes with each question:
- **Match by words, no AI (my call):** at upload the guide text is split into passages. When answers are
  written, each question gets the passages that best match its number ("Question 3", "Q3") and its words.
  Costs no AI requests, uploads instantly, and has a hard cap on how much text is sent.
- Split by AI at upload: more precise, but one or more extra AI calls per guide, and slow or failing on
  long guides with free models. Rejected for now.
- Send the whole guide: simplest, but triples prompt size. Rejected (see anti-goals).

## Design
- **Storage:** guide text goes in its own MongoDB collection `unitGuides`, one document per
  (course, unit, kind), so the course record stays small. The course record keeps only a summary per
  unit (`guides.trainer` / `guides.assessment`: file name, upload date, character count) so the pages can
  show it. The original file is not kept. Deleting a unit or course also deletes its guides.
- **Upload:** `POST /api/courses/[courseId]/units/[unitId]/guides/[kind]` (kind = `trainer` | `assessment`),
  with the same two request forms as the assessment upload (a direct form upload when the file is small,
  or the `/api/uploads` parts for anything over 3 MB) and the same streamed progress lines, so the
  existing `uploadAssessment` progress helper is reused. Accepts .docx, .pdf, .txt and .md. Text is
  extracted with the existing `extractDocumentText` and capped at 400,000 characters.
  `DELETE` on the same path removes the guide.
- **Matching:** `lib/guides.ts` splits the text into passages of about 800 characters on paragraph
  breaks. For each question it scores passages by matching question number and shared words, and keeps
  the best ones up to ~1,500 characters per question and ~12,000 per request.
- **Answer writing:** `/api/answer` loads the unit's guides; when any exist, it adds a "Guide reference"
  section per question and this rule: use the guide for about 45% of each answer's points, reworded,
  never copying its sentences; the rest is your own points, explanations and examples; stay correct.
- **UI:** in the course's unit list, each unit row shows "Trainer guide" and "Assessment guide" with
  Upload / Replace / Remove and the same progress bar as the assessment upload.

## Left to the builder
- Exact passage scoring weights and the stop-word list.
- Layout details of the two upload controls within the unit row.
