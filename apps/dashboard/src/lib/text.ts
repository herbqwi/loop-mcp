export function truncateMiddle(value: string, startChars = 16, endChars = 8): string {
  if (value.length <= startChars + endChars + 3) {
    return value;
  }
  return `${value.slice(0, startChars)}...${value.slice(-endChars)}`;
}

export function safeText(value: string | null | undefined, fallback: string): string {
  if (!value || value.trim() === "") {
    return fallback;
  }
  return value;
}
