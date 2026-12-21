/** Profile rules shared by the form and the API. The API's check is the one that counts. */

export type ProfileFields = {
  displayName: string | null;
  pronouns: string | null;
  preferredLanguage: string | null;
  city: string | null;
  region: string | null;
  countryCode: string | null;
};

export type LifecycleState = "active" | "pending_deletion" | "suspended";

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const MAX_LENGTH = { displayName: 48, pronouns: 40, city: 80, region: 80 };

export const COUNTRIES = new Set(
  (
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
    "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
    "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ " +
    "NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
    "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
    "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
  ).split(" "),
);

/**
 * Trimmed, single-spaced text. Undefined means not acceptable: too long, or holding
 * control characters or bidi overrides, which could disguise a name.
 */
function text(value: string, max: number): string | undefined {
  const clean = value.normalize("NFC").trim().replace(/ {2,}/g, " ");
  if (/[\p{Cc}\p{Cs}\p{Co}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(clean)) return undefined;
  if (!/[^\p{Cf}\p{Z}]/u.test(clean)) return undefined;
  // Code points, as Postgres counts them.
  return [...clean].length <= max ? clean : undefined;
}

/** `en`, `pcm`, `en-NG`, or a sign language such as `nsi`. */
function language(value: string): string | undefined {
  const match = /^([a-z]{2,3})(?:-([a-z]{2}))?$/i.exec(value.trim());
  if (!match) return undefined;
  const country = match[2]?.toUpperCase();
  if (country && !COUNTRIES.has(country)) return undefined;
  return match[1].toLowerCase() + (country ? `-${country}` : "");
}

function country(value: string): string | undefined {
  const code = value.trim().toUpperCase();
  return COUNTRIES.has(code) ? code : undefined;
}

const CHECKS: Record<keyof ProfileFields, (value: string) => string | undefined> = {
  displayName: (value) => text(value, MAX_LENGTH.displayName),
  pronouns: (value) => text(value, MAX_LENGTH.pronouns),
  preferredLanguage: language,
  city: (value) => text(value, MAX_LENGTH.city),
  region: (value) => text(value, MAX_LENGTH.region),
  countryCode: country,
};
const isField = (name: string): name is keyof ProfileFields => Object.hasOwn(CHECKS, name);

export type ProfileResult =
  | { ok: true; changes: Partial<ProfileFields> }
  | { ok: false; fields: string[] };

/**
 * Check a partial update. Fields left out stay as they are; null or "" clears an
 * optional one. Unknown fields are refused, so a request naming a user id or a
 * role fails instead of looking accepted.
 */
export function parseProfileUpdate(body: unknown): ProfileResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { ok: false, fields: [] };
  const changes: Partial<ProfileFields> = {};
  const invalid: string[] = [];
  for (const [name, value] of Object.entries(body)) {
    if (!isField(name)) {
      invalid.push(name.slice(0, 40));
      continue;
    }
    const empty = value === null || (typeof value === "string" && value.trim() === "");
    if (empty && name !== "displayName") {
      changes[name] = null;
      continue;
    }
    const checked = typeof value === "string" && !empty ? CHECKS[name](value) : undefined;
    if (checked === undefined) invalid.push(name);
    else changes[name] = checked;
  }
  if (invalid.length > 0 || Object.keys(changes).length === 0) return { ok: false, fields: invalid.slice(0, 10) };
  return { ok: true, changes };
}
