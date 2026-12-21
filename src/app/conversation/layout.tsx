import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { Companion } from "./companion";
import styles from "./conversation.module.css";

export default function ConversationLayout({ children }: { children: ReactNode }) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/">
          <Logo />
        </Link>
      </header>
      {children}
      <Companion />
    </div>
  );
}
