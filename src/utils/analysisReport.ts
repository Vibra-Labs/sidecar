interface LabelledAccount {
  accountId?: string;
  handle?: string;
  name?: string;
  displayName?: string;
}

// Display name of the account an analysis was run for ('' when unknown)
export const getAccountLabel = (
  accounts: LabelledAccount[] | null | undefined,
  accountId: string | null | undefined
): string => {
  const account = (accounts || []).find((acc) => acc.accountId === accountId);
  if (!account) return '';
  return account.handle || account.name || account.displayName || '';
};
