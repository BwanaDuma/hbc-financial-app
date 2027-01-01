import type { TableName, Tables } from '../model/tables';

/** Where the data lives. In memory for tests and the demo; a Google Sheet from milestone 4. */
export interface Store {
  list<T extends TableName>(table: T): Promise<Tables[T][]>;
  /** Adds rows, or replaces those with the same id, so saving twice changes nothing. */
  upsert<T extends TableName>(table: T, rows: Tables[T][]): Promise<void>;
}
