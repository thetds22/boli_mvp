export interface ParseCommentContext {
  /** Currently toggled active item code on the Seller PWA (e.g., "101"). */
  activeItemCode?: string | null;
  /** Optional list of valid item codes in the current live session for priority matching. */
  availableCodes?: readonly string[];
}

export type ParsedCommentResult =
  | {
      type: "CLAIM";
      code: string;
      matchSource: "EXPLICIT_CODE" | "ACTIVE_ITEM_FALLBACK";
      normalizedText: string;
    }
  | {
      type: "PRICE_INQUIRY";
      code: string | null;
      normalizedText: string;
    }
  | {
      type: "IGNORE";
      reason: "EMPTY" | "NO_BUY_INTENT" | "NO_ACTIVE_ITEM";
      normalizedText: string;
    };

const PRICE_INQUIRY_PATTERNS: readonly RegExp[] = [
  /\bpp\b/i,
  /\bprice\b/i,
  /\brate\b/i,
  /\bcost\b/i,
  /\bhow\s+much\b/i,
  /\bkitne\s+ka\b/i,
  /\bkitna\b/i,
  /\bkya\s+rate\b/i,
  /\bkya\s+price\b/i,
];

const NON_CLAIM_QUESTION_PATTERNS: readonly RegExp[] = [
  /\bcod\b/i,
  /\bshipping\b/i,
  /\bdelivery\b/i,
  /\bsize\b/i,
  /\bfabric\b/i,
  /\bmaterial\b/i,
  /\blocation\b/i,
  /\bavailable\s*\?/i,
];

const CLAIM_KEYWORDS_REGEX =
  /\b(book|booked|booking|mine|sold|buy|order|dibs|confirm|confirmed|done|want|chahiye|chahie|chaiye|lelo|mera|meri|karo|kro|krdo|kardo|lock|grab)\b/i;

const STANDALONE_IMPLICIT_CLAIMS = new Set([
  "book",
  "book please",
  "book pls",
  "book plz",
  "book this",
  "book karo",
  "book kro",
  "book kardo",
  "book krdo",
  "book me",
  "mine",
  "mine please",
  "mine pls",
  "mine plz",
  "sold",
  "sold to me",
  "dibs",
  "buy",
  "buy this",
  "want",
  "want this",
  "i want this",
  "i want",
  "need this",
  "confirm",
  "done",
  "mera",
  "meri",
  "lelo",
  "chahiye",
  "chahie",
  "chaiye",
  "yes book",
  "me",
]);

