// Keela's "Total Number of Campaigns" table, copied and pasted. No donors, only totals.
import { cents, type Cents } from '../model/money';

export interface CampaignTotal { campaign: string; amount: Cents; count: number }
export interface ReadKeela { campaigns: CampaignTotal[]; unread: string[]; rows: string[] }

export const isKeela = (text: string): boolean => /\bCampaign\b/i.test(text) && /Donation Transactions/i.test(text);

export function readKeela(text: string): ReadKeela | null {
  const headings = [...text.matchAll(/Total (?:Amount of all|Number of) Donation Transactions/gi)];
  const last = headings.at(-1);
  if (!last) return null;
  const body = text.slice(last.index + last[0].length);
  const campaigns: CampaignTotal[] = [];
  // Cells can arrive separated by tabs, spaces or line breaks, depending on where it is pasted from.
  const left = body.replace(/([^\n\t$]*[^\s$])\s+\$\s?([\d,]+)(?:\.(\d{1,2}))?\s+(\d[\d,]*)(?=\s|$)/g, (_, name: string, dollars: string, part: string | undefined, count: string) => {
    campaigns.push({
      campaign: name.trim(), count: Number(count.replaceAll(',', '')),
      amount: cents(Number(dollars.replaceAll(',', '')) * 100 + Number((part ?? '').padEnd(2, '0'))),
    });
    return '\n';
  });
  // A total row would count everything twice.
  return {
    campaigns: campaigns.filter((c) => !/^(grand )?totals?:?$/i.test(c.campaign)),
    unread: left.split('\n').map((l) => l.trim()).filter(Boolean), rows: text.split('\n'),
  };
}
