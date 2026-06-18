import { recoverStaleJobs } from '../jobQueue.js'
import { logger } from '../logger.js'

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export interface RecoveryWorkerOptions {
  heartbeatTimeoutSeconds?: number
  pollIntervalMs?: number
  limit?: number
}

export class RecoveryWorker {
  private heartbeatTimeoutSeconds: number
  private pollIntervalMs: number
  private limit: number
  private running = false

  constructor(options: RecoveryWorkerOptions = {}) {
    this.heartbeatTimeoutSeconds = options.heartbeatTimeoutSeconds ?? 12
    this.pollIntervalMs = options.pollIntervalMs ?? 500
    this.limit = options.limit ?? 20
  }

  async start() {
    if (this.running) return
    this.running = true

    while (this.running) {
      try {
        const recovered = await recoverStaleJobs(this.heartbeatTimeoutSeconds, this.limit)
        if (recovered.length > 0) {
          logger.info('RecoveryWorker', `recovered ${recovered.length} stale job(s)`)
        }
      } catch (error) {
        logger.error('RecoveryWorker', `recovery cycle failed: ${error}`)
      }
      await sleep(this.pollIntervalMs)
    }
  }

  stop() {
    this.running = false
  }
}
