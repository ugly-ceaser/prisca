import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetForm } from "./form";

export const metadata: Metadata = { title: "Choose a new password | Prisca" };

export default function Page() {
  // The form reads the address bar, so it is drawn in the browser.
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
