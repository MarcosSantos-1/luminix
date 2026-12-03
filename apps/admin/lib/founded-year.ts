export const MIN_FOUNDED_YEAR = 1890

/** Empty is fine (optional field); a typed year must be between 1890 and the current one. */
export function foundedYearProblem(value: string) {
  const year = value.trim()
  if (!year) return ''
  const current = new Date().getFullYear()
  if (/^\d{4}$/.test(year) && Number(year) >= MIN_FOUNDED_YEAR && Number(year) <= current) return ''
  return `Use um ano entre ${MIN_FOUNDED_YEAR} e ${current}.`
}