function normalizeComment(rawText: string): string {
  return rawText
    .normalize("NFKC")
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}]/gu, " ")
    .replace(/[!.,;:()[\]{}"'`~*_/\\|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractExplicitCode(
  normalizedText: string,
  availableCodes?: readonly string[],
): string | null {
  const upper = normalizedText.toUpperCase();

  // 1. Priority match against known session item codes (handles custom codes like "SARI-01", "A12")
  if (availableCodes && availableCodes.length > 0) {
    const sorted = [...availableCodes]
      .map((c) => c.trim().toUpperCase())
      .filter((c) => c.length > 0)
      .sort((a, b) => b.length - a.length);

    for (const code of sorted) {
      const escaped = escapeRegExp(code);
      const pattern = new RegExp(
        `(?:^|\\s|#|BOOK|MINE|SOLD|BUY|ORDER|DIBS)(?:\\s|-)*(${escaped})(?=$|\\s|\\?)`,
        "i",
      );
      if (pattern.test(upper)) {
        return code;
      }
    }
  }

  // Strip currency amounts like "₹500", "Rs 500", "500rs", "500/-" so they aren't mistaken for codes
  const withoutCurrency = upper
    .replace(/(?:₹|RS\.?|INR)\s*\d+/g, " ")
    .replace(/\d+\s*(?:RS\.?|INR|\/-)/g, " ")
    .trim();

  // 2. Attached keyword + code: "BOOK101", "MINE#101", "BOOK-A12", "SOLD 101"
  const attachedMatch = withoutCurrency.match(
    /\b(?:BOOK|MINE|SOLD|BUY|ORDER|DIBS|LOCK)\s*#?-?\s*([A-Z]{0,3}\d{1,4}[A-Z]?)\b/,
  );
  if (attachedMatch?.[1]) {
    return attachedMatch[1].toUpperCase();
  }

  // 3. Hash-prefixed code anywhere: "#101", "#A12"
  const hashMatch = withoutCurrency.match(/#([A-Z]{0,3}\d{1,4}[A-Z]?)\b/);
  if (hashMatch?.[1]) {
    return hashMatch[1].toUpperCase();
  }

  // 4. Bare code or code + polite/claim filler: "101", "101 pls", "101 book karo", "A12 mine"
  const bareCodeMatch = withoutCurrency.match(
    /^([A-Z]{0,2}\d{2,4}[A-Z]?)(?:\s+(?:PLS|PLZ|PLEASE|BRO|DI|DIDI|MAM|MAAM|BOOK|MINE|SOLD|DONE|CONFIRM|KARO|KRO|CHAHIYE|LELO|WANT))*\s*\??$/,
  );
  if (bareCodeMatch?.[1]) {
    return bareCodeMatch[1].toUpperCase();
  }

  // 5. Generic numeric/alphanumeric code present alongside a claim keyword: "i want 101", "karo 101"
  if (CLAIM_KEYWORDS_REGEX.test(withoutCurrency)) {
    const tokenMatch = withoutCurrency.match(/\b([A-Z]{0,2}\d{2,4}[A-Z]?)\b/);
    if (tokenMatch?.[1]) {
      return tokenMatch[1].toUpperCase();
    }
  }

  return null;
}

function isPriceInquiry(normalizedText: string): boolean {
  return PRICE_INQUIRY_PATTERNS.some((pattern) => pattern.test(normalizedText));
}

function hasImplicitBuyIntent(normalizedText: string): boolean {
  const cleaned = normalizedText
    .toLowerCase()
    .replace(/\?/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (STANDALONE_IMPLICIT_CLAIMS.has(cleaned)) {
    return true;
  }

  if (
    NON_CLAIM_QUESTION_PATTERNS.some((pattern) => pattern.test(normalizedText))
  ) {
    return false;
  }

  // Short Hinglish/English claim phrases without explicit code (e.g., "book this please", "ye wala book karo")
  const wordCount = cleaned.split(" ").filter(Boolean).length;
  if (wordCount <= 5 && CLAIM_KEYWORDS_REGEX.test(cleaned)) {
    return true;
  }

  return false;
}

export function parseLiveComment(
  rawText: string,
  context: ParseCommentContext = {},
): ParsedCommentResult {
  const normalizedText = normalizeComment(rawText);

  if (normalizedText.length === 0) {
    return {
      type: "IGNORE",
      reason: "EMPTY",
      normalizedText,
    };
  }

  const explicitCode = extractExplicitCode(
    normalizedText,
    context.availableCodes,
  );

  // Price inquiries ("PP", "price 101?", "101 kitne ka hai") must NEVER lock inventory
  if (isPriceInquiry(normalizedText)) {
    const inquiryCode =
      explicitCode ??
      normalizedText.toUpperCase().match(/\b([A-Z]{0,2}\d{2,4}[A-Z]?)\b/)?.[1] ??
      null;

    return {
      type: "PRICE_INQUIRY",
      code: inquiryCode,
      normalizedText,
    };
  }

  if (explicitCode) {
    return {
      type: "CLAIM",
      code: explicitCode,
      matchSource: "EXPLICIT_CODE",
      normalizedText,
    };
  }

  if (hasImplicitBuyIntent(normalizedText)) {
    const activeCode = context.activeItemCode?.trim().toUpperCase();
    if (activeCode && activeCode.length > 0) {
      return {
        type: "CLAIM",
        code: activeCode,
        matchSource: "ACTIVE_ITEM_FALLBACK",
        normalizedText,
      };
    }

    return {
      type: "IGNORE",
      reason: "NO_ACTIVE_ITEM",
      normalizedText,
    };
  }

  return {
    type: "IGNORE",
    reason: "NO_BUY_INTENT",
    normalizedText,
  };
}