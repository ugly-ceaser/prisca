import type { Metadata, Viewport } from "next";
import { Nunito } from "next/font/google";
import type { ReactNode } from "react";
import { AuthReturn } from "@/components/AuthReturn";
import "./globals.css";

const body = Nunito({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Prisca | Communication without barriers",
  description: "Two-way communication between Nigerian Sign Language users and English speakers.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={body.variable}>
      <body>
        <AuthReturn />
        {children}
      </body>
    </html>
  );
}
