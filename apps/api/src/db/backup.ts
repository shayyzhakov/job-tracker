// Whole-table backup and restore, used to hibernate the app between job searches (see "Hibernate and restore" in
// infra/README.md). Items are kept in DynamoDB's own JSON format (AttributeValue maps), so a round trip is lossless
// for every type (numbers, sets, nulls) without depending on the app's mappers.
import { type AttributeValue, BatchWriteItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import type { Db } from './dynamo.js';

export type RawItem = Record<string, AttributeValue>;

export interface Backup {
  format: 'job-tracker-dynamodb-backup';
  version: 1;
  table: string;
  exportedAt: string;
  count: number;
  items: RawItem[];
}

/** Reads every item of the table (base table only; the GSIs are rebuilt from the item attributes on restore). */
export async function exportTable(db: Db, now = new Date()): Promise<Backup> {
  const items: RawItem[] = [];
  let ExclusiveStartKey: RawItem | undefined;
  do {
    const res = await db.client.send(
      new ScanCommand({ TableName: db.table, ExclusiveStartKey, ConsistentRead: true }),
    );
    items.push(...(res.Items ?? []));
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  items.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  return {
    format: 'job-tracker-dynamodb-backup',
    version: 1,
    table: db.table,
    exportedAt: now.toISOString(),
    count: items.length,
    items,
  };
}

const keyOf = (item: RawItem) => `${item.PK?.S ?? ''}\u0000${item.SK?.S ?? ''}`;

/** Checks the shape of a parsed backup file and returns it typed. */
export function parseBackup(json: unknown): Backup {
  const b = json as Partial<Backup> | null;
  if (b?.format !== 'job-tracker-dynamodb-backup' || b.version !== 1 || !Array.isArray(b.items)) {
    throw new Error('Not a job-tracker backup file (format/version mismatch)');
  }
  for (const item of b.items) {
    if (!item?.PK?.S || !item?.SK?.S) throw new Error('Backup contains an item without PK/SK');
  }
  return b as Backup;
}

/** Counts the items currently in the table (stops early once `atLeast` is reached). */
export async function countItems(db: Db, atLeast = Number.POSITIVE_INFINITY): Promise<number> {
  let count = 0;
  let ExclusiveStartKey: RawItem | undefined;
  do {
    const res = await db.client.send(
      new ScanCommand({ TableName: db.table, ExclusiveStartKey, Select: 'COUNT' }),
    );
    count += res.Count ?? 0;
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey && count < atLeast);
  return count;
}

/** Writes every item (PutItem semantics: an item with the same key is overwritten). Returns the number written. */
export async function importItems(db: Db, items: RawItem[]): Promise<number> {
  for (let i = 0; i < items.length; i += 25) {
    let pending: { PutRequest: { Item: RawItem } }[] | undefined = items
      .slice(i, i + 25)
      .map((Item) => ({ PutRequest: { Item } }));
    let attempt = 0;
    while (pending && pending.length > 0) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, Math.min(2000, 50 * 2 ** attempt)));
      const res = await db.client.send(
        new BatchWriteItemCommand({ RequestItems: { [db.table]: pending } }),
      );
      pending = res.UnprocessedItems?.[db.table] as typeof pending;
      attempt++;
    }
  }
  return items.length;
}
