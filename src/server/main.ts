import path from 'node:path'
import packageJson from '../../package.json' with { type: 'json' }
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { checkStorage } from './storage-check.ts'

try {
  const config = readConfig(process.env)
  const storage = await checkStorage(config.dataDir)

  console.log(`FlightBinder ${packageJson.version}`)
  if (storage.ok) {
    console.log(`Storage ready: ${storage.path}`)
  } else {
    console.error(`STORAGE PROBLEM at ${storage.path}\n${storage.problem}\nNothing can be saved. Fix this and restart.`)
  }

  const app = createApp({
    status: { version: packageJson.version, storage },
    allowedHosts: config.allowedHosts,
    webDir: path.resolve(import.meta.dirname, '../../dist/web'),
    logger: { level: 'warn' },
  })
  await app.listen({ port: config.port, host: '0.0.0.0' })
  console.log(`Listening on port ${config.port}. Accepted addresses: ${[...config.allowedHosts].join(', ')}`)

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => void app.close().then(() => process.exit(0)))
  }
} catch (error) {
  console.error(`FlightBinder could not start. ${error instanceof Error ? error.message : error}`)
  process.exit(1)
}
