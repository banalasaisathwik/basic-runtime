import { JobWorker } from './worker/jobWorker.js'
import { RecoveryWorker } from './worker/recoveryWorker.js'
import { createJob } from './jobQueue.js'
import { logger } from './logger.js'

const jobWorkers: JobWorker[] = []
const recoveryWorkers: RecoveryWorker[] = []
let nextJobWorkerNumber = 1
let nextRecoveryWorkerNumber = 1

function startJobWorker() {
  const workerId = `job-worker-${nextJobWorkerNumber++}`
  const worker = new JobWorker(workerId, { concurrency: 1 })
  jobWorkers.push(worker)
  void worker.start()
  logger.success('Workers', `${workerId} started`)
}

function startRecoveryWorker() {
  const workerId = `recovery-worker-${nextRecoveryWorkerNumber++}`
  const worker = new RecoveryWorker({ heartbeatTimeoutSeconds: 12, pollIntervalMs: 1000 })
  recoveryWorkers.push(worker)
  void worker.start()
  logger.success('Workers', `${workerId} started`)
}

export function startWorkers(workerCount = 3, recoveryCount = 2) {
  logger.section('Starting Worker Pool')

  scaleJobWorkers(workerCount)
  scaleRecoveryWorkers(recoveryCount)

  // graceful shutdown
  const shutdown = async () => {
    logger.section('Shutting Down Workers')
    for (const w of jobWorkers) w.stop()
    for (const r of recoveryWorkers) r.stop()
    // give workers a moment to finish
    await new Promise((resolve) => setTimeout(resolve, 500))
    logger.success('Shutdown', 'All workers stopped')
    process.exit(0)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  // seed some demo jobs so workers have work to do
//   void (async () => {
//     try {
//       logger.section('Seeding Demo Jobs')
//       await createJob({ jobType: 'print', payload: { message: 'hello from seeded job' } })
//       logger.info('Seed', 'created print job')

//       await createJob({ jobType: 'sleep', payload: { seconds: 2 } })
//       logger.info('Seed', 'created sleep job')

//       await createJob({ jobType: 'fail-n-times', payload: { failTimes: 2 } })
//       logger.info('Seed', 'created fail-n-times job')

//       await createJob({ jobType: 'delayed', payload: { message: 'delayed job' } })
//       logger.info('Seed', 'created delayed job')

//       await createJob({ jobType: 'high-throughput', payload: { seconds: 15 } })
//       logger.info('Seed', 'created high-throughput job (will block heartbeats)')

//       await createJob({ jobType: 'no-heartbeat', payload: { disableHeartbeats: true, seconds: 12 } })
//       logger.info('Seed', 'created no-heartbeat job')

//       await createJob({ jobType: 'infinite-loop', payload: { seconds: 20 } })
//       logger.info('Seed', 'created infinite-loop job')

//       await createJob({ jobType: 'worker-crash' })
//       logger.info('Seed', 'created worker-crash job')

//       logger.success('Seed', 'all demo jobs seeded')
//     } catch (err) {
//       logger.error('Seed', `failed to seed demo jobs: ${err}`)
//     }
//   })()
}

export function stopWorkers() {
  for (const w of jobWorkers) w.stop()
  for (const r of recoveryWorkers) r.stop()
}

export function getJobWorkerCount() {
  return jobWorkers.length
}

export function scaleJobWorkers(count: number) {
  if (count < 0) {
    throw new Error('Worker count must be 0 or greater')
  }

  while (jobWorkers.length < count) {
    startJobWorker()
  }

  while (jobWorkers.length > count) {
    const worker = jobWorkers.pop()
    if (worker) {
      worker.stop()
      logger.success('Workers', `${worker['workerId']} stopped`)
    }
  }
}

export function getRecoveryWorkerCount() {
  return recoveryWorkers.length
}

export function scaleRecoveryWorkers(count: number) {
  if (count < 0) {
    throw new Error('Recovery worker count must be 0 or greater')
  }

  while (recoveryWorkers.length < count) {
    startRecoveryWorker()
  }

  while (recoveryWorkers.length > count) {
    const worker = recoveryWorkers.pop()
    if (worker) {
      worker.stop()
      logger.success('Workers', `${worker['workerId']} stopped`)
    }
  }
}
