import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, resetDb, type TestApp } from '../../test/helpers.js';
import { countItems, exportTable, importItems, parseBackup } from './backup.js';
import { key } from './dynamo.js';

describe('table backup', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());
  beforeEach(() => resetDb(t.db));

  const put = (Item: Record<string, unknown>) =>
    t.db.doc.send(new PutCommand({ TableName: t.db.table, Item }));

  it('round-trips every item through a JSON file unchanged', async () => {
    const company = {
      ...key.company('c1'),
      id: 'c1',
      name: 'Wix',
      size: 'scale_up',
      isPublic: true,
    };
    const app = { ...key.app('a1'), id: 'a1', salary: 42000, link: null, tags: ['x', 'y'] };
    const history = { ...key.history('a1', '2026-01-01T00:00:00.000Z', 'h1'), toStatus: 'applied' };
    for (const item of [company, app, history]) await put(item);

    const backup = parseBackup(JSON.parse(JSON.stringify(await exportTable(t.db))));
    expect(backup.count).toBe(3);

    await resetDb(t.db);
    expect(await countItems(t.db)).toBe(0);
    expect(await importItems(t.db, backup.items)).toBe(3);

    for (const item of [company, app, history]) {
      const got = await t.db.doc.send(
        new GetCommand({ TableName: t.db.table, Key: { PK: item.PK, SK: item.SK } }),
      );
      expect(got.Item).toEqual(item);
    }
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup({ items: [] })).toThrow(/Not a job-tracker backup/);
    expect(() =>
      parseBackup({
        format: 'job-tracker-dynamodb-backup',
        version: 1,
        items: [{ PK: { S: 'x' } }],
      }),
    ).toThrow(/PK\/SK/);
  });
});
