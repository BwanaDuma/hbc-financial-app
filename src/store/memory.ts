import type { TableName, Tables } from '../model/tables';
import type { Store } from './store';

export class MemoryStore implements Store {
  private readonly tables = new Map<TableName, Map<string, unknown>>();

  async list<T extends TableName>(table: T): Promise<Tables[T][]> {
    // Copies, so a screen can't change stored data by accident.
    return structuredClone([...(this.tables.get(table)?.values() ?? [])]) as Tables[T][];
  }

  async upsert<T extends TableName>(table: T, rows: Tables[T][]): Promise<void> {
    const stored = this.tables.get(table) ?? new Map<string, unknown>();
    for (const row of rows) stored.set(row.id, structuredClone(row));
    this.tables.set(table, stored);
  }
}
