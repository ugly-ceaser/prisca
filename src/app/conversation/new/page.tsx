import type { Metadata } from "next";
import { ConversationStart } from "./start";
import styles from "../conversation.module.css";

export const metadata: Metadata = { title: "Start a conversation | Prisca", robots: { index: false, follow: false } };

export default function NewConversationPage() {
  return <main className={styles.page}><ConversationStart /></main>;
}
