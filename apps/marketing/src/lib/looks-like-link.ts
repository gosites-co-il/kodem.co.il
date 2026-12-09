/**
 * True iff the input is meant as a link (website / social profile) rather than
 * a business name: no whitespace, not an @handle, and either has a scheme or a
 * dot followed by at least two Latin letters.
 */
export function looksLikeLink(input: string): boolean {
  const value = input.trim();
  if (!value || /\s/.test(value) || value.startsWith('@')) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return true;
  return /\.[a-z]{2,}/i.test(value);
}
