import path from 'node:path'

export type Config = {
  port: number
  dataDir: string
  /** Normalized `host` or `host:port` values, as a browser sends them. */
  allowedHosts: Set<string>
}

/** Lower-cases a host and drops the default HTTP port. Returns undefined if invalid. */
export function normalizeHost(value: string): string | undefined {
  const text = value.trim()
  if (!text || /[\s/\\@?#]/.test(text)) return undefined
  try {
    return new URL(`http://${text}`).host || undefined
  } catch {
    return undefined
  }
}

export function readConfig(env: Record<string, string | undefined>): Config {
  const portText = env.FLIGHTBINDER_PORT?.trim() || '8765'
  const port = Number(portText)
  if (!/^\d+$/.test(portText) || port < 1 || port > 65535) {
    throw new Error(`FLIGHTBINDER_PORT must be a number from 1 to 65535. It is "${portText}".`)
  }

  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`].map((h) => normalizeHost(h)!))
  for (const entry of (env.FLIGHTBINDER_ALLOWED_HOSTS ?? '').split(',')) {
    if (!entry.trim()) continue
    const host = normalizeHost(entry)
    if (!host) {
      throw new Error(
        `FLIGHTBINDER_ALLOWED_HOSTS contains "${entry.trim()}". Use addresses such as 192.168.1.50:8765, ` +
          'separated by commas, without http:// or a path.',
      )
    }
    allowedHosts.add(host)
  }

  return { port, dataDir: path.resolve(env.FLIGHTBINDER_DATA_DIR?.trim() || 'data'), allowedHosts }
}
