import type { TableName, Tables } from '../model/tables';
import type { Changes, Store } from './store';

export class MemoryStore implements Store {
  private readonly tables = new Map<string, Map<string, { id: string }>>();

  async refresh(): Promise<void> {}

  async list<T extends TableName>(table: T): Promise<Tables[T][]> {
    // Copies, so a screen can't change stored data by accident.
    return structuredClone([...(this.tables.get(table)?.values() ?? [])]) as Tables[T][];
  }

  async commit(changes: Changes): Promise<void> {
    const { save = {}, remove = {} } = structuredClone(changes);
    const rows = (table: string) => {
      let found = this.tables.get(table);
      if (!found) this.tables.set(table, (found = new Map()));
      return found;
    };
    for (const [table, ids] of Object.entries(remove)) for (const id of ids) rows(table).delete(id);
    for (const [table, list] of Object.entries(save)) for (const row of list) rows(table).set(row.id, row);
  }
}
