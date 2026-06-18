import express, { type ErrorRequestHandler } from 'express'
import appRouter from './router/appRouter.js'
import { startWorkers } from './startWorkers.js'

const app = express()

app.use(express.json())
app.use('/api', appRouter)

const globalErrorHandler: ErrorRequestHandler = (err, req, res, next) => {
  console.error(err)
  res.status(500).json({ error: err?.message ?? 'Internal server error' })
}

app.use(globalErrorHandler)

const port = process.env.PORT ? Number(process.env.PORT) : 3000
app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`)
  // start background workers
  startWorkers(0,0)
})