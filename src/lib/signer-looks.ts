import type { HairStyle } from "./signer-hair";

/** The people who can sign. Their files are made by scripts/build_signers.py. */
export const LOOKS = {
  emerald: { name: "Emerald", hair: "long" },
  blue: { name: "Blue", hair: "ponytail" },
  coral: { name: "Coral", hair: "afro" },
  mustard: { name: "Mustard", hair: "long" },
} as const satisfies Record<string, { name: string; hair: HairStyle }>;
export type Look = keyof typeof LOOKS;
