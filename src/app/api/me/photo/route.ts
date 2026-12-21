import { PHOTO_MAX_BYTES } from "@/lib/profile";
import { ApiError, readBody, route } from "@/server/http";
import { logEvent } from "@/server/log";
import { normalizePhoto, removePhoto, replacePhoto } from "@/server/photo";
import { photoStore } from "@/server/photo-store";
import { requireActiveMember } from "@/server/session";

/** The member's own photo. There is no address for anyone else's. */
export const GET = route(async (request, context) => {
  const { profile } = await requireActiveMember(request, context);
  const photo = profile.photo_object_key && (await photoStore().get(profile.photo_object_key));
  if (!photo) throw new ApiError(404, "not_found");
  return new Response(new Uint8Array(photo), {
    headers: { "Content-Type": "image/webp", "Content-Disposition": "inline" },
  });
});

/** The body is the image file itself. */
export const PUT = route(async (request, context) => {
  const { identity } = await requireActiveMember(request, context);
  const file = await readBody(request, PHOTO_MAX_BYTES);
  if (!file) throw new ApiError(413, "photo_too_large", { maxBytes: PHOTO_MAX_BYTES });
  const photo = await normalizePhoto(file);
  if (!photo) throw new ApiError(400, "invalid_photo");
  await replacePhoto(identity.userId, photo, context.requestId);
  logEvent("photo_updated", { requestId: context.requestId });
  return Response.json({ photoUrl: `/api/me/photo?v=${Date.now()}` });
});

export const DELETE = route(async (request, context) => {
  const { identity } = await requireActiveMember(request, context);
  await removePhoto(identity.userId, context.requestId);
  logEvent("photo_removed", { requestId: context.requestId });
  return Response.json({ photoUrl: null });
});
