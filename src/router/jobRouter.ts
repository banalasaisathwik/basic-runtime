import { Router, type Request, type Response, type NextFunction } from 'express'
import { createJob, getJobById, getJobs, type JobType } from '../jobQueue.js'

const router = Router()
const validJobTypes: JobType[] = [
  'print',
  'sleep',
  'fail-n-times',
  'infinite-loop',
  'no-heartbeat',
  'worker-crash',
  'delayed',
  'high-throughput',
]

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { type, payload, maxRetries, delayUntil } = req.body

    if (!type || typeof type !== 'string' || !validJobTypes.includes(type as JobType)) {
      return res.status(400).json({ error: 'Job type is required and must be valid' })
    }

    const jobType = type as JobType
    const job = await createJob({
      jobType,
      payload: payload ?? {},
      maxRetries: typeof maxRetries === 'number' ? maxRetries : undefined,
      runAt: delayUntil ? new Date(delayUntil) : undefined,
    })

    return res.status(201).json(job)
  } catch (error) {
    next(error)
  }
})

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const jobs = await getJobs()
    return res.status(200).json(jobs)
  } catch (error) {
    next(error)
  }
})

router.get('/:id', async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id
    if (typeof id !== 'string' || id.length === 0) {
      return res.status(400).json({ error: 'Job ID is required' })
    }

    const job = await getJobById(id)

    if (!job) {
      return res.status(404).json({ error: 'Job not found' })
    }

    return res.status(200).json(job)
  } catch (error) {
    next(error)
  }
})

export default router
