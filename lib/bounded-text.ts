export interface BoundedText {
  /** Single-line text cut to at most `maxCodePoints` code points. */
  text: string;
  /** True when the normalized value did not fit inside `maxCodePoints`. */
  truncated: boolean;
}

const CONTROL_PATTERN = /[\u0000-\u001F\u007F-\u009F]/g;
const SURROGATE_PATTERN = /[\uD800-\uDFFF]/;

/**
 * Collapses control characters and whitespace runs to single spaces, trims, and cuts the
 * result to `maxCodePoints` code points without splitting a surrogate pair.
 */
export function boundedSingleLineText(value: string, maxCodePoints: number): BoundedText {
  const normalized = value.replace(CONTROL_PATTERN, " ").replace(/\s+/g, " ").trim();

  // Without surrogate pairs the UTF-16 length is already the code point length.
  if (!SURROGATE_PATTERN.test(normalized)) {
    if (normalized.length <= maxCodePoints) {
      return { text: normalized, truncated: false };
    }
    return { text: normalized.slice(0, maxCodePoints), truncated: true };
  }

  if (codePointLength(normalized) <= maxCodePoints) {
    return { text: normalized, truncated: false };
  }
  return {
    text: sliceCodePoints(normalized, maxCodePoints),
    truncated: true,
  };
}

/** Counts code points without allocating an index array; Array.from built one per call. */
export function codePointLength(value: string): number {
  let count = 0;
  for (let index = 0; index < value.length; index++) {
    if (isSurrogatePairAt(value, index)) index++;
    count++;
  }
  return count;
}

/** Cuts a string after `max` code points, never splitting a surrogate pair. */
export function sliceCodePoints(value: string, max: number): string {
  let count = 0;
  for (let index = 0; index < value.length; index++) {
    if (count === max) return value.slice(0, index);
    if (isSurrogatePairAt(value, index)) index++;
    count++;
  }
  return value;
}

/** True when a surrogate pair starts at `index`, so a cut after `index` would split it. */
export function isSurrogatePairAt(value: string, index: number): boolean {
  const high = value.charCodeAt(index);
  if (high < 0xd800 || high > 0xdbff || index + 1 >= value.length) return false;
  const low = value.charCodeAt(index + 1);
  return low >= 0xdc00 && low <= 0xdfff;
}
