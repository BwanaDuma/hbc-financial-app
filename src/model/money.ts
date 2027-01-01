/** US cents, always a whole number. */
export type Cents = number & { readonly __unit: 'cents' };
/** Kenya shillings, always a whole number. */
export type Kes = number & { readonly __unit: 'kes' };

function whole(value: number): number {
  if (!Number.isSafeInteger(value)) throw new Error(`Money must be a whole number, got ${value}`);
  return value;
}

export const cents = (value: number): Cents => whole(value) as Cents;
export const kes = (value: number): Kes => whole(value) as Kes;

export const sumCents = (values: Iterable<Cents>): Cents => {
  let total = 0;
  for (const value of values) total += value;
  return cents(total);
};

export const sumKes = (values: Iterable<Kes>): Kes => {
  let total = 0;
  for (const value of values) total += value;
  return kes(total);
};

/** 123456 -> "$1,234.56". Negative amounts read "-$5.00". */
export function formatUsd(value: Cents): string {
  const size = Math.abs(whole(value));
  const dollars = Math.trunc(size / 100).toLocaleString('en-US');
  const rest = String(size % 100).padStart(2, '0');
  return `${value < 0 ? '-' : ''}$${dollars}.${rest}`;
}

export const formatKes = (value: Kes): string => `KES ${whole(value).toLocaleString('en-US')}`;

/** value × by ÷ of, in exact whole-number arithmetic, rounded half away from zero. */
export function mulDiv(value: number, by: number, of: number): number {
  if (of === 0) throw new Error('Cannot divide by zero');
  const top = BigInt(whole(value)) * BigInt(whole(by));
  const bottom = BigInt(whole(of));
  const negative = top < 0n !== bottom < 0n;
  const size = (top < 0n ? -top : top) * 2n;
  const divisor = bottom < 0n ? -bottom : bottom;
  const rounded = Number((size + divisor) / (divisor * 2n));
  return whole(negative && rounded !== 0 ? -rounded : rounded);
}
