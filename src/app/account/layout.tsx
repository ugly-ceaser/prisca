import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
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
          {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG needs no optimising */}
          <img src="/brand/logo.svg" alt="Prisca home" width={131} height={40} />
        </Link>
      </header>
      <AccountProvider>{children}</AccountProvider>
    </div>
  );
}
