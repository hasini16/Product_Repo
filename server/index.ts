import { existsSync } from 'node:fs'
import path from 'node:path'
import { createApp } from './app.ts'
import { memoryDb, migrate, pgDb } from './db.ts'

const production = process.env.NODE_ENV === 'production'
const inMemory = process.env.MEMORY_DB === '1'
if (!production && !inMemory && existsSync('.env')) process.loadEnvFile('.env')

// DATABASE_URL on Render; supabase_url is the name used in the local .env.
const url = process.env.DATABASE_URL || process.env.supabase_url
if (!inMemory && !url) {
  console.error('DATABASE_URL is not set. Add it in Render → Environment, or run with MEMORY_DB=1 to try the app without a database.')
  process.exit(1)
}

const db = inMemory ? await memoryDb() : pgDb(url!)
await migrate(db)
await db.warm()

const app = createApp({
  db,
  // Secure cookies need HTTPS, which Render terminates. The end-to-end tests run over plain HTTP.
  production: production && !inMemory,
  staticDir: path.resolve(import.meta.dirname, '../dist'),
  limits: !inMemory,
})
const port = Number(process.env.PORT) || 3000
const server = app.listen(port, () => console.log(`Rebound is running on port ${port}${inMemory ? ' (in-memory database)' : ''}`))

const stop = () => server.close(() => { void db.close().finally(() => process.exit(0)) })
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
