import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Sign in | Prisca" };

export default function Page() {
  // The form reads the address bar, so it is drawn in the browser.
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
