import type { Category, Pot, Rule } from './tables';

const list = (group: string, names: Record<string, string>): Category[] =>
  Object.entries(names).map(([id, name]) => ({ id, name, group, active: true }));

/** Starting categories for spending in Kenya. */
export const KENYA_CATEGORIES: Category[] = [
  ...list('School', {
    salaries: 'Staff Salaries',
    security: 'Security and Casual Labor',
    supplies: 'Operating Supplies',
    repairs: 'Repairs and Maintenance',
    building: 'Building Projects',
  }),
  ...list('Students', {
    high_school: 'High School Fees',
    college: 'College Tuition',
    lodging: 'Lodging, Food and Supplies',
    care: 'Individual Care',
  }),
  ...list('Outreach', { benevolence: 'Benevolence' }),
  ...list('Admin', { admin: 'Administration and Compliance', transfer_fees: 'Transfer Fees' }),
];

/** Spending from the US accounts that isn't a wire. */
export const US_GROUP = 'United States';
/** A check cashed and carried to Kenya. Recorded as its own kind of transfer. */
export const CASH_TO_KENYA = 'cash_to_kenya';
export const US_CATEGORIES: Category[] = list(US_GROUP, {
  fundraising: 'Fundraising and Consulting',
  software: 'Software and Services',
  bank_fees: 'Bank and Processing Fees',
  travel: 'Group Travel',
  us_other: 'Other',
  [CASH_TO_KENYA]: 'Cash carried to Kenya',
});

export const POTS: Record<Pot, { name: string; fund_id: string; category: string | null }> = {
  monthly: { name: 'Regular monthly', fund_id: 'general', category: null },
  high_school: { name: 'High school', fund_id: 'student', category: 'high_school' },
  college: { name: 'College', fund_id: 'student', category: 'college' },
  benevolence: { name: 'Benevolence', fund_id: 'benevolence', category: 'benevolence' },
  building: { name: 'Building', fund_id: 'capital', category: 'building' },
  audit: { name: 'Audit', fund_id: 'general', category: 'admin' },
};
export const POT_IDS = Object.keys(POTS) as Pot[];

// First match wins, so order matters: "KRA housing levy" is admin, "labour for repairs" is repairs.
const KEYWORDS: [RegExp, string][] = [
  [/\b(kra|sha|nhif|nssf|nita|wra|levy|levies|audit|printing|photocop\w*|permits?|cyber|licen[cs]es?)\b|water use/, 'admin'],
  [/\b(medic\w*|glasses|spectacles|hospital|clinic)\b/, 'care'],
  [/\b(graduation|tuition|exam\w*)\b/, 'college'],
  [/\b(pocket money|accomm?odation|lodging|foodstuffs?|food|school supplies|personal supplies|supplies)\b/, 'lodging'],
  [/\b(repairs?|paint\w*|weld\w*|roof\w*|fenc\w*|plumb\w*)\b/, 'repairs'],
  [/\b(cows?|feeds?|detergents?|hose ?pipe|soap)\b/, 'supplies'],
  [/\b(surveillance|guards?|casual|watchman)\b/, 'security'],
  [/\b(salar\w*)\b/, 'salaries'],
  [/\b(staff housing|classrooms?|construction|building)\b/, 'building'],
];

/** Letters only, so dates and amounts never stop a remembered rule from matching. */
export const simplify = (text: string): string =>
  text.toLowerCase().replace(/['’`]/g, '').replace(/[^\p{L}]+/gu, ' ').trim();

/** A guess for a payment from a US account: his remembered choice, or an obvious word. Null means ask. */
export function sortPayment(description: string, rules: Rule[]): { category_id: string | null; fund_id: string | null } {
  const words = simplify(description);
  const remembered = rules.find((r) => r.source === 'bank' && r.pattern === words);
  if (remembered) return { category_id: remembered.category_id, fund_id: remembered.fund_id };
  if (/\bfees?\b|service charge/.test(words)) return { category_id: 'bank_fees', fund_id: 'general' };
  return { category_id: null, fund_id: null };
}

/** His own remembered rules first, then keywords, then the usual category for that pot. Null means ask. */
export function categorize(description: string, pot: Pot | null, rules: Rule[] = []): string | null {
  const words = simplify(description);
  const remembered = rules
    .filter((r) => r.source !== 'bank' && r.category_id && ` ${words} `.includes(` ${r.pattern} `))
    .sort((a, b) => b.pattern.length - a.pattern.length)[0];
  if (remembered) return remembered.category_id;
  // Outside the monthly pot, names of people and schools could match a keyword by accident.
  const usual = pot ? POTS[pot].category : null;
  if (usual && !(['high_school', 'college'].includes(usual) && /supplies|pocket money|accomm?odation|food|lodging/.test(words))) return usual;
  return KEYWORDS.find(([pattern]) => pattern.test(words))?.[1] ?? null;
}
