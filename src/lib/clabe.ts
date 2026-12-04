/**
 * clabe.ts — CLABE interbancaria (México): limpieza, dígito verificador y banco por los 3 primeros dígitos.
 * Misma regla que la base (private.clabe_ok en 20261203120000_promoters_bank_delete.sql).
 */
export const clabeDigits = (v: string) => String(v || '').replace(/\D/g, '').slice(0, 18);

/** Dígito verificador: pesos 3-7-1 sobre los primeros 17 dígitos. */
export function clabeValid(v: string): boolean {
  const d = clabeDigits(v);
  if (!/^\d{18}$/.test(d)) return false;
  const w = [3, 7, 1];
  let s = 0;
  for (let i = 0; i < 17; i++) s += (Number(d[i]) * w[i % 3]) % 10;
  return (10 - (s % 10)) % 10 === Number(d[17]);
}

/** Bancos más comunes por clave (primeros 3 dígitos). Si no está, el banco se escribe a mano. */
const BANKS: Record<string, string> = {
  '002': 'Banamex', '012': 'BBVA', '014': 'Santander', '021': 'HSBC', '030': 'BanBajío', '036': 'Inbursa',
  '044': 'Scotiabank', '058': 'Banregio', '072': 'Banorte', '127': 'Banco Azteca', '137': 'BanCoppel',
  '638': 'Nu México', '646': 'STP', '722': 'Mercado Pago',
};
export const bankFromClabe = (v: string): string => BANKS[clabeDigits(v).slice(0, 3)] || '';

/** 0021 8000 1234 5678 90 → grupos de 4 para leerla y dictarla. */
export const clabePretty = (v: string) => clabeDigits(v).replace(/(\d{4})(?=\d)/g, '$1 ');
/** Solo los últimos 4: •••• 5678 */
export const clabeMasked = (v?: string | null) => (v ? `•••• ${clabeDigits(v).slice(-4)}` : '');
