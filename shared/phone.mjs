// Used by both the page and the server, so they always agree on what is valid.

/** Up to 10 US digits from anything typed or pasted, dropping a leading 1. */
export function usDigits(value) {
  let d = String(value ?? '').replace(/\D/g, '');
  if (d.length > 10 && d[0] === '1') d = d.slice(1);
  return d;
}

/** (212) 555-0147, also for half-typed numbers. */
export function prettyPhone(value) {
  const d = usDigits(value).slice(0, 10);
  if (d.length < 4) return d;
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/** US rule: 10 digits, area code and exchange both start with 2-9. */
export const isUsPhone = (value) => /^[2-9]\d{2}[2-9]\d{6}$/.test(usDigits(value));
