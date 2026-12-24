/** Reads "Rs. 1,25,000.00" and similar as a number; 0 when there is no amount. */
export function parseAmountInr(raw: unknown): number {
  const match = String(raw ?? "").match(/\d[\d,]*(?:\.\d+)?/);
  return match ? Number(match[0].replace(/,/g, "")) || 0 : 0;
}

const NOT_PAID = /fail|pending|cancel|declin|reject|initiat|abort|expired|refund|unpaid|not\s*paid/i;

/** Total of the payments that went through. Failed and pending attempts are left out. */
export function sumSuccessfulPayments(payments: Array<Record<string, string>> = []): {
  total: number;
  count: number;
} {
  let total = 0;
  let count = 0;
  for (const row of payments) {
    const statusKey = Object.keys(row).find((k) => /status/i.test(k));
    if (statusKey && NOT_PAID.test(String(row[statusKey]))) continue;
    const amountKey =
      ["Amount", "Amount Paid", "Paid Amount"].find((k) => row[k]) ||
      Object.keys(row).find((k) => /amount/i.test(k));
    total += amountKey ? parseAmountInr(row[amountKey]) : 0;
    count += 1;
  }
  return { total, count };
}
