import { prisma } from './db.js'
import type { Job } from './generated/prisma/client.js'
import { logger } from './logger.js'

export type JobPayload = {
  jobType: JobType
  maxRetries?: number
  runAt?: string
  failTimes?: number
  disableHeartbeats?: boolean
  seconds?: number
  message?: string
  [key: string]: unknown
}

export type JobType =
  | 'print'
  | 'sleep'
  | 'fail-n-times'
  | 'infinite-loop'
  | 'no-heartbeat'
  | 'worker-crash'
  | 'delayed'
  | 'high-throughput'

export type JobStatus =
  | 'PENDING'
  | 'LEASED'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'RETRYING'
  | 'TIMED_OUT'

export interface CreateJobOptions {
  jobType: JobType
  payload?: Record<string, unknown>
  maxRetries?: number
  runAt?: Date
}

const DEFAULT_MAX_RETRIES = 3
const DEFAULT_LEASE_SECONDS = 10

function ensureJobPayload(jobType: JobType, payload: Record<string, unknown> = {}) {
  const typedPayload = payload as JobPayload
  const finalPayload: JobPayload = {
    ...typedPayload,
    jobType,
    maxRetries: typedPayload.maxRetries ?? DEFAULT_MAX_RETRIES,
    runAt: typedPayload.runAt ?? undefined,
  }
  return finalPayload
}

async function createJobEvent(jobId: string, eventType: string, reason?: string) {
  return prisma.jobEvent.create({
    data: {
      jobId,
      eventType,
      reason,
    },
  })
}

export async function createJob(options: CreateJobOptions) {
  const payload = ensureJobPayload(options.jobType, {
    ...options.payload,
    maxRetries: options.maxRetries,
    runAt: options.runAt ? options.runAt.toISOString() : undefined,
  })

  const job = await prisma.job.create({
    data: {
      status: 'PENDING',
      payload: payload as any,
      retries: 0,
      lastError: null,
    },
  })

  await createJobEvent(job.id, 'created')
  logger.info('JobQueue', `created job ${job.id} (${options.jobType})`)
  return job
}

export async function getJobs() {
  return prisma.job.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
}

export async function getJobById(id: string) {
  return prisma.job.findUnique({ where: { id } })
}

export async function acquireJobs(workerId: string, leaseSeconds = DEFAULT_LEASE_SECONDS, limit = 1) {
  const sql = `
    WITH picked AS (
      SELECT id
      FROM "Job"
      WHERE status IN ('PENDING', 'RETRYING')
        AND (
          payload->>'runAt' IS NULL
          OR (payload->>'runAt')::timestamptz <= NOW()
        )
        AND (
          "leaseExpiration" IS NULL
          OR "leaseExpiration" < NOW()
        )
      ORDER BY "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "Job"
    SET
      status = 'LEASED',
      "workerId" = '${workerId}',
      "leaseExpiration" = NOW() + INTERVAL '${leaseSeconds} seconds',
      "lastHeartbeat" = NOW(),
      "updatedAt" = NOW()
    FROM picked
    WHERE "Job"."id" = picked.id
    RETURNING "Job".*;
  `

  const jobs = await prisma.$queryRawUnsafe<Job[]>(sql)

  await Promise.all(jobs.map((job) => createJobEvent(job.id, 'leased')))
  if (jobs.length > 0) {
    logger.info('JobQueue', `acquired ${jobs.length} job(s) for worker ${workerId}`)
  }
  return jobs
}

export async function markJobRunning(jobId: string, workerId: string, leaseSeconds = DEFAULT_LEASE_SECONDS) {
  const result = await prisma.job.updateMany({
    where: { id: jobId, workerId, status: 'LEASED' },
    data: {
      status: 'RUNNING',
      leaseExpiration: new Date(Date.now() + leaseSeconds * 1000),
      lastHeartbeat: new Date(),
    },
  })

  if (result.count === 0) {
    return false
  }

  await createJobEvent(jobId, 'started')
  logger.info('JobQueue', `job ${jobId} started by ${workerId}`)
  return true
}

export async function sendHeartbeat(jobId: string, workerId: string, leaseSeconds = DEFAULT_LEASE_SECONDS) {
  const result = await prisma.job.updateMany({
    where: {
      id: jobId,
      workerId,
      status: { in: ['LEASED', 'RUNNING'] },
    },
    data: {
      leaseExpiration: new Date(Date.now() + leaseSeconds * 1000),
      lastHeartbeat: new Date(),
    },
  })

  if (result.count === 0) {
    return false
  }

  await createJobEvent(jobId, 'heartbeat')
  // Heartbeats are frequent, only log in verbose mode
  return true
}

