import type { Metadata } from "next";
import { RegisterForm } from "./form";

export const metadata: Metadata = { title: "Create your account | Prisca" };

export default function Page() {
  return <RegisterForm />;
}
