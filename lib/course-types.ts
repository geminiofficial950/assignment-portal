// Shapes shared by the server (store, API) and the client (pages).
// Modelled on the portal: a course has a code, a name and units; each unit has a code and a title.
import type { Question, StudentField } from "./types";

/** A unit's scanned assessment, as the client sees it (without the full document text). */
export type AssessmentInfo = {
  fileName: string;
  uploadedAt: string;
  title: string;
  summary: string;
  fields: StudentField[];
  questions: Question[];
  chars: number;
  truncated: boolean;
};

/** The two guides every unit can have. */
export const GUIDE_KINDS = ["trainer", "assessment"] as const;
export type GuideKind = (typeof GUIDE_KINDS)[number];
export const GUIDE_LABELS: Record<GuideKind, string> = { trainer: "Trainer guide", assessment: "Assessment guide" };

/** A guide uploaded for a unit, as the client sees it (its text is stored separately). */
export type GuideInfo = { fileName: string; uploadedAt: string; chars: number };

export type UnitInfo = {
  id: string;
  code: string;
  title: string;
  assessment: AssessmentInfo | null;
  /** Saved answers for this unit's questions, by question id. Cleared when the assessment is replaced. */
  answers: Record<string, string>;
  /** When the answers were last saved (ISO date). */
  answersSavedAt?: string;
  /** Trainer and assessment guides uploaded for this unit. Answers draw part of their points from them. */
  guides?: Partial<Record<GuideKind, GuideInfo>>;
};

export type CourseInfo = {
  id: string;
  code: string;
  name: string;
  createdAt: string;
  units: UnitInfo[];
};

/** Largest assessment file that can be uploaded. */
export const MAX_UPLOAD_MB = 20;

/**
 * Vercel refuses request bodies over 4.5 MB, so files are sent in parts of this size
 * and joined on the server.
 */
export const UPLOAD_PART_BYTES = 3 * 1024 * 1024;

export const COURSE_LIMITS = {
  code: 30,
  name: 150,
  unitTitle: 200,
  unitsPerCourse: 60,
} as const;
