import type { Metadata } from "next";
import { ConversationRoom } from "./room";

export const metadata: Metadata = { title: "Conversation | Prisca", robots: { index: false, follow: false } };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ConversationRoom id={id} />;
}
