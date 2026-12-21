export type StudentField = {
  id: string;
  label: string;
  hint?: string;
  /** Who fills it in: the student, or the trainer (taken from the trainer's profile). Older scans have none. */
  owner?: "student" | "trainer";
};

/** A question or task in the assessment that each student has to answer. */
export type Question = {
  id: string;
  /** Numbering as shown in the document, e.g. "1a" or "Q3 b". */
  number: string;
  text: string;
};

/** A question plus the shared answer or key points typed by the user (may be empty). */
export type QuestionWithAnswer = { number: string; text: string; answer: string };

export const LIMITS = {
  questions: 150,
  questionChars: 2000,
  answerChars: 5000,
} as const;

export type GenerateRequest = {
  courseId: string;
  unitId: string;
  fields: StudentField[];
  student: Record<string, string>;
  level: number;
  country: string;
  questions: QuestionWithAnswer[];
  /** Optional instructions for this student: the brief for all students plus their own. */
  brief?: string;
  /** false: build the copy from the answers as they are, with no AI call (one student). */
  reword?: boolean;
  /** Position of this student in the batch; picks a different answer style per student. */
  variant: number;
};

export type GenerateResponse = { content: string };

export type ApiError = { error: string };
