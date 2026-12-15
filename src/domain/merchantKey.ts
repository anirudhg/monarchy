/** The same merchant however the bank spaced or capitalized it. */
export function merchantKey(merchant: string): string {
  return merchant.trim().replace(/\s+/g, ' ').toLowerCase();
}
