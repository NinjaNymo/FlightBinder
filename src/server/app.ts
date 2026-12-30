import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify'
import { createAircraftSchema, removeAircraftSchema, updateAircraftSchema } from '../shared/aircraft.ts'
import { categoriesSaveSchema, importFilesSchema, importRequestSchema, membershipSaveSchema, personalDetailsSchema } from '../shared/dcs.ts'
import { createHardwareSchema, removeHardwareSchema, saveHardwareSchema } from '../shared/hardware.ts'
import { removeSchema, saveActionImagesSchema, saveCockpitSchema, saveProcedureSchema, saveSourceSchema } from '../shared/procedures.ts'
import type { Status } from '../shared/status.ts'
import { z } from '../shared/zod.ts'
import { createAircraft, listAircraft, removeAircraft, renameAircraft } from './aircraft.ts'
import { getBindings, savePersonalDetails } from './bindings.ts'
import { saveCategories, saveMembership } from './categories.ts'
import { getContent, removeItem, removeSource, saveActionImages, saveCockpit, saveProcedure, saveSource } from './content.ts'
import { acceptImport, previewImport } from './dcs-import.ts'
import { createHardware, listHardware, removeHardware, saveHardware } from './hardware.ts'
import { readImage } from './images.ts'
import { RequestProblem } from './problem.ts'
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
    "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
}

