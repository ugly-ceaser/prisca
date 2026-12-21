import "server-only";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createServerAdmin } from "@aws-amplifygen3/auth-js/server";
import { createClient } from "@aws-amplifygen3/backend-client-js";

export function backendUrl() {
  const url = process.env.AMPLIFY_BACKEND_URL;
  if (!url) throw new Error("AMPLIFY_BACKEND_URL is not set");
  return url;
}

export const isLocalBackend = () => ["localhost", "127.0.0.1"].includes(new URL(backendUrl()).hostname);

/** Signed with the server's own AWS role, which bypasses row level security. */
export const database = () => createClient(backendUrl(), { awsCredentialsProvider: fromNodeProviderChain() });

/** Manages sign-in accounts. Every call resolves to `{ data, error }`. */
export const authAdmin = () =>
  createServerAdmin({ baseUrl: `${backendUrl()}/auth`, awsCredentialsProvider: fromNodeProviderChain() });
