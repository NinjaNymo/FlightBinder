import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'

/** Picks a free port below the range that systems use for outgoing connections, so parallel tests do not collide. */
export async function freePort(): Promise<number> {
  for (;;) {
    const port = 15_000 + Math.floor(Math.random() * 15_000)
    const server = createServer().listen(port, '0.0.0.0')
    const free = await once(server, 'listening').then(() => true, () => false)
    if (!free) continue
    server.close()
    await once(server, 'close')
    return port
  }
}

/** Starts the real server process and resolves when it listens. */
export async function startServer({ port, dataDir, hosts = '' }: { port: number; dataDir: string; hosts?: string }) {
  const server = spawn(process.execPath, ['src/server/main.ts'], {
    env: { ...process.env, FLIGHTBINDER_PORT: String(port), FLIGHTBINDER_DATA_DIR: dataDir, FLIGHTBINDER_ALLOWED_HOSTS: hosts },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let errors = ''
  server.stderr.on('data', (text) => (errors += text))
  const exited = once(server, 'exit')
  await new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (text) => String(text).includes('Listening') && resolve())
    server.once('exit', () => reject(new Error(`The server stopped during startup.\n${errors}`)))
  })
  return {
    async stop() {
      server.kill()
      await exited
    },
  }
}
