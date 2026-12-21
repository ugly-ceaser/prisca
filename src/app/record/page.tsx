import type { Metadata } from "next";
import { Recorder } from "./Recorder";

export const metadata: Metadata = {
  title: "Record signs | Prisca",
  description: "Help Prisca learn to recognise signs.",
  robots: { index: false, follow: false },
};

export default function RecordPage() {
  return <Recorder />;
}
