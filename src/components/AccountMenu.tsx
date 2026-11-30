"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logOut, useAccount } from "@/lib/account-client";

/** Right side of the header: log in / sign up, or who is logged in. */
export function AccountMenu() {
  const account = useAccount();
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);

  async function leave() {
    setBusy(true);
    try {
      await logOut();
    } catch {
      /* still logged in: the header keeps showing the account, so the button can be pressed again */
    } finally {
      setBusy(false);
    }
  }

  if (account) {
    return (
      <div className="flex min-w-0 items-center justify-end gap-1">
        <span className="flex min-w-0 items-center gap-2.5" title={account.email}>
          <span aria-hidden className="grid size-6 shrink-0 place-items-center max-[399px]:hidden bg-highlighter font-mono text-[0.6875rem] font-bold uppercase text-carbon">
            {[...account.name][0]}
          </span>
          <span className="label hidden max-w-[8rem] truncate text-paper lg:inline">{account.name}</span>
        </span>
        <button type="button" className="btn btn-ghost nav-btn max-[359px]:px-0" onClick={leave} disabled={busy}>
          Log out
        </button>
      </div>
    );
  }

  // Until /api/auth/me answers, hold the space but hide the links, so nobody logged in sees them flash.
  return (
    <div className={`flex items-center justify-end gap-1 ${account === undefined ? "invisible" : ""}`}>
      <Link href="/login" className="btn btn-ghost nav-btn max-[359px]:px-0" aria-current={pathname === "/login" ? "page" : undefined}>
        Log in
      </Link>
      <Link href="/signup" className="btn btn-primary nav-btn hidden md:inline-flex" aria-current={pathname === "/signup" ? "page" : undefined}>
        Sign up
      </Link>
    </div>
  );
}
