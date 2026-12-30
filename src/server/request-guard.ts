import type { FastifyInstance } from 'fastify'
import { normalizeHost } from './config.ts'

const READ_METHODS = new Set(['GET', 'HEAD'])

/** Every write from the FlightBinder interface sends this header. */
export const WRITE_HEADER = 'x-flightbinder-request'

/**
 * There is no login, so an unrelated website open in the pilot's browser must
 * not be able to use the app. Works over plain HTTP without fetch metadata.
 */
export function addRequestGuard(app: FastifyInstance, allowedHosts: Set<string>) {
  app.addHook('onRequest', async (request, reply) => {
    const host = normalizeHost(request.headers.host ?? '')
    if (!host || !allowedHosts.has(host)) {
      return reply
        .code(403)
        .type('text/plain; charset=utf-8')
        .send(
          'FlightBinder does not recognise this address.\n\n' +
            (host
              ? `If you trust it, add ${host} to FLIGHTBINDER_ALLOWED_HOSTS in the container settings and restart.\n`
              : 'The request did not contain a valid address.\n'),
        )
    }

    if (READ_METHODS.has(request.method)) return
    const sameOrigin = request.headers.origin?.toLowerCase() === `http://${host}`
    if (!sameOrigin || request.headers[WRITE_HEADER] !== '1') {
      return reply.code(403).send({ error: { code: 'refused', message: 'Changes are only accepted from the FlightBinder interface.' } })
    }
  })
}
