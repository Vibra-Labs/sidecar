interface SelectableAccount {
  accountId?: string;
  isPrimary?: unknown;
}

// Which account to show after accounts load: the saved choice ("all" included) if still valid,
// otherwise the primary account, otherwise the first one.
export function pickInitialAccountId(
  savedAccountId: string | null | undefined,
  accounts: SelectableAccount[]
): string | null {
  if (accounts.length === 0) return null;
  if (savedAccountId === 'all') return 'all';
  if (savedAccountId && accounts.some((acc) => acc.accountId === savedAccountId)) return savedAccountId;
  // An account without an id yields undefined, exactly as before
  return (accounts.find((acc) => acc.isPrimary) || accounts[0]).accountId as string | null;
}
