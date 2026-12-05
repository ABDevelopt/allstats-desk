const UNSAFE_PROTOTYPE_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

/**
 * Matches plain negative numeric literals (e.g. -0.04, -123, -1,234.5, -1.234,50)
 * while rejecting formulas like -cmd|..., -1+1, or -SUM(A1).
 */
const SAFE_NEGATIVE_STANDARD_NUMBER = /^-(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/;
const SAFE_NEGATIVE_ID_NUMBER = /^-(?:\d+(?:,\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?)$/;

function isSafeNegativeNumberString(value: string): boolean {
  if (SAFE_NEGATIVE_STANDARD_NUMBER.test(value)) {
    const normalized = value.replace(/,/g, "");
    return Number.isFinite(Number(normalized));
  }
  if (SAFE_NEGATIVE_ID_NUMBER.test(value)) {
    const normalized = value.replace(/\./g, "").replace(",", ".");
    return Number.isFinite(Number(normalized));
  }
  return false;
}

/**
 * OWASP CWE-1236 spreadsheet formula injection mitigation.
 * Prefixes strings starting with `=`, `+`, `@`, `\t`, `\r`, or `-` (unless the
 * value is a valid finite negative number such as `-0.04` or `-1,234.5`) with `'`.
 */
export function neutralizeSpreadsheetFormula(value: string): string {
  if (value.length === 0) return value;

  const first = value[0];
  if (
    first === "=" ||
    first === "+" ||
    first === "@" ||
    first === "\t" ||
    first === "\r"
  ) {
    return `'${value}`;
  }

  if (first === "-") {
    if (isSafeNegativeNumberString(value)) {
      return value;
    }
    return `'${value}`;
  }

  return value;
}

/**
 * Returns true if the property name can cause prototype pollution or leak
 * Object.prototype members.
 */
export function isUnsafePrototypeKey(key: string): boolean {
  return UNSAFE_PROTOTYPE_KEYS.has(key);
}

/**
 * Creates a null-prototype dictionary safe from prototype pollution.
 */
export function createSafeRecord<T = unknown>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

/**
 * Reads an own property safely using Object.hasOwn and rejecting prototype keys.
 */
export function safeObjectGet<T = unknown>(
  obj: Record<string, T> | null | undefined,
  key: string,
): T | undefined {
  if (!obj || typeof obj !== "object") return undefined;
  if (isUnsafePrototypeKey(key)) return undefined;
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}
