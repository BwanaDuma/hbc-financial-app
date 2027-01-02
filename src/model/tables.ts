// One interface per tab of the Google Sheet. Dates are 'YYYY-MM-DD', months 'YYYY-MM'.
import type { Cents, Kes } from './money';

// opening_balance is only checked against the opening fund entries. It is never added to them.
export interface Account { id: string; name: string; last4: string; opening_date: string; opening_balance: Cents }
export interface Fund { id: string; name: string; purpose: string; restricted: boolean; target: Cents | null; active: boolean }
export interface Category { id: string; name: string; group: string; active: boolean }

export type DocumentType = 'field_report' | 'xe' | 'checking_statement' | 'cia_statement' | 'keela';
export type DocumentStatus = 'needs_review' | 'confirmed';
/** Money in Kenya is counted in separate pots. */
export type Pot = 'monthly' | 'high_school' | 'college' | 'benevolence' | 'building' | 'audit';

export interface SourceDocument {
  id: string; type: DocumentType; period: string; drive_file_id: string | null; sha256: string; status: DocumentStatus;
}

export interface BankTxn {
  id: string; account: string; date: string; description: string;
  /** Signed: money in is positive, money out is negative. */
  amount: Cents;
  type: 'deposit' | 'interest' | 'wire' | 'check' | 'payment';
  document_id: string;
  /** The wire this payment belongs to. Worked out by the app. */
  matched_to: string | null;
  category_id: string | null;
  /** Null while it isn't known, as for gifts until they are matched with Keela. */
  fund_id: string | null;
  note: string;
}
export interface Statement { id: string; account: string; from: string; to: string; opening: Cents; ending: Cents; document_id: string }
export interface Donation {
  id: string; external_key: string; date: string; contact_id: string; gross_amount: Cents; campaign: string;
  method: string; fund_id: string; batch_id: string | null;
}
/** What one campaign brought in over a stretch of months. Totals only: who gave stays in Keela. */
export interface Gift { id: string; period_id: string; from: string; to: string; campaign: string; fund_id: string; gross_amount: Cents; count: number; document_id: string }
/**
 * A bank deposit, or part of one, as sorted while reviewing one period's gifts. One deposit can hold checks from
 * two periods, and money that isn't in Keela at all. That last kind has a fund; gifts get theirs from Keela.
 */
export interface GiftDeposit { id: string; txn_id: string; period_id: string; fund_id: string | null; amount: Cents }
export interface Wire {
  id: string; method: 'xe' | 'hand_carried'; date: string; account: string; usd_paid: Cents;
  kes_sent: Kes | null; kes_bank_fee: Kes | null; kes_received: Kes | null;
  /** KES per USD, for display. Always recalculated from kes_sent and usd_paid. */
  effective_rate: number | null;
  for_month: string; xe_reference: string | null;
}
export interface WireSplit { id: string; wire_id: string; fund_id: string; kes: Kes }
export interface FieldReport { id: string; month: string; document_id: string; status: DocumentStatus }
export interface FieldLine {
  id: string; report_id: string; date: string | null; description: string; kes: Kes; category_id: string;
  /** Which pot of money in Kenya paid for it. Each pot belongs to a fund. */
  pot: Pot; fund_id: string;
  /** not_itemized: money the treasurer knows was spent, though no report lists it. */
  source: 'report' | 'added' | 'not_itemized';
  usd: Cents | null; rate_used: number | null;
}
/** One pot in one report. What is left is always calculated, never stored. */
export interface FieldPot {
  id: string; report_id: string; pot: Pot;
  /** As printed. Used only for the earliest report; after that the app carries its own balance. */
  opening: Kes;
  received: Kes;
  /** Fixes a mistake in an earlier report. */
  correction: Kes; note: string;
}
/** Why something that didn't tie out was accepted. Shown in the board report's notes. */
export interface CheckNote { id: string; report_id: string; check: string; message: string; explanation: string; date: string }
export interface FundEntry {
  id: string; date: string; fund_id: string; account_id: string;
  /** Signed: money in is positive, money out is negative. */
  amount: Cents;
  kind: 'in' | 'out' | 'transfer'; source_type: string; source_id: string; note: string;
}
/** contact_id is whatever name or initials he uses for the donor. */
export interface Pledge { id: string; contact_id: string; amount_paid: Cents; date_paid: string; covers_from: string; months: number }
export interface Rule { id: string; pattern: string; category_id: string | null; fund_id: string | null; source: string }
export interface Period { id: string; quarter: string; status: 'open' | 'closed'; closed_at: string | null; snapshot: string | null }
export interface AuditEntry {
  id: string; timestamp: string; user: string; action: string; record: string; before: string | null; after: string | null;
}

export interface Tables {
  accounts: Account; funds: Fund; categories: Category; documents: SourceDocument; bank_txns: BankTxn; statements: Statement;
  donations: Donation; gifts: Gift; gift_deposits: GiftDeposit; wires: Wire; wire_splits: WireSplit; field_reports: FieldReport; field_lines: FieldLine;
  field_pots: FieldPot; check_notes: CheckNote;
  fund_entries: FundEntry; pledges: Pledge; rules: Rule; periods: Period; audit: AuditEntry;
}
export type TableName = keyof Tables;
