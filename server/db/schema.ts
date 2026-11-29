import { sql } from 'drizzle-orm'
import { index, integer, sqliteTable } from 'drizzle-orm/sqlite-core'

// One row per checkbox that has ever been set. Missing rows are unchecked.
// id and n hold the same value: the checkbox index.
export const TChecks = sqliteTable('checks', {
  id: integer('id')
    .primaryKey(),
  n: integer('n')
    .notNull()
    .unique(),
  value: integer('value')
    .notNull()
    .default(0),
}, t => [
  // partial index of live cells: tick scans only these, not every row ever set
  index('checks_live_idx')
    .on(t.n)
    .where(sql`${t.value} = 1`),
])
