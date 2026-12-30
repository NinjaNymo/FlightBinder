import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyServerOptions } from 'fastify'
import type { Status } from '../shared/status.ts'
import { addRequestGuard } from './request-guard.ts'

export type AppOptions = {
  status: Status
  allowedHosts: Set<string>
  webDir: string
  logger?: FastifyServerOptions['logger']
}

export function createApp({ status, allowedHosts, webDir, logger = false }: AppOptions) {
  const app = Fastify({ logger })

  app.addHook('onSend', async (_request, reply) => {
    reply.headers({
      // The browser itself then blocks any external font, script, image or request.
      'content-security-policy': "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    })
  })
  addRequestGuard(app, allowedHosts)

  app.get('/api/status', async (_request, reply) => {
    reply.header('cache-control', 'no-store')
    return status
  })

  // Reports the startup result. It never repeats the check, because reads must not write.
  app.get('/api/health', async (_request, reply) =>
    reply.code(status.storage.ok ? 200 : 503).send({ ok: status.storage.ok }),
  )

  app.register(fastifyStatic, { root: webDir })
  return app
}
