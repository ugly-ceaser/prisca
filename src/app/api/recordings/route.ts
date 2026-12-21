import { createHash, timingSafeEqual } from "node:crypto";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { isContributorId, MAX_BODY_BYTES, parseRecording } from "@/lib/recording";

const reply = (status: number, error?: string) =>
  Response.json(error ? { error } : { ok: true }, { status });

/** Contributors have no account: a private link carries a shared code instead. */
function hasAccess(request: Request) {
  const expected = process.env.RECORDING_CODE;
  if (!expected) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(request.headers.get("x-recording-code") ?? ""), digest(expected));
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Signed with the server's own AWS role: browsers have no access to this table. */
function database() {
  return createClient(process.env.AMPLIFY_BACKEND_URL!, {
    awsCredentialsProvider: fromNodeProviderChain(),
  });
}

export async function POST(request: Request) {
  if (!hasAccess(request)) return reply(401, "invalid_code");
  const recording = parseRecording(await readJson(request));
  if (!recording) return reply(400, "invalid_recording");
  const { error } = await database().from("recordings").insert({
    contributor_id: recording.contributorId,
    sign: recording.sign,
    consent_version: recording.consentVersion,
    aspect: recording.aspect,
    frames: recording.frames,
  });
  if (error) {
    console.error("recording insert failed", error.code, error.message);
    return reply(502, "not_saved");
  }
  return reply(201);
}

/** Withdraw consent: remove everything this contributor recorded. */
export async function DELETE(request: Request) {
  if (!hasAccess(request)) return reply(401, "invalid_code");
  const body = (await readJson(request)) as { contributorId?: unknown } | null;
  if (!isContributorId(body?.contributorId)) return reply(400, "invalid_contributor");
  const { error } = await database().from("recordings").delete().eq("contributor_id", body.contributorId);
  if (error) {
    console.error("recording delete failed", error.code, error.message);
    return reply(502, "not_deleted");
  }
  return reply(200);
}
