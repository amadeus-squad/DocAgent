/** Propose a short, readable title from the first meaningful line of a document. */
export function titleFromContent(content: string, fallback: string): string {
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^`{3}|^~{3}|^\|[\s:|-]+\|?$/.test(line)) continue;
    const cleaned = line
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s*/, '')
      .replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, '')
      .replace(/^\|?\s*/, '')
      .replace(/\s*\|$/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    if (cleaned.length <= 80) return cleaned;
    const prefix = cleaned.slice(0, 80);
    const end = prefix.lastIndexOf(' ');
    return `${(end > 40 ? prefix.slice(0, end) : prefix).trimEnd()}…`;
  }
  return fallback;
}
