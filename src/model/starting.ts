// What a brand-new data file starts with. All of it can be changed later.
import type { Changes } from '../store/store';
import { KENYA_CATEGORIES, US_CATEGORIES } from './categories';
import type { Fund } from './tables';

const fund = (id: string, name: string, purpose: string): Fund => ({ id, name, purpose, restricted: id !== 'general', target: null, active: true });

export const STARTING_FUNDS: Fund[] = [
  fund('general', 'General Operating', 'Regular monthly costs'),
  fund('student', 'Student Fund', 'High school and college fees, lodging and supplies'),
  fund('extra', 'Extra Support', 'Covers months when regular giving falls short'),
  fund('capital', 'Capital Projects', 'Construction'),
  fund('benevolence', 'Benevolence', 'Help for families outside the program'),
  fund('travel', 'Group Travel', 'Trip costs, paid by travelers'),
  fund('prepaid', 'Prepaid Pledges', 'Gifts paid early for later months'),
  fund('savings', 'General Savings', 'Interest and money the board has set aside'),
];

// Accounts are added by their first bank statement.
export const STARTING: Changes = { save: { funds: STARTING_FUNDS, categories: [...KENYA_CATEGORIES, ...US_CATEGORIES] } };
