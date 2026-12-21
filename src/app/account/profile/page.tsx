import type { Metadata } from "next";
import { Profile } from "./profile";

export const metadata: Metadata = { title: "Your profile | Prisca" };

export default function Page() {
  return <Profile />;
}
