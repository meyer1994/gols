import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server'
import { asc, sql } from 'drizzle-orm'
import { EventEmitter, on } from 'node:events'
import z from 'zod'
import { BOX_COUNT, GRID_SIZE } from '../../shared/utils/boxes'
import { TChecks } from '../db/schema'
import { baseProcedure, createTRPCRouter } from '../lib/trpc'

export type BoxChange = [n: number, state: number]

const emitter = new EventEmitter()

export const appRouter = createTRPCRouter({
  // [n, state] for every checkbox that has a row; missing ones are unchecked
  all: baseProcedure
    .query(async ({ ctx }) => {
      const rows = await ctx.db
        .select({ n: TChecks.n, value: TChecks.value })
        .from(TChecks)
        .orderBy(asc(TChecks.n))
      return rows.map(({ n, value }): BoxChange => [n, value])
    }),

  // [n, state]
  set: baseProcedure
    .input(z.tuple([
      z.number().int().min(0).max(BOX_COUNT - 1),
      z.union([z.literal(0), z.literal(1)]),
    ]))
    .mutation(async ({ ctx, input }) => {
      const [n, value] = input
      // upsert: id and n are both the checkbox index
      await ctx.db
        .insert(TChecks)
        .values({ id: n, n, value })
        .onConflictDoUpdate({ target: TChecks.id, set: { value } })
      emitter.emit('change', [input])
    }),

  // advance the Game of Life by one generation; cells past the edges are dead
  tick: baseProcedure
    .mutation(async ({ ctx }) => {
      // inlined, not bound: D1 binds JS numbers as REAL, which breaks integer division
      const W = sql.raw(String(GRID_SIZE))
      const MAX = sql.raw(String(GRID_SIZE - 1))
      // One statement: compute the cells that flip, upsert them, return them.
      // SQLite materializes a SELECT that reads the table it inserts into,
      // so every cell is computed from the current generation.
      const changes = await ctx.db.all<{ n: number, value: number }>(sql`
        WITH live AS (SELECT n FROM checks WHERE value = 1),
        d(dx, dy) AS (VALUES (-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)),
        cnt AS (
          SELECT (l.n % ${W} + d.dx) + (l.n / ${W} + d.dy) * ${W} AS n, COUNT(*) AS c
          FROM live l, d
          WHERE l.n % ${W} + d.dx BETWEEN 0 AND ${MAX}
            AND l.n / ${W} + d.dy BETWEEN 0 AND ${MAX}
          GROUP BY 1
        ),
        flips AS MATERIALIZED (
          SELECT cnt.n, 1 AS value FROM cnt LEFT JOIN live ON live.n = cnt.n
          WHERE cnt.c = 3 AND live.n IS NULL
          UNION ALL
          SELECT live.n, 0 AS value FROM live LEFT JOIN cnt ON cnt.n = live.n
          WHERE cnt.c IS NULL OR cnt.c NOT IN (2, 3)
        )
        INSERT INTO checks (id, n, value)
        SELECT n, n, value FROM flips WHERE true
        ON CONFLICT (id) DO UPDATE SET value = excluded.value
        RETURNING n, value
      `)
      const events = changes.map(({ n, value }): BoxChange => [n, value])
      if (events.length) emitter.emit('change', events)
      return events.length
    }),

  // every event is a batch of [n, state]
  changes: baseProcedure
    .subscription(async function* ({ signal }) {
      const events = on(emitter, 'change', { signal })
      for await (const [batch] of events) yield batch as BoxChange[]
    }),
})

export type AppRouter = typeof appRouter
export type AppRouterInputs = inferRouterInputs<AppRouter>
export type AppRouterOutputs = inferRouterOutputs<AppRouter>
