import { aircraftListSchema, aircraftSchema, apiErrorSchema, type Aircraft } from '../shared/aircraft.ts'
import { cockpitViewsSchema, type SaveCockpitViews } from '../shared/cockpit-views.ts'
import { bindingsSchema, importPreviewSchema, type ImportRequest } from '../shared/dcs.ts'
import { hardwareDeviceSchema, hardwareListSchema, type HardwareDevice, type SaveHardware } from '../shared/hardware.ts'
import {
  cockpitEntrySchema, contentSchema, procedureSchema,
  type CockpitEntry, type Procedure, type SaveAction, type Upload,
} from '../shared/procedures.ts'
import { statusSchema } from '../shared/status.ts'

export class ApiError extends Error {
  readonly code: string
  readonly current?: Aircraft

  constructor(code: string, message: string, current?: Aircraft) {
    super(message)
    this.code = code
    this.current = current
  }
}

/** Sent after every accepted write, so open views load the newest content. */
export const SAVED = 'flightbinder:saved'

async function request(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body?: unknown): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      headers: method === 'GET' ? {} : { 'content-type': 'application/json', 'x-flightbinder-request': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('offline', 'FlightBinder cannot be reached. Check that the container is running, then try again.')
  }
  const content: unknown = await response.json().catch(() => undefined)
  if (response.ok) {
    if (method !== 'GET') dispatchEvent(new Event(SAVED))
    return content
  }
  const problem = apiErrorSchema.safeParse(content)
  if (!problem.success) throw new ApiError('failed', `FlightBinder reported an unexpected problem (${response.status}).`)
  const { code, message, current } = problem.data.error
  throw new ApiError(code, message, current)
}

export const api = {
  status: async () => statusSchema.parse(await request('/api/status')),
  listAircraft: async () => aircraftListSchema.parse(await request('/api/aircraft')),
  createAircraft: async (name: string) => aircraftSchema.parse(await request('/api/aircraft', 'POST', { name })),
  renameAircraft: async ({ id, version }: Aircraft, name: string) =>
    aircraftSchema.parse(await request(`/api/aircraft/${id}`, 'PUT', { name, version })),
  removeAircraft: ({ id, version }: Aircraft) => request(`/api/aircraft/${id}`, 'DELETE', { version }),
  bindings: async (aircraft: string) => bindingsSchema.parse(await request(`/api/aircraft/${aircraft}/bindings`)),
  saveCategories: (aircraft: string, version: string, categories: { id?: string; name: string; color: string }[]) =>
    request(`/api/aircraft/${aircraft}/categories`, 'PUT', { version, categories }),
  hardware: async () => hardwareListSchema.parse(await request('/api/hardware')),
  createHardware: async (name: string, dcsDevice?: string) => hardwareDeviceSchema.parse(await request('/api/hardware', 'POST', { name, dcsDevice })),
  saveHardware: (id: string, content: SaveHardware) => request(`/api/hardware/${id}`, 'PUT', content),
  removeHardware: ({ id, version }: HardwareDevice) => request(`/api/hardware/${id}`, 'DELETE', { version }),
  content: async (aircraft: string) => contentSchema.parse(await request(`/api/aircraft/${aircraft}/content`)),
  saveProcedure: async (aircraft: string, id: string | undefined, body: { version?: string; procedure: Procedure; uploads: Upload[] }) =>
    procedureSchema.parse(await request(`/api/aircraft/${aircraft}/procedures${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', body)),
  saveCockpit: async (aircraft: string, id: string | undefined, body: { version?: string; entry: CockpitEntry; uploads: Upload[] }) =>
    cockpitEntrySchema.parse(await request(`/api/aircraft/${aircraft}/cockpit${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', body)),
  saveCockpitViews: async (aircraft: string, body: SaveCockpitViews) =>
    cockpitViewsSchema.parse(await request(`/api/aircraft/${aircraft}/cockpit-views`, 'PUT', body)),
  removeItem: (aircraft: string, collection: 'procedures' | 'cockpit', { id, version }: { id: string; version: string }) =>
    request(`/api/aircraft/${aircraft}/${collection}/${id}`, 'DELETE', { version }),
  saveAction: (aircraft: string, body: SaveAction) => request(`/api/aircraft/${aircraft}/actions`, 'PUT', body),
  previewImport: async (aircraft: string, files: ImportRequest['files']) =>
    importPreviewSchema.parse(await request(`/api/aircraft/${aircraft}/import-preview`, 'POST', { files })),
  acceptImport: (aircraft: string, content: ImportRequest) => request(`/api/aircraft/${aircraft}/import`, 'POST', content),
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.')
