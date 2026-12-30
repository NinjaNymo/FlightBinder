import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify'
import { createAircraftSchema, removeAircraftSchema, updateAircraftSchema } from '../shared/aircraft.ts'
import type { Status } from '../shared/status.ts'
import { z } from '../shared/zod.ts'
import { createAircraft, listAircraft, removeAircraft, renameAircraft, RequestProblem } from './aircraft.ts'
import { addRequestGuard } from './request-guard.ts'
import type { Library } from './storage/library.ts'

export type AppOptions = {
  status: Status
  /** Absent when the startup check found a problem. Content is then unavailable. */
  library?: Library
  allowedHosts: Set<string>
  webDir: string
  logger?: FastifyServerOptions['logger']
}

const securityHeaders = {
  // The browser itself then blocks external scripts, fonts, images and requests.
  // Inline styles are allowed because the dialog and menu components need them.
  'content-security-policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
}

export function createApp({ status, library, allowedHosts, webDir, logger = false }: AppOptions) {
  const app = Fastify({ logger })

  app.addHook('onSend', async (request, reply) => {
    reply.headers(securityHeaders)
    if (request.url.startsWith('/api/')) reply.header('cache-control', 'no-store')
  })
  addRequestGuard(app, allowedHosts)

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof RequestProblem) {
      const { code, message, current } = error
      return reply.code(error.status).send({ error: { code, message, current } })
    }
    if (error instanceof z.ZodError) {
      return reply.code(400).send({ error: { code: 'invalid', message: error.issues[0]?.message ?? 'The request is not valid.' } })
    }
    if (error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: { code: 'invalid', message: 'The request is not valid.' } })
    }
    request.log.error(error)
    const saving = request.method !== 'GET'
    return reply.code(500).send({
      error: {
        code: 'failed',
        message: `${saving ? 'The change could not be saved' : 'The content could not be read'}: ${error.message}. ` +
          'Check the content folder and the container log.',
      },
    })
  })

  app.get('/api/status', async () => status)
  // Reports the startup result. It never repeats the check, because reads must not write.
  app.get('/api/health', async (_request, reply) =>
    reply.code(status.storage.ok ? 200 : 503).send({ ok: status.storage.ok }),
  )

  const requireLibrary = () => {
    if (!library) throw new RequestProblem(503, 'storage', 'Content is unavailable because of a storage problem.')
    return library
  }
  app.get('/api/aircraft', async () => listAircraft(requireLibrary()))
  app.post('/api/aircraft', async (request, reply) => {
    const { name } = createAircraftSchema.parse(request.body)
    return reply.code(201).send(await createAircraft(requireLibrary(), name))
  })
  app.put<{ Params: { id: string } }>('/api/aircraft/:id', async (request) => {
    const { name, version } = updateAircraftSchema.parse(request.body)
    return renameAircraft(requireLibrary(), request.params.id, name, version)
  })

  app.delete<{ Params: { id: string } }>('/api/aircraft/:id', async (request, reply) => {
    const { version } = removeAircraftSchema.parse(request.body)
    await removeAircraft(requireLibrary(), request.params.id, version)
    return reply.code(204).send()
  })

  app.register(fastifyStatic, { root: webDir })
  return app
}
