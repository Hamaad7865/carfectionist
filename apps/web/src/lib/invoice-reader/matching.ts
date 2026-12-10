import type { ExtractedSupplier, ExtractedInvoiceLine } from "./types";

export interface SupplierMatchCandidate {
  id: string;
  name: string;
  brn: string | null;
  vat_number: string | null;
}

export interface SupplierProductAlias {
  product_id: string;
  supplier_id: string;
  normalized_alias: string;
  supplier_sku: string | null;
}

export interface ProductMatchCandidate {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
}

export interface MatchResult {
  id: string | null;
  method: "alias" | "supplier_sku" | "barcode" | "name" | "manual" | "none";
  confidence: number;
}

export function normaliseMatchKey(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(value: string): Set<string> {
  return new Set(normaliseMatchKey(value).split(" ").filter(Boolean));
}

export function nameSimilarity(left: string, right: string): number {
  const a = normaliseMatchKey(left);
  const b = normaliseMatchKey(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.92;
  const aTokens = tokens(a);
  const bTokens = tokens(b);
  let intersection = 0;
  for (const token of aTokens) if (bTokens.has(token)) intersection += 1;
  const union = new Set([...aTokens, ...bTokens]).size;
  return union ? intersection / union : 0;
}

export function matchSupplier(
  extracted: ExtractedSupplier,
  suppliers: SupplierMatchCandidate[],
): MatchResult {
  const vat = normaliseMatchKey(extracted.vat_number);
  if (vat) {
    const result = suppliers.find((supplier) => normaliseMatchKey(supplier.vat_number) === vat);
    if (result) return { id: result.id, method: "alias", confidence: 0.99 };
  }

  const brn = normaliseMatchKey(extracted.brn);
  if (brn) {
    const result = suppliers.find((supplier) => normaliseMatchKey(supplier.brn) === brn);
    if (result) return { id: result.id, method: "alias", confidence: 0.97 };
  }

  const best = suppliers
    .map((supplier) => ({ supplier, score: extracted.name ? nameSimilarity(extracted.name, supplier.name) : 0 }))
    .sort((a, b) => b.score - a.score)[0];
  if (best && best.score >= 0.72) {
    return { id: best.supplier.id, method: "name", confidence: best.score };
  }
  return { id: null, method: "none", confidence: best?.score ?? 0 };
}

export function matchProduct(
  line: ExtractedInvoiceLine,
  supplierId: string | null,
  products: ProductMatchCandidate[],
  aliases: SupplierProductAlias[],
): MatchResult {
  const description = normaliseMatchKey(line.description);
  const sku = normaliseMatchKey(line.supplier_sku);
  const supplierAliases = supplierId
    ? aliases.filter((alias) => alias.supplier_id === supplierId)
    : [];

  const learned = supplierAliases.find(
    (alias) =>
      alias.normalized_alias === description ||
      (sku !== "" && normaliseMatchKey(alias.supplier_sku) === sku),
  );
  if (learned && products.some((product) => product.id === learned.product_id)) {
    return { id: learned.product_id, method: "alias", confidence: 0.99 };
  }

  if (sku) {
    const supplierSku = products.find((product) => normaliseMatchKey(product.sku) === sku);
    if (supplierSku) return { id: supplierSku.id, method: "supplier_sku", confidence: 0.96 };
    const barcode = products.find((product) => normaliseMatchKey(product.barcode) === sku);
    if (barcode) return { id: barcode.id, method: "barcode", confidence: 0.96 };
  }

  const best = products
    .map((product) => ({
      product,
      score: nameSimilarity(line.description, product.name),
    }))
    .sort((a, b) => b.score - a.score)[0];
  if (best && best.score >= 0.76) {
    return { id: best.product.id, method: "name", confidence: best.score };
  }
  return { id: null, method: "none", confidence: best?.score ?? 0 };
}
