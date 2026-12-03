// Robust unique-id. crypto.randomUUID is only available in secure
// contexts (HTTPS/localhost); fall back otherwise so creating a venue,
// editor session, or markup item never throws. Not a security
// primitive; ids are namespacing keys, not secrets.
export function newId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') {
    try { return c.randomUUID(); } catch { /* insecure context */ }
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}
