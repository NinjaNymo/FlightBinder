import { aircraftListSchema, aircraftSchema, apiErrorSchema, type Aircraft } from '../shared/aircraft.ts'
import { bindingsSchema, importPreviewSchema, type Action, type ImportRequest } from '../shared/dcs.ts'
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
  if (response.ok) return content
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
  saveActionDetails: (aircraft: string, action: Pick<Action, 'id' | 'version'>, alias: string, description: string) =>
    request(`/api/aircraft/${aircraft}/action-details`, 'PUT', { action: action.id, version: action.version, alias, description }),
  previewImport: async (aircraft: string, files: ImportRequest['files']) =>
    importPreviewSchema.parse(await request(`/api/aircraft/${aircraft}/import-preview`, 'POST', { files })),
  acceptImport: (aircraft: string, content: ImportRequest) => request(`/api/aircraft/${aircraft}/import`, 'POST', content),
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.')
