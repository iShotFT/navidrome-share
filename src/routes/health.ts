import { Hono } from 'hono'

export const health = new Hono()
health.get('/-/healthz', c => c.text('ok'))
