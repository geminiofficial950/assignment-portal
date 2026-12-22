# Unit Guides Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each unit can hold a Trainer Guide and an Assessment Guide; answer writing draws about 45% of each answer's points from their matching passages, reworded.

**Architecture:** Guide text lives in a `unitGuides` MongoDB collection (one doc per course/unit/kind); the course record keeps a small summary per unit. Uploads reuse the existing part-upload path and streamed progress. `/api/answer` picks matching passages per question by word overlap and adds them to the prompt.

**Tech Stack:** Next.js 16 route handlers, MongoDB driver, mammoth/unpdf via `extractDocumentText`, React 19 client components.

**Spec:** `docs/superpowers/specs/2026-12-22-unit-guides-design.md`

## Global Constraints
- Uploads up to 20 MB (`MAX_UPLOAD_MB`), sent in 3 MB parts over `/api/uploads` when larger than one part.
- Accepted types: .docx, .pdf, .txt, .md. Guide text capped at 400,000 characters.
- Passages ~800 characters; at most ~1,500 characters of guide per question and ~12,000 per request.
- Prompt rule: about 45% of each answer's points from the guide, in new words, never copied sentences.
- No test framework in the repo: pure functions are checked with `node --experimental-strip-types` scripts in the scratchpad; routes and UI in the browser.

## Review Focus
- A guide with no text (scanned images only): the upload is refused with a clear message, nothing saved.
- Deleting a unit or a course: its guides are deleted too, not left behind.
- Replacing a guide: the old text is replaced, not appended.
- A unit with no guides: answer writing behaves exactly as before.
- A 19 MB file: upload goes through parts and succeeds.

---

### Task 1: Guide storage and passage matching (`lib/guides.ts`, `lib/course-types.ts`, `lib/store.ts`)
- [ ] Add `GuideKind = "trainer" | "assessment"`, `GuideInfo = { fileName; uploadedAt; chars }`, and `guides?: Partial<Record<GuideKind, GuideInfo>>` on `UnitInfo`; `toInfo` passes `guides` through.
- [ ] `lib/guides.ts`: `saveGuide(courseId, unitId, kind, text)`, `deleteGuides(courseId, unitId?, kind?)`, `loadGuideText(courseId, unitId): Promise<string>`, and pure `splitPassages(text): string[]`, `pickPassages(passages, question: {number; text}, maxChars): string[]`.
- [ ] Check `splitPassages`/`pickPassages` with a scratch script: the passage containing "Question 3" and the question's key words ranks first; output respects `maxChars`.

### Task 2: Upload and delete route (`app/api/courses/[courseId]/units/[unitId]/guides/[kind]/route.ts`)
- [ ] `POST`: same body forms and NDJSON events (`reading`, `saving`, `done` with `courses`, `error`) as the assessment route; empty text → error "No text could be read from this guide…".
- [ ] `DELETE`: removes guide text and summary, returns `{ courses }`.
- [ ] Unit and course delete routes call `deleteGuides`.

### Task 3: Answer prompt (`app/api/answer/route.ts`)
- [ ] Load guide text; when present, add per question "Guide reference" passages (limits above) and the 45% rule.

### Task 4: UI (`app/components/courses-manager.tsx`, `upload-progress.tsx`)
- [ ] Each unit row gets a second line: "Trainer guide" and "Assessment guide", each with Upload / Replace / Remove and a progress bar.
- [ ] Progress labels fit a guide (no "Finding fields and questions").

### Task 5: Browser test
- [ ] Test course, one small assessment and small guides; write answers and compare with the guide; upload a ~19 MB guide; delete the test course.