export function createApp({ status, library, allowedHosts, webDir, logger = false }: AppOptions) {
  const app = Fastify({ logger })

  app.addHook('onSend', async (request, reply) => {
    reply.headers(securityHeaders)
    if (request.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store')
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
    if (error.statusCode === 413) {
      return reply.code(413).send({ error: { code: 'too-large', message: 'These files are too large. Use fewer or smaller files.' } })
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
    if (library.needsRestart) {
      throw new RequestProblem(503, 'storage', 'A change was interrupted. Check the container log and free disk space, then restart to finish it.')
    }
    return library
  }
  type AircraftParams = { Params: { id: string } }
  app.get('/api/aircraft', async () => listAircraft(requireLibrary()))
  app.post('/api/aircraft', async (request, reply) => {
    const { name } = createAircraftSchema.parse(request.body)
    return reply.code(201).send(await createAircraft(requireLibrary(), name))
  })
  app.put<AircraftParams>('/api/aircraft/:id', async (request) => {
    const { name, version } = updateAircraftSchema.parse(request.body)
    return renameAircraft(requireLibrary(), request.params.id, name, version)
  })

  app.delete<AircraftParams>('/api/aircraft/:id', async (request, reply) => {
    const { version } = removeAircraftSchema.parse(request.body)
    await removeAircraft(requireLibrary(), request.params.id, version)
    return reply.code(204).send()
  })

  app.get<AircraftParams>('/api/aircraft/:id/bindings', async (request) => getBindings(requireLibrary(), request.params.id))
  app.put<AircraftParams>('/api/aircraft/:id/action-details', async (request) =>
    savePersonalDetails(requireLibrary(), request.params.id, personalDetailsSchema.parse(request.body)),
  )
  app.put<AircraftParams>('/api/aircraft/:id/categories', async (request, reply) => {
    await saveCategories(requireLibrary(), request.params.id, categoriesSaveSchema.parse(request.body))
    return reply.code(204).send()
  })
  app.put<AircraftParams>('/api/aircraft/:id/memberships', async (request, reply) => {
    await saveMembership(requireLibrary(), request.params.id, membershipSaveSchema.parse(request.body))
    return reply.code(204).send()
  })
  const importOptions = { bodyLimit: 30 * 1024 * 1024 }
  // Only analyses the files. Nothing is stored until the pilot accepts the import.
  app.post<AircraftParams>('/api/aircraft/:id/import-preview', importOptions, async (request) => {
    const { files } = z.strictObject({ files: importFilesSchema }).parse(request.body)
    return previewImport(requireLibrary(), request.params.id, files)
  })
  app.post<AircraftParams>('/api/aircraft/:id/import', importOptions, async (request, reply) => {
    await acceptImport(requireLibrary(), request.params.id, importRequestSchema.parse(request.body))
    return reply.code(204).send()
  })

  app.get('/api/hardware', async () => listHardware(requireLibrary()))
  app.post('/api/hardware', async (request, reply) =>
    reply.code(201).send(await createHardware(requireLibrary(), createHardwareSchema.parse(request.body))),
  )
  app.put<{ Params: { id: string } }>('/api/hardware/:id', { bodyLimit: 60 * 1024 * 1024 }, async (request) =>
    saveHardware(requireLibrary(), request.params.id, saveHardwareSchema.parse(request.body)),
  )
  app.delete<{ Params: { id: string } }>('/api/hardware/:id', async (request, reply) => {
    await removeHardware(requireLibrary(), request.params.id, removeHardwareSchema.parse(request.body).version)
    return reply.code(204).send()
  })
  for (const kind of ['hardware', 'aircraft'] as const) {
    app.get<{ Params: { id: string; file: string } }>(`/api/${kind}/:id/images/:file`, async (request, reply) => {
      const { id, file } = request.params
      if (!z.uuid().safeParse(id).success) throw new RequestProblem(404, 'not-found', 'This picture does not exist.')
      const { type, bytes } = await readImage(requireLibrary(), [kind, id], file)
      // A replaced picture gets a new name, so this one can be kept by the browser.
      return reply.type(type).header('cache-control', 'private, max-age=31536000, immutable').send(bytes)
    })
  }

  const withPictures = { bodyLimit: 100 * 1024 * 1024 }
  type ItemParams = { Params: { id: string; item: string } }
  app.get<AircraftParams>('/api/aircraft/:id/content', async (request) => getContent(requireLibrary(), request.params.id))
  app.post<AircraftParams>('/api/aircraft/:id/procedures', withPictures, async (request, reply) =>
    reply.code(201).send(await saveProcedure(requireLibrary(), request.params.id, undefined, saveProcedureSchema.parse(request.body))),
  )
  app.put<ItemParams>('/api/aircraft/:id/procedures/:item', withPictures, async (request) =>
    saveProcedure(requireLibrary(), request.params.id, request.params.item, saveProcedureSchema.parse(request.body)),
  )
  app.post<AircraftParams>('/api/aircraft/:id/cockpit', withPictures, async (request, reply) =>
    reply.code(201).send(await saveCockpit(requireLibrary(), request.params.id, undefined, saveCockpitSchema.parse(request.body))),
  )
  app.put<ItemParams>('/api/aircraft/:id/cockpit/:item', withPictures, async (request) =>
    saveCockpit(requireLibrary(), request.params.id, request.params.item, saveCockpitSchema.parse(request.body)),
  )
  for (const collection of ['procedures', 'cockpit'] as const) {
    app.delete<ItemParams>(`/api/aircraft/:id/${collection}/:item`, async (request, reply) => {
      await removeItem(requireLibrary(), request.params.id, collection, request.params.item, removeSchema.parse(request.body).version)
      return reply.code(204).send()
    })
  }
  app.put<AircraftParams>('/api/aircraft/:id/action-images', withPictures, async (request, reply) => {
    await saveActionImages(requireLibrary(), request.params.id, saveActionImagesSchema.parse(request.body))
    return reply.code(204).send()
  })
  app.post('/api/sources', async (request, reply) => reply.code(201).send(await saveSource(requireLibrary(), undefined, saveSourceSchema.parse(request.body))))
  app.put<{ Params: { id: string } }>('/api/sources/:id', async (request) => saveSource(requireLibrary(), request.params.id, saveSourceSchema.parse(request.body)))
  app.delete<{ Params: { id: string } }>('/api/sources/:id', async (request, reply) => {
    await removeSource(requireLibrary(), request.params.id, removeSchema.parse(request.body).version)
    return reply.code(204).send()
  })

  app.register(fastifyStatic, { root: webDir })
  return app
}
