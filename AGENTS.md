# gols Agent Guide

One million checkboxes shared live between everyone connected, forming a
1000×1000 Game of Life board that anyone can advance with Tick. Vite + Nitro v3 + Vue +
tRPC on Cloudflare Workers with D1 (SQLite) and a Durable Object.

## Stack

- **Frontend**: Vue 3, VueUse, Tailwind CSS (Vite SPA)
- **Backend**: Nitro v3 (Vite plugin), tRPC, Drizzle ORM
- **DB**: Cloudflare D1 (SQLite)
- **Realtime**: Durable Object (`$DurableObject`, exported by Nitro's `cloudflare_module` preset)
- **Package Manager**: pnpm

## Structure

```
├── index.html                # SPA entry
├── src/
│   ├── App.vue               # the whole UI
│   ├── main.ts
│   └── trpc.ts               # tRPC client
├── server/
│   ├── api/trpc/[trpc].ts    # tRPC over HTTP
│   ├── api/ws/trpc.ts        # tRPC over WebSocket
│   ├── db/                   # schema.ts, migrations/
│   ├── lib/                  # boxes.ts, drizzle.ts, env.ts, trpc.ts
│   └── trpc/index.ts         # appRouter
├── shared/utils/             # code shared by client and server
├── vite.config.ts
├── nitro.config.ts
├── drizzle.config.ts
└── wrangler.jsonc            # D1 + Durable Object bindings
```

## tRPC procedures

```text
all               query         public  state of every checkbox
set               mutation      public  input [n, state]
tick              mutation      public  advance Game of Life one generation
changes           subscription  public  batches of [n, state]
```

## Commands

```bash
pnpm install
pnpm db:migrate -- --local       # apply migrations to local D1
pnpm dev                         # localhost:3000
pnpm build
pnpm preview
pnpm typecheck
pnpm lint
pnpm lint:fix
pnpm db:generate                 # drizzle migration
pnpm cf:deploy                   # build first
```

## Database (Drizzle)

Access the DB via `ctx.db` in tRPC procedures. Tables live in `server/db/schema.ts`.

## tRPC (Backend)

Procedures live in `server/trpc/index.ts`. Context is built in `server/lib/trpc.ts`
(`ctx.event`, `ctx.db`). Cloudflare bindings come from `useEnv(event)` in
`server/lib/env.ts`; keep its `Env` type in sync with `wrangler.jsonc`.

- Always validate input with Zod
- Skip try/catch — keep routes simple
- Throw `TRPCError` for not-found / auth / internal errors

## tRPC (Frontend)

```typescript
import { trpc } from './trpc'
```

The app is a client-only SPA; there is no SSR. The client sends every call
over one WebSocket (`wsLink` → `/api/ws/trpc`).

## WebSockets

`features.websocket` is on, so Nitro routes every upgrade to the single
`$DurableObject` instance (crossws, hibernation API). `server/api/ws/trpc.ts`
adapts crossws peers to tRPC's `getWSConnectionHandler` inside
`defineWebSocketHandler`. All sockets share that isolate, so the in-memory
emitter in the router reaches every subscriber; mutations sent over HTTP do
not. tRPC's keepAlive ping keeps the object from hibernating; a peer lost to
hibernation gets a 1012 close so the client reconnects.

## Durable Object

Nitro's `cloudflare_module` preset exports a `$DurableObject` class from the
worker entry. It is bound in `wrangler.jsonc` as `$DurableObject` and declared
under `exports` (SQLite-backed; Nitro v3 style, not `migrations`). Runtime hooks: `cloudflare:durable:init`,
`cloudflare:durable:alarm`.
