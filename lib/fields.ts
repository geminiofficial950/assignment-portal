// Shared by the server (scan) and the pages: which details are the student's own, required ones.
import type { StudentField } from "./types";

/** Someone else's detail ("Client's name", "Witness contact number"). */
const OTHER_PERSON = /\b(client|resident|patient|witness|person|visitor|staff|employee|contact|family)\b/i;
/** What a student detail is: a name, ID, signature, date, course… ("Student Declaration" is a heading, not one). */
const DETAIL_WORD = /\b(name|id|no|number|signature|signed|sign|date|course|unit|class|cohort|batch|email|phone|mobile|address|dob|d\.o\.b)\b/i;

/** Whether a label can be a detail about the student at all. */
export function looksLikeStudentDetail(label: string): boolean {
  return !OTHER_PERSON.test(label) && DETAIL_WORD.test(label);
}

/**
 * A required column of the student table: the student's own detail. Scans before details had owners
 * count as the student's; the trainer's details are recognised by the caller.
 */
export function isMainStudentField(f: StudentField): boolean {
  return (!f.owner || f.owner === "student") && looksLikeStudentDetail(f.label); // older saves have owner null
}
