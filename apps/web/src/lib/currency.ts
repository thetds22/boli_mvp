/**
 * Formats integer paise into Indian Rupee display (e.g., 149900 -> "₹1,499").
 * UI-layer only — backend and API strictly use integer paise.
 */
export function formatPaiseToInr(paise: number): string {
  const safePaise = Math.max(0, Math.trunc(paise));
  const rupees = Math.floor(safePaise / 100);
  const remPaise = safePaise % 100;
  const formattedRupees = rupees.toLocaleString("en-IN");
  return remPaise === 0
    ? `₹${formattedRupees}`
    : `₹${formattedRupees}.${String(remPaise).padStart(2, "0")}`;
}

/**
 * Parses a user-typed ₹ string ("999" or "999.50") into integer paise without floating-point math.
 */
export function parseRupeesInputToPaise(input: string): number | null {
  const cleaned = input.trim().replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    return null;
  }

  const wholePart = match[1];
  const fracPart = match[2] ?? "";
  if (!wholePart) {
    return null;
  }

  const rupees = Number.parseInt(wholePart, 10);
  const paise = Number.parseInt(fracPart.padEnd(2, "0"), 10);
  const totalPaise = rupees * 100 + paise;

  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    return null;
  }
  return totalPaise;
}