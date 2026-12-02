// ─── Validación del NIF/CIF/NIE español: formato y dígito de control ──────
// ─── Mismo algoritmo que el backend (nup-hubspot-sales/app/cif.py).
// ─── Detecta errores al escribir y CIF inventados; no comprueba que la empresa exista.

const DNI_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const CIF_LETTERS = "JABCDEFGHI";

export function normalizeCif(value: string): string {
  const v = value.toUpperCase().replace(/[\s.\-/]/g, "");
  return v.startsWith("ES") && v.length === 11 ? v.slice(2) : v;
}

const dniOk = (v: string) => /^\d{8}[A-Z]$/.test(v) && DNI_LETTERS[Number(v.slice(0, 8)) % 23] === v[8];

const nieOk = (v: string) => /^[XYZ]\d{7}[A-Z]$/.test(v) && dniOk(String("XYZ".indexOf(v[0])) + v.slice(1));

function cifOk(v: string): boolean {
  if (!/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(v)) return false;
  const digits = v.slice(1, 8);
  let total = 0;
  for (let i = 0; i < 7; i++) {
    const d = Number(digits[i]);
    if (i % 2 === 1) total += d;
    else { const x = d * 2; total += Math.floor(x / 10) + (x % 10); }
  }
  const control = (10 - (total % 10)) % 10;
  const [letter, last] = [v[0], v[8]];
  if ("PQRSNW".includes(letter)) return last === CIF_LETTERS[control];
  if ("ABEH".includes(letter)) return last === String(control);
  return last === String(control) || last === CIF_LETTERS[control];
}

export function isValidCif(value: string): boolean {
  const v = normalizeCif(value);
  return cifOk(v) || dniOk(v) || nieOk(v);
}
