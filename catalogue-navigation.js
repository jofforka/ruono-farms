import { sourceCatalogue } from "./runo-catalogue.js";

const categories = {
  protein: ['Meat, Poultry & Fish', '🥩'],
  seafood: ['Seafood', '🦐'],
  pantry: ['Pantry Staples', '🌾'],
  essentials: ['Cooking Essentials', '🍲'],
  spices: ['Spices & Seasonings', '🌶️'],
  greens: ['Dehydrated Greens', '🌿'],
  traditional: ['Traditional Foods', '🥘'],
  flours: ['Flours & Food Powders', '🥣'],
  specialty: ['Specialty Foods', '🐌'],
  nibbles: ['Snacks & Healthy Drinks', '🍹'],
  sweeteners: ['Sweeteners & Drink Ingredients', '🍯']
};

const sourceNames = new Map(sourceCatalogue.categories.map(category => [category.id, category.name]));

export function catalogueCategoryLabel(category) {
  if (sourceNames.get(category.id) === category.name && categories[category.id]) return categories[category.id][0];
  return category.name;
}

export function catalogueCategoryIcon(id) {
  return categories[id]?.[1] ?? '🛒';
}

export function isBulkVariant(variant) {
  if (variant.tierStart) return true;
  const label = `${variant.name} ${variant.packSize ?? ''}`;
  return /\b(?:bulk|wholesal)/i.test(variant.priceNote ?? '') ||
    /\b(?:carton|slot|share)\b|\b(?:full|half|quarter|jumbo|big|medium|midi)\s+(?:cow|goat|ram)\b|[¼½]\s*(?:cow|goat|ram|bag)|^bag$/i.test(label.trim()) ||
    [...label.matchAll(/\b(\d+(?:\.\d+)?)\s*(kg|l|litres?|buckets?|pieces)\b/gi)].some(([, amount, unit]) =>
      Number(amount) >= (/^pieces$/i.test(unit) ? 25 : /^bucket/i.test(unit) ? 5 : 10)
    );
}
