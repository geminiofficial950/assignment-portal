import type { StateCode } from "./state-laws";

/**
 * Who fills in a detail:
 *  student    the student (a column in the student table)
 *  trainer    the trainer or assessor (taken from the trainer's profile)
 *  supervisor the student's workplace supervisor (an optional column in the student table)
 *  task       a blank inside a task's form, e.g. an incident report; completed as part of the answers
 * Older scans have no owner.
 */
export type FieldOwner = "student" | "trainer" | "supervisor" | "task";

/** Where the scan found a detail: its line in the document text, with the lines around it. */
export type FieldSource = {
  line: number;
  lines: { n: number; text: string }[];
  /** Other lines with the same label (e.g. a second declaration). */
  also?: number[];
};

/**
 * How a detail is filled in, as the document shows it:
 *  text   a short line            long   a few sentences ("Describe…", "State exactly what happened")
 *  list   one item per line, numbered as in the document (1. 2. 3.)
 *  bullets one point per line, bulleted as in the document (•), e.g. a student declaration
 *  date   a date ("D.O.B ____ / ____ / ____")   time   a time ("___ a.m. / p.m.")
 *  check  a tick box on its own ("☐ Fall")       choice one of the options under it ("☐ Yes ☐ No")
 */
export type FieldKind = "text" | "long" | "list" | "bullets" | "date" | "time" | "check" | "choice";

export type StudentField = {
  id: string;
  label: string;
  hint?: string;
  kind?: FieldKind;
  /** For "choice": the options as the document lists them, e.g. ["Yes", "No"]. */
  options?: string[];
  owner?: FieldOwner;
  /** The part of the document it is in, e.g. "AT3 Incident Report". */
  section?: string;
  source?: FieldSource;
};

/** One part of an answer box: where it goes in the Word file. */
export type SlotPart = {
  /** The column heading it is under ("Functional changes"); "" for a plain answer box. */
  label: string;
  /** Cells it is written in, as [row, cell] of the table. More than one: one point per cell. */
  cells: [number, number][];
  /** Tick boxes in the cell ("Physical", "Social"): the answer names the ones to tick. */
  options?: string[];
};

/** Where a question's answer is written in the uploaded Word file: the table, and its parts. */
export type AnswerSlot = { table: number; parts: SlotPart[] };

/** A question or task in the assessment that each student has to answer. */
export type Question = {
  id: string;
  /** Numbering as shown in the document, e.g. "1a" or "Q3 b". */
  number: string;
  text: string;
  /** Word uploads only: the answer box in the document, so the answer is written there. */
  slot?: AnswerSlot;
};

/** A question plus the shared answer or key points typed by the user (may be empty). */
export type QuestionWithAnswer = { number: string; text: string; answer: string };

/** A question of one copy. `keep`: use this wording as it is. `taken`: other students' wordings to stay away from. */
export type CopyQuestion = QuestionWithAnswer & { keep?: string; taken?: string[] };

export const LIMITS = {
  /** Details (fields) one assessment can ask for. */
  fields: 80,
  questions: 300,
  questionChars: 2000,
  answerChars: 5000,
  /** Other students' wordings sent along for one answer. */
  taken: 5,
} as const;

export type GenerateRequest = {
  courseId: string;
  unitId: string;
  fields: StudentField[];
  student: Record<string, string>;
  level: number;
  /** Australian state or territory whose laws the answers follow; "" = none chosen. */
  state: StateCode | "";
  questions: CopyQuestion[];
  /** Optional instructions for this student: the brief for all students plus their own. */
  brief?: string;
  /** false: build the copy from the answers as they are, with no AI call (one student). */
  reword?: boolean;
  /** Position of this student in the batch; picks a different answer style per student. */
  variant: number;
};

export type GenerateResponse = {
  content: string;
  /** The answer in the copy for every question, in order; "" when there is none. */
  answers: string[];
  /** Problems the checks found and the AI could not fix, for a person to look at. */
  notes: string[];
};

export type ApiError = { error: string };
