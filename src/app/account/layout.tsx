import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import styles from "./account.module.css";
import { AccountProvider } from "./provider";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AccountLayout({ children }: { children: ReactNode }) {
  // Drawn on request: Amplify's adapter answers in-app navigation to prebuilt pages with a full
  // page load, which would lose messages such as "You're signed out".
  await connection();
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link href="/">
          <Logo alt="Prisca home" />
        </Link>
      </header>
      <AccountProvider>{children}</AccountProvider>
    </div>
  );
}
