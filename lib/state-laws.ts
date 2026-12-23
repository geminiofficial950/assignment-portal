// States and territories, and the shape of their laws. Shared by the client and the server.
// The laws themselves are in the database (see rules.ts) and shown on the Rules and regulations page.

export const STATE_CODES = ["NSW", "VIC", "QLD", "WA", "SA", "TAS", "ACT", "NT"] as const;
export type StateCode = (typeof STATE_CODES)[number];
/** A state or territory, or the Commonwealth laws that apply in all of them. */
export const RULES_AREAS = ["CTH", ...STATE_CODES] as const;
export type RulesArea = (typeof RULES_AREAS)[number];

export const isStateCode = (value: unknown): value is StateCode => (STATE_CODES as readonly unknown[]).includes(value);
export const isRulesArea = (value: unknown): value is RulesArea => (RULES_AREAS as readonly unknown[]).includes(value);

export const AREA_NAMES: Record<RulesArea, string> = {
  CTH: "All of Australia",
  NSW: "New South Wales",
  VIC: "Victoria",
  QLD: "Queensland",
  WA: "Western Australia",
  SA: "South Australia",
  TAS: "Tasmania",
  ACT: "Australian Capital Territory",
  NT: "Northern Territory",
};

/** Something new found on the official website, waiting for Refresh. */
export type LawUpdate =
  | { kind: "amended"; version: string }
  | { kind: "renamed"; version: string; name: string }
  /** No longer listed as in force: the law that replaced it has to be entered by hand. */
  | { kind: "ended" };

export type Law = {
  id: string;
  topic: string;
  name: string;
  /** Regulator, check, tribunal or other wording that goes with the law. */
  note: string;
  /** Official page, "" when there is none. */
  url: string;
  /** Version the official page showed when last refreshed, e.g. "19 Oct 2026". */
  version: string | null;
  update: LawUpdate | null;
  /** Why the last check could not read the page. */
  problem: string | null;
};

export type AreaRules = { area: RulesArea; laws: Law[]; checkedAt: string | null };

export const LAW_LIMITS = { topic: 60, name: 160, note: 300, url: 400, perArea: 25 } as const;
/** Websites are checked again on their own after this many days. */
export const CHECK_EVERY_DAYS = 7;

/** Areas whose official website refuses automatic reading: they are checked by a person. */
export const MANUAL_AREAS: readonly RulesArea[] = ["NSW", "ACT"];

const OFFICIAL_HOST = /^(?:[a-z0-9-]+\.)*legislation(?:\.(?:nsw|vic|qld|wa|sa|tas|act|nt))?\.gov\.au$/;
/** Only official legislation websites may be linked, and so fetched by the server. */
export function isOfficialUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.port && !u.username && OFFICIAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}
