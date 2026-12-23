// Server-only. Reads the current version of a law from its official legislation website. No AI is used.
import { isOfficialUrl } from "./state-laws";

export type Found =
  | { status: "ok"; version: string; name: string | null }
  | { status: "ended" }
  | { status: "problem"; message: string };

const problem = (message: string): Found => ({ status: "problem", message });

const DATE = String.raw`\d{1,2} [A-Z][a-z]+ \d{4}`;

function pageText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;|&rsquo;|&#8217;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/\s+/g, " ");
}

const pageTitle = (html: string) => pageText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();

const isoToWords = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** The version shown on one site's page, or null when the page is not laid out as expected. */
function readPage(host: string, html: string): Found | null {
  const text = pageText(html);
  if (host.endsWith("legislation.vic.gov.au")) {
    const m = text.match(new RegExp(`Version history Effective Version Status (${DATE}) (\\d+) (\\w+ ?\\w*)`));
    if (!m) return null;
    if (!/^In force/i.test(m[3])) return { status: "ended" };
    return { status: "ok", version: m[1], name: pageTitle(html).split(" | ")[0] || null };
  }
  if (host.endsWith("legislation.wa.gov.au")) {
    const m = text.match(new RegExp(`(${DATE}) Current\\b`));
    if (m) return { status: "ok", version: m[1], name: pageTitle(html).match(/^WALW - (.+) - Home Page$/)?.[1] ?? null };
    return /Currency start/i.test(text) ? { status: "ended" } : null;
  }
  if (host.endsWith("legislation.sa.gov.au")) {
    if (!/Version Format/.test(text)) return null;
    if (!/\bCurrent \(/.test(text)) return { status: "ended" };
    // The page dates only past versions: the current one follows the newest of them.
    const last = text.match(new RegExp(`Historical \\(${DATE} - (${DATE})`))?.[1];
    return { status: "ok", version: last ? `after ${last}` : "original", name: pageTitle(html).split(" | ")[0] || null };
  }
  if (host.endsWith("legislation.nt.gov.au")) {
    const m = text.match(/Status: (.{2,30}?) Reprint: (\S+)/);
    if (!m) return null;
    return /^In Force/i.test(m[1]) ? { status: "ok", version: `reprint ${m[2]}`, name: null } : { status: "ended" };
  }
  if (host.endsWith("legislation.qld.gov.au") || host.endsWith("legislation.tas.gov.au")) {
    const date = html.match(/\/view\/(?:whole\/)?(?:pdf|html)\/(?:authorised|inforce)\/(\d{4}-\d{2}-\d{2})/)?.[1];
    if (!date) return null;
    return { status: "ok", version: isoToWords(date), name: text.match(/First Last (.+?) from top\.html/)?.[1] ?? null };
  }
  return null;
}

async function get(url: string): Promise<Response> {
  const res = await fetch(url, {
    headers: { "User-Agent": "AssessmentWriterLawCheck/1.0", Accept: "text/html,application/json" },
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
  });
  if (!isOfficialUrl(res.url)) throw new Error("left the official website");
  return res;
}

/** Commonwealth laws have a public data service, so nothing is read out of a page. */
async function checkCommonwealth(id: string): Promise<Found> {
  const base = "https://api.prod.legislation.gov.au/v1";
  const res = await get(`${base}/titles('${id}')`);
  if (!res.ok) return problem(`The official website answered ${res.status}`);
  const title = (await res.json()) as { name?: string; isInForce?: boolean };
  if (title.isInForce === false) return { status: "ended" };
  const versions = await get(`${base}/versions?$filter=${encodeURIComponent(`titleId eq '${id}' and isCurrent eq true`)}`);
  if (!versions.ok) return problem(`The official website answered ${versions.status}`);
  const start = ((await versions.json()) as { value?: { start?: string }[] }).value?.[0]?.start;
  if (!start || !title.name) return problem("The official page could not be understood");
  return { status: "ok", version: isoToWords(start), name: title.name };
}

export async function checkLaw(url: string): Promise<Found> {
  if (!isOfficialUrl(url)) return problem("The link is not an official legislation website");
  const { hostname, pathname } = new URL(url);
  try {
    if (/^(www\.)?legislation\.gov\.au$/.test(hostname)) {
      const id = pathname.match(/^\/([A-Z]\d{4}[A-Z]\d{5})/)?.[1];
      return id ? await checkCommonwealth(id) : problem("The link should look like legislation.gov.au/C2004A03712");
    }
    const res = await get(url);
    // The "in force" address of a repealed law stops working, or leads to the repealed list.
    if (res.status === 404 || /repealed/i.test(new URL(res.url).pathname)) return { status: "ended" };
    if (!res.ok) return problem(`The official website answered ${res.status}`);
    return readPage(hostname, await res.text()) ?? problem("The official page could not be understood");
  } catch {
    return problem("The official website could not be reached");
  }
}

/** Time to wait between two pages of one website (SA and Victoria ask for this in robots.txt). */
export const checkDelay = (url: string) => (/legislation\.sa\.gov\.au/.test(url) ? 10_000 : /legislation\.vic\.gov\.au/.test(url) ? 2_000 : 500);
