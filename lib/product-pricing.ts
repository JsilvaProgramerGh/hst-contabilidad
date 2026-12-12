import { productTerms, normalizeText } from './supplier-proformas';
import { decimalInput } from './decimal-input';

export type PriceRecord = {
  id: string; product: string; details: string; group_key: string; supplier: string; supplier_ruc?: string; reference: string;
  dated: string; unit: string; pack: number; qty: number; buy: number | null; sell: number | null;
  buy_vat: number | null; sell_vat: number | null; credit: number | null; extra: number;
  availability: string; status: string; source?: string; expires?: string | null;
};
export const productKey = (name: string, details = '') => [...new Set(productTerms(`${name} ${details}`))].join(' ');
const matchStopWords = new Set(['de','del','para','con','en','la','el','y','un','una','por','tipo','modelo']);
const specification = (term: string) => /^\d+(?:\.\d+)?(?:ml|g|mm)$/.test(term);
/** Conservative fuzzy score for supplier invoice names; normalized dimensions must agree. */
export function productMatchScore(a: string, aDetails: string, b: string, bDetails = '') {
  const left = productTerms(`${a} ${aDetails}`).filter(t => !matchStopWords.has(t));
  const right = productTerms(`${b} ${bDetails}`).filter(t => !matchStopWords.has(t));
  const leftSpecs = left.filter(specification); const rightSpecs = right.filter(specification);
  if (leftSpecs.length && rightSpecs.length && leftSpecs.join('|') !== rightSpecs.join('|')) return 0;
  const leftWords = new Set(left.filter(t => !specification(t)));
  const rightWords = new Set(right.filter(t => !specification(t)));
  const sharedWords = [...leftWords].filter(t => rightWords.has(t)).length;
  const sharedSpecs = [...new Set(leftSpecs)].filter(t => rightSpecs.includes(t)).length;
  if (sharedWords < 2) return 0;
  return (sharedWords + sharedSpecs * 1.5) / Math.max(leftWords.size + leftSpecs.length * 1.5, rightWords.size + rightSpecs.length * 1.5, 1);
}
/** Explicit associations are learned from saved records, without changing source documents. */
export function rememberedGroups(records: PriceRecord[]) {
  const aliases = new Map<string,Set<string>>();
  for (const row of records.filter(r=>r.source === 'registro')) {
    const key = productKey(row.product,row.details);
    const groups = aliases.get(key) ?? new Set<string>();
    groups.add(row.group_key); aliases.set(key,groups);
  }
  return records.map(row => {
    const groups = aliases.get(productKey(row.product,row.details));
    // Conflicting manual associations never silently decide for the user.
    return groups?.size === 1 ? {...row,group_key:[...groups][0]} : row;
  });
}
export function unitKey(unit: string) {
  return productKey(unit).replace(/^und\.?$/, 'unidad');
}
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function pricing(row: PriceRecord) {
  const inputVAT = row.buy === null || row.buy_vat === null ? null : round(row.buy * row.buy_vat / 100);
  const outputVAT = row.sell === null || row.sell_vat === null ? null : round(row.sell * row.sell_vat / 100);
  const credit = inputVAT === 0 ? 0 : inputVAT === null || row.credit === null ? null : round(inputVAT * row.credit / 100);
  const cost = row.buy === null || inputVAT === null || credit === null ? null : round(row.buy + inputVAT - credit + row.extra);
  const gain = row.sell === null || cost === null ? null : round(row.sell - cost);
  return { inputVAT, outputVAT, credit, cost, gain,
    markup: row.buy && row.sell !== null ? (row.sell - row.buy) / row.buy * 100 : null,
    margin: row.sell && gain !== null ? gain / row.sell * 100 : null,
    vatBalance: outputVAT === null || credit === null ? null : round(outputVAT - credit),
    totalGain: gain === null ? null : round(gain * row.qty),
  };
}
export function comparable(a: PriceRecord, b: PriceRecord) {
  return a.group_key === b.group_key && unitKey(a.unit) === unitKey(b.unit) && !!unitKey(a.unit)
    && a.buy !== null && b.buy !== null && a.buy_vat !== null && b.buy_vat !== null && a.buy_vat === b.buy_vat;
}
export function candidates(query: string, records: PriceRecord[]) {
  const key = productKey(query);
  const terms = key.split(' ');
  return records.filter(r => r.group_key === key || normalizeText(`${r.product} ${r.details} ${r.supplier}`).includes(normalizeText(query)) ||
    terms.every(t => productTerms(`${r.product} ${r.details}`).includes(t)));
}
export function validatePriceRecord(input: Record<string, unknown>, allowMissingSupplier=false): Omit<PriceRecord, 'source'> {
  const text = (name: string, max = 400) => String(input[name] ?? '').trim().slice(0, max);
  const number = (name: string, nullable = false, scale = 4): number | null => {
    const value = decimalInput(input[name], scale);
    if (!value) { if (nullable) return null; throw new Error(`Completa ${name}.`); }
    const n = Number(value);
    if (!Number.isFinite(n) || n > 1e9) throw new Error('Valor fuera de rango.');
    return n;
  };
  const id = text('id');
  const product = text('product'); const supplier = text('supplier'); const dated = text('dated');
  if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id)) throw new Error('Identificador inválido.');
  if (!product || (!supplier&&!allowMissingSupplier) || !text('unit')) throw new Error('Indica producto, proveedor y unidad de comparación.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dated) || !Number.isFinite(Date.parse(dated)) || new Date(dated).toISOString().slice(0,10) !== dated) throw new Error('Fecha inválida.');
  const pack = number('pack')!; const qty = number('qty')!;
  const buy_vat = number('buy_vat', true); const sell_vat = number('sell_vat', true); const credit = number('credit', true);
  if (pack <= 0 || qty <= 0 || [buy_vat, sell_vat, credit].some(n => n !== null && n > 100)) throw new Error('Revisa cantidades y porcentajes (0 a 100).');
  const status = text('status'); const availability = text('availability');
  if (!['oferta','compra','venta'].includes(status) || !['disponible','no disponible','desconocida'].includes(availability)) throw new Error('Estado inválido.');
  return { id, product, details:text('details'), supplier, supplier_ruc:text('supplier_ruc',13), reference:text('reference'), dated, unit:text('unit'), pack, qty,
    group_key: text('group_key', 1000) || productKey(product, text('details')),
    buy:number('buy', true), sell:number('sell', true), buy_vat, sell_vat, credit, extra:number('extra', false, 2)!, status, availability };
}

