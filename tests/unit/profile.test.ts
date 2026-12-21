import { describe, expect, it } from "vitest";
import { parseProfileUpdate } from "@/lib/profile";

const changes = (body: unknown) => {
  const result = parseProfileUpdate(body);
  return result.ok ? result.changes : null;
};
const invalid = (body: unknown) => {
  const result = parseProfileUpdate(body);
  return result.ok ? null : result.fields;
};

describe("parseProfileUpdate", () => {
  it("normalizes every field", () => {
    expect(
      changes({
        displayName: "  Ada   Obi ",
        pronouns: "they/them",
        preferredLanguage: "EN-ng",
        city: "Enugu",
        region: "",
        countryCode: "ng",
      }),
    ).toEqual({
      displayName: "Ada Obi",
      pronouns: "they/them",
      preferredLanguage: "en-NG",
      city: "Enugu",
      region: null,
      countryCode: "NG",
    });
  });
  it("accepts a sign language, and leaves out fields that were not sent", () => {
    expect(changes({ preferredLanguage: "nsi" })).toEqual({ preferredLanguage: "nsi" });
  });
  it("refuses identity and role fields", () => {
    expect(invalid({ displayName: "Ada", userId: "x", role: "admin", lifecycleState: "active" })).toEqual([
      "userId",
      "role",
      "lifecycleState",
    ]);
    expect(invalid(JSON.parse('{"__proto__": "x"}'))).toEqual(["__proto__"]);
    expect(invalid({ constructor: "x" })).toEqual(["constructor"]);
  });
  it("counts characters the way the database does", () => {
    expect(changes({ displayName: "😀".repeat(48) })).not.toBeNull();
    expect(invalid({ displayName: "a".repeat(49) })).toEqual(["displayName"]);
  });
  it.each([null, "", "   ", 5, "a\nb", "a\u202eb", "\u200b"])("refuses display name %j", (displayName) => {
    expect(invalid({ displayName })).toEqual(["displayName"]);
  });
  it.each([{ countryCode: "ZZ" }, { countryCode: "NGA" }, { preferredLanguage: "english" }, { preferredLanguage: "en-ZZ" }])(
    "refuses %j",
    (body) => expect(changes(body)).toBeNull(),
  );
  it.each([null, [], "x", {}])("refuses body %j", (body) => expect(changes(body)).toBeNull());
});
