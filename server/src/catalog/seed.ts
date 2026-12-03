import { readFile } from 'node:fs/promises';
import type { Connection } from 'mongoose';
import { z } from 'zod';
import { createCategory, slug } from './validation.js';
import { prepareCatalog, type CategoryRow } from './models.js';

const sourceRow = createCategory.omit({ parentId: true, order: true }).extend({ id: slug });
const source = z.array(sourceRow.extend({ subcategories: z.array(sourceRow) }));

export async function importStorefrontCategories(connection: Connection) {
  const url = new URL('../../../src/data/catalogCategories.json', import.meta.url);
  const roots = source.parse(JSON.parse(await readFile(url, 'utf8')));
  const rows: CategoryRow[] = [];
  for (const [order, { subcategories, ...parent }] of roots.entries()) {
    for (const [item, parentId, position] of [
      [parent, null, order] as const,
      ...subcategories.map((child, i) => [child, parent.id, i] as const),
    ]) {
      const { id, slug: key, ...fields } = item;
      if (id !== key || rows.some(row => row._id === id)) throw new Error('Invalid storefront category identity');
      rows.push({ _id: id, parentId, order: position, revision: 0, ...fields });
    }
  }
  const db = connection.db!;
  await prepareCatalog(db);
  const categories = db.collection<CategoryRow>('categories');
  const migrations = db.collection<{ _id: string; at: Date }>('catalogMigrations');
  return connection.getClient().withSession(session => session.withTransaction(async () => {
    const migration = 'storefront-category-tree-v1';
    if (await migrations.findOne({ _id: migration }, { session })) return 0;
    for (const row of rows) {
      await categories.updateOne({ _id: row._id, parentId: row.parentId, name: row.name },
        { $setOnInsert: row }, { upsert: true, session });
    }
    await migrations.insertOne({ _id: migration, at: new Date() }, { session });
    return rows.length;
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority', journal: true } }));
}
