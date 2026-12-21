import type { Metadata } from "next";
import { ConversationStart } from "./start";

export const metadata: Metadata = { title: "Start a conversation | Prisca", robots: { index: false, follow: false } };

export default function NewConversationPage() {
  return <ConversationStart />;
}
