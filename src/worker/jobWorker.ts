import type { Job } from '../generated/prisma/client.js'
import { acquireJobs, markJobRunning, sendHeartbeat, completeJob, failJob } from '../jobQueue.js'
import { logger } from '../logger.js'

type WorkerJobPayload = {
  jobType?: string
  disableHeartbeats?: boolean
  seconds?: number
  failTimes?: number
  message?: string
  [key: string]: unknown
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface JobWorkerOptions {
  leaseSeconds?: number
  heartbeatSeconds?: number
  pollIntervalMs?: number
  concurrency?: number
}

export class JobWorker {
  private workerId: string
  private leaseSeconds: number
  private heartbeatSeconds: number
  private pollIntervalMs: number
  private concurrency: number
  private running = false

  constructor(workerId: string, options: JobWorkerOptions = {}) {
    this.workerId = workerId
    this.leaseSeconds = options.leaseSeconds ?? 10
    this.heartbeatSeconds = options.heartbeatSeconds ?? 3
    this.pollIntervalMs = options.pollIntervalMs ?? 500
    this.concurrency = options.concurrency ?? 1
  }

  async start() {
    if (this.running) return
    this.running = true
    while (this.running) {
      try {
        await this.pollOnce()
      } catch (error) {
        logger.error('JobWorker', `poll error: ${error}`)
      }
      await sleep(this.pollIntervalMs)
    }
  }

  stop() {
    this.running = false
  }

  async pollOnce() {
    const jobs = await acquireJobs(this.workerId, this.leaseSeconds, this.concurrency)
    if (jobs.length === 0) {
      return
    }

    logger.info(this.workerId, `acquired ${jobs.length} job(s)`)
    await Promise.all(jobs.map((job) => this.processJob(job)))
  }

  private shouldHeartbeat(job: Job) {
    const payload = job.payload as WorkerJobPayload | null
    return payload?.disableHeartbeats !== true
  }

  private async processJob(job: Job) {
    const claimed = await markJobRunning(job.id, this.workerId, this.leaseSeconds)
    if (!claimed) {
      return
    }

    let heartbeatHandle: NodeJS.Timeout | null = null
    if (this.shouldHeartbeat(job)) {
      heartbeatHandle = setInterval(async () => {
        try {
          await sendHeartbeat(job.id, this.workerId, this.leaseSeconds)
          logger.info('JobWorker', `heartbeat sent for ${job.id}`)
        } catch (error) {
          logger.warn('JobWorker', `heartbeat failed: ${error}`)
        }
      }, this.heartbeatSeconds * 1000)
    }

    const payload = job.payload as WorkerJobPayload | null
    const jobType = String(payload?.jobType ?? 'unknown')
    logger.info('JobWorker', `started job ${job.id} (${jobType})`)

    try {
      await this.executeJobHandler(job)
      const completed = await completeJob(job.id, this.workerId)
      if (!completed) {
        throw new Error('completeJob failed: job status was not RUNNING or worker mismatch')
      }
      logger.success('JobWorker', `completed job ${job.id}`)
    } catch (error) {
      logger.error('JobWorker', `job ${job.id} failed: ${error instanceof Error ? error.message : String(error)}`)
      const failed = await failJob(job.id, this.workerId, error)
      if (!failed) {
        logger.warn('JobWorker', `could not mark job ${job.id} as failed after error`)
      }
    } finally {
      if (heartbeatHandle) {
        clearInterval(heartbeatHandle)
      }
    }
  }

  private async executeJobHandler(job: Job) {
    const payload = job.payload as WorkerJobPayload | null
    const type = String(payload?.jobType ?? 'unknown')
    const effectivePayload = payload ?? {}

    switch (type) {
      case 'print':
        return this.handlePrintJob(effectivePayload)
      case 'sleep':
        return this.handleSleepJob(effectivePayload)
      case 'fail-n-times':
        return this.handleFailNTimesJob(job)
      case 'delayed':
        return this.handleDelayedJob(effectivePayload)
      case 'high-throughput':
        return this.handleHighThroughputJob(effectivePayload)
      case 'no-heartbeat':
        return this.handleNoHeartbeatJob(effectivePayload)
      case 'infinite-loop':
        return this.handleInfiniteLoopJob(effectivePayload)
      case 'worker-crash':
        return this.handleWorkerCrashJob(effectivePayload)
      default:
        throw new Error(`Unsupported job type: ${type}`)
    }
  }

  private async handlePrintJob(payload: Record<string, unknown>) {
    if (payload.message != null) {
      logger.info('JobWorker', `print: ${payload.message}`)
    }
  }

  private async handleSleepJob(payload: Record<string, unknown>) {
    const seconds =
      typeof payload.seconds === 'number'
        ? payload.seconds
        : Math.floor(Math.random() * 21) + 10
    await sleep(seconds * 1000)
  }

  private async handleFailNTimesJob(job: Job) {
    const payload = job.payload as WorkerJobPayload | null
    const failTimes =
      typeof payload?.failTimes === 'number' ? payload.failTimes : 1
    if (job.retries < failTimes) {
      throw new Error(`Intentional failure attempt ${job.retries + 1}`)
    }
  }

  private async handleDelayedJob(payload: Record<string, unknown>) {
    if (payload.message != null) {
      logger.info('JobWorker', `delayed: ${payload.message}`)
    }
  }

  private async handleHighThroughputJob(payload: Record<string, unknown>) {
    const durationSeconds =
      typeof payload.seconds === 'number' ? payload.seconds : 20

    const chunkSize = 1e3
    const end = Date.now() + durationSeconds * 1000

    while (Date.now() < end) {
      for (let i = 0; i < chunkSize; i++) {
        // eslint-disable-next-line @typescript-eslint/no-unused-expressions
        Math.sqrt(i * Math.random())
      }
      await sleep(0)
    }

  private async handleNoHeartbeatJob(payload: Record<string, unknown>) {
    // This job type is intended to disable heartbeats. The job's payload
    // should already include `disableHeartbeats: true` when created so the
    // worker will not start heartbeating. We still simulate work here.
    const seconds = typeof payload.seconds === 'number' ? payload.seconds : 10
    await sleep(seconds * 1000)
  }

  private async handleInfiniteLoopJob(payload: Record<string, unknown>) {
    // Simulate a long blocking infinite-like loop for a configurable duration
    const durationSeconds = typeof payload.seconds === 'number' ? payload.seconds : 60
    const chunkSize = 1e4
    const yieldIntervalMs = 0
    const end = Date.now() + durationSeconds * 1000

    while (Date.now() < end) {
      for (let i = 0; i < chunkSize; i++) {
        Math.log(i + 1)
      }
      await sleep(yieldIntervalMs)
    }
  }

  private async handleWorkerCrashJob(payload: Record<string, unknown>) {
    // Simulate a crash by throwing an error which will be caught by
    // processJob and mark the job as failed/retried.
    throw new Error('simulated worker crash')
  }

  private async handleLongRunningJob(payload: Record<string, unknown>) {
    const durationSeconds =
      typeof payload.seconds === 'number' ? payload.seconds : 20
    await sleep(durationSeconds * 1000)
  }
}
