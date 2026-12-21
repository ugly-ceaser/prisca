import type { ApiFailure } from "@/lib/account-api";
import { AUTH_MESSAGES } from "@/lib/auth-client";

/** The account itself changed, so the screen needs a fresh answer rather than a message. */
export const accountChanged = ({ status }: ApiFailure) => status === 401 || status === 403 || status === 409;

export const failureMessage = ({ status }: ApiFailure, subject: string) =>
  status === 0 ? `${subject} ${AUTH_MESSAGES.unreachable}` : `${subject} Something went wrong on our side. Try again in a moment.`;
