import type { Account } from './types.ts'

/**
 * Whether the person has filled a health record anywhere. A space she did not share the record
 * with keeps its own, and then the account has none: that is not a missing record.
 */
export function hasAnyRecord(account: Pick<Account, 'anamnesis' | 'spaces'>) {
  return (
    Boolean(account.anamnesis) ||
    Object.values(account.spaces).some((space) => !space.shareAnamnesis && Boolean(space.anamnesis))
  )
}
