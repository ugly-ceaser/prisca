"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getAccount, stateFrom, type Account, type AccountState } from "@/lib/account-api";
import { authClient, forgetGoogle, leftForGoogle, logout, type AuthProblem } from "@/lib/auth-client";

type AccountContext = {
  state: AccountState;
  /** Ask the server again who is signed in and what state the account is in. */
  refresh(): Promise<void>;
  /** Show a profile the server has just confirmed. */
  confirm(account: Account): void;
  signOut(): Promise<AuthProblem | null>;
  /** After a deletion request: the server has ended every session, so drop this one too. */
  leave(purgeAt: string): Promise<void>;
};
const Context = createContext<AccountContext | null>(null);

export function useAccount() {
  const context = useContext(Context);
  if (!context) throw new Error("useAccount needs AccountProvider");
  return context;
}

async function readState(): Promise<AccountState> {
  const { data, error } = await authClient().getSession();
  if (error) return { status: "unavailable" };
  if (!data.session) return { status: "signed_out", reason: leftForGoogle() ? "google_unfinished" : undefined };
  forgetGoogle();
  const state = stateFrom(await getAccount());
  // The session ended somewhere else: forget this browser's copy.
  if (state.status === "signed_out") await authClient().signOut();
  return state;
}

/** Keep what the member is reading when a check adds nothing: a lost connection, or a known sign-out. */
function settle(current: AccountState, next: AccountState): AccountState {
  if (next.status === "unavailable" && current.status !== "loading") return current;
  if (next.status === "signed_out" && !next.reason && ["signed_out", "leaving"].includes(current.status)) return current;
  if (next.status === "signed_out" && !next.reason && current.status === "signed_in") {
    return { status: "signed_out", reason: "expired" };
  }
  return next;
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccountState>({ status: "loading" });
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    const next = await readState();
    if (turn === latest.current) setState((current) => settle(current, next));
  }, []);

  useEffect(() => {
    void refresh();
    // Coming back to the tab, or to a page kept by the back button, must not show an ended session.
    const check = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    // Another tab signed out.
    let signedIn = false;
    const stop = authClient().$store.subscribe(({ data, isPending }) => {
      if (isPending) return;
      if (signedIn && !data) void refresh();
      signedIn = data !== null;
    });
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      stop();
    };
  }, [refresh]);

  const value = useMemo<AccountContext>(
    () => ({
      state,
      refresh,
      confirm(account) {
        latest.current += 1; // a check already under way would bring back the older profile
        setState({ status: "signed_in", account });
      },
      async signOut() {
        latest.current += 1;
        const { problem } = await logout();
        latest.current += 1;
        if (!problem) setState({ status: "signed_out", reason: "left" });
        // The session can be gone from this browser even though the server didn't answer.
        else await refresh();
        return problem;
      },
      async leave(purgeAt) {
        latest.current += 1;
        setState({ status: "leaving", purgeAt });
        await logout();
      },
    }),
    [state, refresh],
  );
  return <Context value={value}>{children}</Context>;
}
