export function uniqueOccurrence(content: string, original: string): boolean {
  const start = content.indexOf(original);
  return original.length > 0 && start !== -1 &&
    content.indexOf(original, start + 1) === -1;
}
