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

/** 123456 -> "$1,234.56". Negative amounts read "-$5.00". */
export function formatUsd(value: Cents): string {
  const size = Math.abs(whole(value));
  const dollars = Math.trunc(size / 100).toLocaleString('en-US');
  const rest = String(size % 100).padStart(2, '0');
  return `${value < 0 ? '-' : ''}$${dollars}.${rest}`;
}

export const formatKes = (value: Kes): string => `KES ${whole(value).toLocaleString('en-US')}`;
