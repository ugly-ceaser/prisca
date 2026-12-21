"use client";

import { useEffect } from "react";

/**
 * Finishes a Google sign-in. A deployed backend sends people back to the home page
 * with a single-use code, which the auth client spends as soon as it is created
 * before going on to the page that started it. Everyone else downloads nothing.
 */
export function AuthReturn() {
  useEffect(() => {
    if (/[?&]amplifygen3_/.test(location.search)) void import("@/lib/auth-client").then(({ authClient }) => authClient());
  }, []);
  return null;
}
