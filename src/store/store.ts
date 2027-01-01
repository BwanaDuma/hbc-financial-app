import type { TableName, Tables } from '../model/tables';

/** Rows to save and rows to delete, all in one go. Saving replaces any row with the same id. */
export interface Changes {
  save?: { [T in TableName]?: Tables[T][] };
  remove?: { [T in TableName]?: string[] };
}

/** Where the data lives. In memory for tests and the demo; a Google Sheet from milestone 4. */
export interface Store {
  /** Loads the latest, in case it was changed somewhere else. */
  refresh(): Promise<void>;
  list<T extends TableName>(table: T): Promise<Tables[T][]>;
  /** All or nothing. Saving the same rows twice changes nothing. */
  commit(changes: Changes): Promise<void>;
}
