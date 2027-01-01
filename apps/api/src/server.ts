import { installAuth } from './auth.js'
import { providers } from './providers.js'
import mongoose from 'mongoose'
import { buildApp } from './app.js'

const uri = process.env.MONGODB_URI
if (!uri) throw new Error('Missing MONGODB_URI')
const app = buildApp(() => mongoose.connection.readyState === 1)
app.addHook('onClose', async () => { await mongoose.disconnect() })
try {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  await installAuth(app, providers())
  await app.listen({ port: Number(process.env.PORT ?? 4000) })
  for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => void app.close())
} catch {
  console.error('API startup failed. Check auth configuration, MongoDB and PORT.')
  await app.close()
  process.exitCode = 1
}
