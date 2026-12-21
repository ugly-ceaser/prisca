import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { database } from "./backend";
import { ApiError, BackendError } from "./http";
import { logEvent } from "./log";
import { photoStore } from "./photo-store";

const SIDE = 512;
const MAX_PIXELS = 50_000_000;
/** An upload still listed after this long was abandoned. */
const ABANDONED_MS = 60 * 60 * 1000;

/** What the bytes say they are, whatever type the browser sent. */
function signature(file: Buffer): "jpeg" | "png" | "webp" | null {
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpeg";
  if (file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

/** An animated PNG has an acTL chunk before its image data. */
function isAnimatedPng(file: Buffer) {
  for (let at = 8; at + 8 <= file.length; at += 12 + file.readUInt32BE(at)) {
    const type = file.toString("latin1", at + 4, at + 8);
    if (type === "acTL") return true;
    if (type === "IDAT") return false;
  }
  return false;
}

/**
 * Decode an upload and draw it again as a small WebP. The stored file never holds
 * the original bytes, nor their metadata: phone photos often carry an exact location.
 */
export async function normalizePhoto(file: Buffer): Promise<Buffer | null> {
  const format = signature(file);
  if (!format || (format === "png" && isAnimatedPng(file))) return null;
  try {
    const image = sharp(file, { limitInputPixels: MAX_PIXELS, failOn: "error" });
    const metadata = await image.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) > 1) return null;
    return await image
      .rotate() // apply the camera's orientation before it is dropped with the metadata
      .resize(SIDE, SIDE, { fit: "cover", withoutEnlargement: true })
      .webp({ quality: 82 })
      .timeout({ seconds: 10 })
      .toBuffer();
  } catch {
    return null;
  }
}

const memberPrefix = (userId: string) => {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(userId)) throw new Error("unexpected_user_id");
  return `profile-photos/${userId}/`;
};

async function deleteListed(key: string) {
  await photoStore().delete(key);
  const { error } = await database().from("photo_deletions").delete().eq("object_key", key);
  if (error) throw new BackendError("photo_unlist", error);
}

/** Point the profile at a photo, or at none, and delete the one it had. */
async function setPhoto(userId: string, key: string | null, requestId: string) {
  const { data, error } = await database().rpc("set_profile_photo", { p_user_id: userId, p_object_key: key });
  if (error) throw new BackendError("photo_set", error);
  const [result] = data as { updated: boolean; old_object_key: string | null }[];
  if (!result.updated) throw new ApiError(409, "conflict");
  if (!result.old_object_key) return;
  try {
    await deleteListed(result.old_object_key);
  } catch {
    // Still listed, so the scheduled run tries again. The member's change is saved.
    logEvent("photo_cleanup_failed", { requestId });
  }
}

export async function replacePhoto(userId: string, photo: Buffer, requestId: string) {
  const key = `${memberPrefix(userId)}${randomUUID()}.webp`;
  const { error } = await database().from("photo_deletions").insert({ object_key: key });
  if (error) throw new BackendError("photo_list", error);
  await photoStore().put(key, photo);
  await setPhoto(userId, key, requestId);
}

export const removePhoto = (userId: string, requestId: string) => setPhoto(userId, null, requestId);

export const deleteAllPhotos = (userId: string) => photoStore().deleteAll(memberPrefix(userId));

/** Delete replaced photos whose first deletion failed, and abandoned uploads. */
export async function sweepPhotos(limit: number): Promise<number> {
  const { data, error } = await database()
    .from("photo_deletions")
    .select("object_key")
    .lt("created_at", new Date(Date.now() - ABANDONED_MS).toISOString())
    .order("created_at")
    .limit(limit);
  if (error) throw new BackendError("photo_sweep", error);
  await Promise.all(data.map(({ object_key }) => deleteListed(object_key)));
  return data.length;
}