export async function completeJob(jobId: string, workerId: string) {
  const result = await prisma.job.updateMany({
    where: { id: jobId, workerId, status: 'RUNNING' },
    data: {
      status: 'COMPLETED',
      workerId: null,
      leaseExpiration: null,
      lastHeartbeat: null,
      lastError: null,
    },
  })

  if (result.count === 0) {
    return false
  }

  await createJobEvent(jobId, 'completed')
  logger.info('JobQueue', `job ${jobId} completed by ${workerId}`)
  return true
}

export async function failJob(jobId: string, workerId: string, error: unknown) {
  const job = await prisma.job.findUnique({ where: { id: jobId } })
  if (!job || job.workerId !== workerId || job.status !== 'RUNNING') {
    return false
  }

  const jobPayload = job.payload as JobPayload | null
  const maxRetries =
    typeof jobPayload?.maxRetries === 'number' ? jobPayload.maxRetries : DEFAULT_MAX_RETRIES
  const shouldRetry = job.retries < maxRetries

  const newStatus = shouldRetry ? 'RETRYING' : 'FAILED'
  const newRetries = shouldRetry ? job.retries + 1 : job.retries

  await prisma.job.update({
    where: { id: jobId },
    data: {
      status: newStatus,
      retries: newRetries,
      workerId: null,
      leaseExpiration: null,
      lastHeartbeat: null,
      lastError:
        typeof error === 'string'
          ? error
          : error instanceof Error
          ? error.message
          : 'Unknown error',
    },
  })

  await createJobEvent(jobId, 'failed',
    typeof error === 'string'
      ? error
      : error instanceof Error
      ? error.message
      : 'Unknown error'
  )

  if (shouldRetry) {
    await createJobEvent(jobId, 'retried')
  }

  logger.warn('JobQueue', `job ${jobId} failed by ${workerId} (retries=${newRetries})`)
  return true
}

export async function recoverStaleJobs(heartbeatTimeoutSeconds = 12, limit = 20) {
  const sql = `
    SELECT *
    FROM "Job"
    WHERE (
      status = 'LEASED'
      AND ("leaseExpiration" IS NOT NULL AND "leaseExpiration" < NOW())
    )
    OR (
      status = 'RUNNING'
      AND ("lastHeartbeat" IS NOT NULL AND "lastHeartbeat" < NOW() - INTERVAL '${heartbeatTimeoutSeconds} seconds')
    )
    ORDER BY "updatedAt" ASC
    LIMIT ${limit}
    FOR UPDATE SKIP LOCKED;
  `

  const staleJobs = await prisma.$queryRawUnsafe<Job[]>(sql)

  const recoveredJobs: Job[] = []

  for (const job of staleJobs) {
    const jobPayload = job.payload as JobPayload | null
    const maxRetries =
      typeof jobPayload?.maxRetries === 'number' ? jobPayload.maxRetries : DEFAULT_MAX_RETRIES
    const shouldRetry = job.retries < maxRetries
    const reason = job.status === 'RUNNING' ? 'missing heartbeat' : 'lease expired'

    if (shouldRetry) {
      const result = await prisma.job.updateMany({
        where: {
          id: job.id,
          status: job.status,
          ...(job.status === 'LEASED'
            ? { leaseExpiration: { lt: new Date() } }
            : { lastHeartbeat: { lt: new Date(Date.now() - heartbeatTimeoutSeconds * 1000) } }),
        },
        data: {
          status: 'RETRYING',
          retries: job.retries + 1,
          workerId: null,
          leaseExpiration: null,
          lastHeartbeat: null,
          lastError: reason,
        },
      })

      if (result.count === 0) {
        continue
      }

      const updatedJob = await prisma.job.findUnique({ where: { id: job.id } })
      if (updatedJob) {
        await createJobEvent(job.id, 'recovered', reason)
        await createJobEvent(job.id, 'retried')
        recoveredJobs.push(updatedJob)
      }
      continue
    }

    const result = await prisma.job.updateMany({
      where: {
        id: job.id,
        status: job.status,
        ...(job.status === 'LEASED'
          ? { leaseExpiration: { lt: new Date() } }
          : { lastHeartbeat: { lt: new Date(Date.now() - heartbeatTimeoutSeconds * 1000) } }),
      },
      data: {
        status: 'TIMED_OUT',
        workerId: null,
        leaseExpiration: null,
        lastHeartbeat: null,
        lastError: reason,
      },
    })

    if (result.count === 0) {
      continue
    }

    const updatedJob = await prisma.job.findUnique({ where: { id: job.id } })

    if (updatedJob) {
      await createJobEvent(job.id, 'recovered', reason)
      await createJobEvent(job.id, 'timeout')
      recoveredJobs.push(updatedJob)
    }
  }

  if (recoveredJobs.length > 0) {
    logger.info('JobQueue', `recoverStaleJobs found and updated ${recoveredJobs.length} job(s)`)
  }

  return recoveredJobs
}
