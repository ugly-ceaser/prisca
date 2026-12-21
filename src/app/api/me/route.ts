import { parseProfileUpdate } from "@/lib/profile";
import { database } from "@/server/backend";
import { ApiError, BackendError, readJson, route } from "@/server/http";
import { logEvent } from "@/server/log";
import { PROFILE_COLUMNS, requireActiveMember, type Identity, type ProfileRow } from "@/server/session";

const present = (identity: Identity, profile: ProfileRow) => ({
  email: identity.email,
  emailVerified: identity.emailVerified,
  profile: {
    displayName: profile.display_name,
    pronouns: profile.pronouns,
    preferredLanguage: profile.preferred_language,
    city: profile.city,
    region: profile.region,
    countryCode: profile.country_code,
    // Served by our own route. The version only makes browsers load a new photo.
    photoUrl: profile.photo_object_key ? `/api/me/photo?v=${Date.parse(profile.updated_at)}` : null,
    createdAt: profile.created_at,
    updatedAt: profile.updated_at,
  },
});

export const GET = route(async (request, context) => {
  const { identity, profile } = await requireActiveMember(request, context);
  return Response.json(present(identity, profile));
});

export const PATCH = route(async (request, context) => {
  const { identity } = await requireActiveMember(request, context);
  const update = parseProfileUpdate(await readJson(request));
  if (!update.ok) throw new ApiError(400, "invalid_profile", { fields: update.fields });
  const { displayName, pronouns, preferredLanguage, city, region, countryCode } = update.changes;
  const { data, error } = await database()
    .from("profiles")
    .update({
      // Undefined fields are left out of the request, so they keep their value.
      display_name: displayName,
      pronouns,
      preferred_language: preferredLanguage,
      city,
      region,
      country_code: countryCode,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", identity.userId)
    .eq("lifecycle_state", "active") // it may have changed since the check
    .select(PROFILE_COLUMNS)
    .maybeSingle<ProfileRow>();
  if (error) throw new BackendError("profile_update", error);
  if (!data) throw new ApiError(409, "conflict");
  logEvent("profile_updated", { requestId: context.requestId });
  return Response.json(present(identity, data));
});
