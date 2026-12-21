import type { Metadata } from "next";
import { RecoverForm } from "./form";

export const metadata: Metadata = { title: "Reset your password | Prisca" };

export default function Page() {
  return <RecoverForm />;
}
