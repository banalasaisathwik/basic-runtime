import { Router, type Request, type Response, type NextFunction } from 'express'
import {
  getJobWorkerCount,
  scaleJobWorkers,
  getRecoveryWorkerCount,
  scaleRecoveryWorkers,
} from '../startWorkers.js'

const router = Router()

router.get('/status', async (req: Request, res: Response, next: NextFunction) => {
  try {
    return res.status(200).json({
      jobWorkers: getJobWorkerCount(),
      recoveryWorkers: getRecoveryWorkerCount(),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/job', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { count } = req.body
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      return res.status(400).json({ error: 'count must be a non-negative integer' })
    }

    scaleJobWorkers(count)
    return res.status(200).json({ jobWorkers: getJobWorkerCount() })
  } catch (error) {
    next(error)
  }
})

router.post('/recovery', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { count } = req.body
    if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
      return res.status(400).json({ error: 'count must be a non-negative integer' })
    }

    scaleRecoveryWorkers(count)
    return res.status(200).json({ recoveryWorkers: getRecoveryWorkerCount() })
  } catch (error) {
    next(error)
  }
})

export default router
