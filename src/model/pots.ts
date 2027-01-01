import { kes, type Kes } from './money';
import type { FieldLine, FieldPot, FieldReport, Pot } from './tables';

export interface SavedReports { reports: FieldReport[]; pots: FieldPot[]; lines: FieldLine[] }

/**
 * What the app says is left in each pot before `month`, from every saved report before it.
 * Only the earliest report's printed opening is used; printed balances after that are never trusted.
 * Null when there is no earlier report.
 */
export function carriedForward({ reports, pots, lines }: SavedReports, month: string): { from: string; pots: Map<Pot, Kes> } | null {
  const earlier = reports.filter((r) => r.month < month).sort((a, b) => a.month.localeCompare(b.month));
  const first = earlier[0];
  if (!first) return null;
  const ids = new Set(earlier.map((r) => r.id));
  const left = new Map<Pot, number>();
  const add = (pot: Pot, amount: number) => left.set(pot, (left.get(pot) ?? 0) + amount);
  for (const p of pots) {
    if (!ids.has(p.report_id)) continue;
    add(p.pot, p.received + p.correction + (p.report_id === first.id ? p.opening : 0));
  }
  for (const line of lines) if (ids.has(line.report_id)) add(line.pot, -line.kes);
  return { from: earlier.at(-1)!.month, pots: new Map([...left].map(([pot, amount]) => [pot, kes(amount)])) };
}
