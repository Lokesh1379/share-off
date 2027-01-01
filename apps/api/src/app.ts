import Fastify from 'fastify'
import { apiPrefix } from '@shareoff/shared'

export function buildApp(ready: () => boolean) {
  const app = Fastify()
  app.get(apiPrefix + '/health', async () => ({ status: 'ok' }))
  app.get(apiPrefix + '/ready', async (_, reply) => {
    if (!ready()) return reply.code(503).send({ status: 'unavailable' })
    return { status: 'ready' }
  })
  return app
}
