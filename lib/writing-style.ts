// Shared by the client (labels) and the server (prompt text).

export type EnglishLevel = 1 | 2 | 3 | 4 | 5;

export const ENGLISH_LEVELS: Record<
  EnglishLevel,
  { label: string; summary: string; instructions: string }
> = {
  1: {
    label: "Basic",
    summary: "Short sentences and everyday words",
    instructions:
      "Use short, simple sentences and common everyday words. Prefer simple tenses. Avoid idioms and technical jargon; when a subject term is required, explain it in plain words.",
  },
  2: {
    label: "Simple",
    summary: "Simple sentences with a few linked ideas",
    instructions:
      "Use mostly simple sentences with some compound sentences joined by and, but, because. Use common vocabulary and only the subject terms the question needs.",
  },
  3: {
    label: "Standard",
    summary: "Clear standard English with some subject terms",
    instructions:
      "Write clear, standard English with some variety in sentence length. Use the main subject terms correctly and link ideas with simple connectives.",
  },
  4: {
    label: "Fluent",
    summary: "Varied sentences and confident vocabulary",
    instructions:
      "Use varied sentence structures, confident subject vocabulary and well-linked paragraphs with clear topic sentences.",
  },
  5: {
    label: "Academic",
    summary: "Academic register and precise terminology",
    instructions:
      "Write in a formal academic register with precise terminology, nuanced argument, and complex but readable sentences.",
  },
};

export const COUNTRIES = [
  { name: "India", spelling: "British" },
  { name: "Pakistan", spelling: "British" },
  { name: "Bangladesh", spelling: "British" },
  { name: "Sri Lanka", spelling: "British" },
  { name: "Nepal", spelling: "British" },
  { name: "Philippines", spelling: "American" },
  { name: "Malaysia", spelling: "British" },
  { name: "Singapore", spelling: "British" },
  { name: "Nigeria", spelling: "British" },
  { name: "Kenya", spelling: "British" },
  { name: "Ghana", spelling: "British" },
  { name: "South Africa", spelling: "British" },
  { name: "United Arab Emirates", spelling: "British" },
  { name: "United Kingdom", spelling: "British" },
  { name: "Ireland", spelling: "British" },
  { name: "United States", spelling: "American" },
  { name: "Canada", spelling: "Canadian" },
  { name: "Australia", spelling: "Australian" },
  { name: "New Zealand", spelling: "British" },
] as const;

export const DEFAULT_COUNTRY = "Australia";

// Each student in a batch gets a different way of building answers, so copies read as separate work.
const ANSWER_APPROACHES = [
  "Start each answer with a direct definition or main point, then explain it, then give a short example.",
  "Start with a short everyday example or situation, then explain the idea behind it.",
  "Use short paragraphs and connect ideas with words like because, so, and this means.",
  "Where the question allows it, organise the answer as a few clear points, each with a sentence of explanation.",
  "Explain ideas from the point of view of a support worker on the job, using practical workplace examples.",
  "Begin by restating the key term of the question in your own words, then build the answer step by step.",
  "Keep answers focused and concise, choosing different examples from the most obvious ones.",
  "Compare or contrast ideas where it helps, for example what happens when something is done well versus poorly.",
];

export function answerApproach(variant: number): string {
  return ANSWER_APPROACHES[Math.abs(variant) % ANSWER_APPROACHES.length];
}

// Where each copy draws its examples from, so two students (or two units of one student) do not
// reuse the same example. Kept general so it fits any unit.
const EXAMPLE_FOCUSES = [
  "a person on their first day with a new service or worker",
  "a team meeting, handover or talk with a colleague or supervisor",
  "support given in the person's own home or out in the community",
  "a family member, carer or advocate who is involved",
  "a busy shift with time pressure or several people needing help",
  "a person from a culturally and linguistically diverse background",
  "writing records, reports or following a workplace procedure",
  "a phone call, message or online contact",
  "an older person living with a health condition",
  "a younger adult who wants more independence",
];

export function exampleFocus(variant: number): string {
  return EXAMPLE_FOCUSES[Math.abs(variant) % EXAMPLE_FOCUSES.length];
}

/** Variant for one student's copy of one unit: different for every student in a unit and every unit of a student. */
export function copyVariant(studentIndex: number, unitIndex: number): number {
  return studentIndex + unitIndex * 3;
}

export function countryInstructions(country: string): string {
  const known = COUNTRIES.find(
    (c) => c.name.toLowerCase() === country.toLowerCase(),
  );
  const spelling = known
    ? `Use ${known.spelling} spelling conventions.`
    : "Use the spelling convention most common in that country.";
  return `Write the way an English speaker from ${country} naturally writes. ${spelling} Use phrasing, expressions and, where an example helps, local examples that are natural for ${country}, without exaggerating them into a stereotype.`;
}
