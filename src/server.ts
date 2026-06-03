// Entry point. Mount static assets + each route group.
import { Hono } from 'hono'
import { serveStatic } from 'hono/bun'
import { health } from './routes/health'
import { proxy } from './routes/proxy'
import { share } from './routes/share'
import { oembed } from './routes/oembed'

const app = new Hono()

app.use('/static/*', serveStatic({
  root: './public',
  rewriteRequestPath: p => p.replace(/^\/static/, ''),
}))

app.route('/', health)
app.route('/', proxy)
app.route('/', oembed)
app.route('/', share)

export default { port: 3000, fetch: app.fetch }
