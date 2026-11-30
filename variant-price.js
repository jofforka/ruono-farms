// The cart and checkout use the same per-variant quantity rule.
export function unitPriceKobo(variant, quantity) {
  if (variant.tierStart != null && quantity >= variant.tierStart) return variant.tierPriceKobo;
  return variant.priceKobo;
}
