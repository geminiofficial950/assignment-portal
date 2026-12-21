# Assessment writer

Organise assessments by course and unit, then fill them in for a whole class. Each unit's assessment (PDF, DOCX or TXT) is scanned once for the student details it asks for and its questions. The AI writes answers to the questions; every student gets them rewritten in their own words at the chosen English level (1 simple – 5 academic) and regional voice, as one Word file per unit.

- **Courses**: create a course, add units (one by one or a pasted list), upload one assessment per unit.
- **Write**: pick a course and all units or one unit, review the questions per unit (expand or collapse each), add students, write copies, download a zip with one folder per student.

## Setup

```bash
npm install
cp .env.example .env   # then set OPENROUTER_API_KEY and MONGODB_URI
npm run dev
```

Open http://localhost:3000.

| Variable | Required | Notes |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | yes | Server-side only, never sent to the browser |
| `MONGODB_URI` | yes | MongoDB connection string. Data goes in the database `assessment_writer` (or `MONGODB_DB`) |

## Models

The model is chosen automatically. Muse Ember 1.1 is tried first; if it fails, free chat models listed on OpenRouter are tried one at a time (at most 5 per request). Perplexity Decider and Nemotron Rerank are not used: they do not work with the chat endpoint. See `lib/models.ts`.

## How it works

- MongoDB, database `assessment_writer`: collection `courses` holds courses, units, scanned assessments and saved answers (one document per course). Uploaded files are stored in GridFS (bucket `assessmentFiles`), so nothing is written to the server disk and it runs on Vercel.
- `scripts/import-json-to-mongo.mjs` – one-time import of the old local `data/` folder: `node --env-file=.env scripts/import-json-to-mongo.mjs`.
- `app/api/courses/...` – create, rename and delete courses and units; upload an assessment (scanned once by `lib/scan.ts`); save answers.
- `app/api/answer` – writes answers for a unit's questions, 8 at a time.
- `app/api/generate` – writes one student's copy of one unit. Only answered questions are included; unanswered ones stay blank.
- `lib/writing-style.ts` – English level, country and per-student answer style used in the prompts.
- `lib/export-docx.ts` – builds the `.docx` files and the zip in the browser.

## Limits

- Scanned PDFs (images only) are not supported; the file needs selectable text.
- Documents longer than 60,000 characters are cut to the first 60,000.
- Uploads can be up to 20 MB. Vercel refuses request bodies over 4.5 MB, so larger files are sent in 3 MB parts to `/api/uploads`, kept briefly in MongoDB (they expire after an hour) and joined before the scan.
- AI routes allow up to 300 seconds (`maxDuration`); on the Vercel Hobby plan that is the maximum.
- There is no login. Do not deploy this publicly as is: anyone with the URL could use your OpenRouter credits.
