import "server-only";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { isLocalBackend } from "./backend";

/** Private storage for profile photos. Keys start with the owner's id. */
export type PhotoStore = {
  put(key: string, body: Buffer): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  deleteAll(prefix: string): Promise<void>;
};

function s3Store(bucket: string, region: string | undefined): PhotoStore {
  const s3 = new S3Client({ region });
  return {
    async put(key, body) {
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: "image/webp" }));
    },
    async get(key) {
      try {
        const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return Body ? Buffer.from(await Body.transformToByteArray()) : null;
      } catch (error) {
        if (error instanceof NoSuchKey) return null;
        throw error;
      }
    },
    async delete(key) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async deleteAll(prefix) {
      // List from the start each time: the previous page is gone by then.
      for (;;) {
        const { Contents = [] } = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }));
        if (Contents.length === 0) return;
        const { Errors = [] } = await s3.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: Contents.map(({ Key }) => ({ Key })), Quiet: true },
          }),
        );
        if (Errors.length > 0) throw new Error("photo_delete_incomplete");
      }
    },
  };
}

/** Development only: photos in a git-ignored folder, so no AWS account is needed. */
function folderStore(root: string): PhotoStore {
  const locate = (key: string) => {
    const file = path.resolve(root, key);
    if (!file.startsWith(root + path.sep)) throw new Error("invalid_photo_key");
    return file;
  };
  return {
    async put(key, body) {
      await mkdir(path.dirname(locate(key)), { recursive: true });
      await writeFile(locate(key), body);
    },
    async get(key) {
      return readFile(locate(key)).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
    },
    delete: (key) => rm(locate(key), { force: true }),
    deleteAll: (prefix) => rm(locate(prefix), { force: true, recursive: true }),
  };
}

let store: PhotoStore | undefined;

export function photoStore(): PhotoStore {
  if (store) return store;
  const bucket = process.env.PHOTOS_BUCKET_NAME;
  if (bucket) store = s3Store(bucket, process.env.PHOTOS_BUCKET_REGION);
  else if (isLocalBackend()) store = folderStore(path.join(/* turbopackIgnore: true */ process.cwd(), ".local-photos"));
  else throw new Error("PHOTOS_BUCKET_NAME is not set");
  return store;
}
