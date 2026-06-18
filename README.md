# Runtime

A **distributed background job queue server** built with TypeScript, Bun, Express, and PostgreSQL. Runtime provides HTTP API-driven job enqueueing, lease-based job acquisition with heartbeat monitoring, automatic retry logic, and dynamic worker scaling.

## Features

- **REST API** — Enqueue jobs, check status, scale workers on the fly
- **Lease-based job acquisition** — Workers acquire jobs via `SELECT ... FOR UPDATE SKIP LOCKED` (PostgreSQL)
- **Heartbeat monitoring** — Workers send periodic heartbeats; stale jobs are detected and recovered
- **Recovery workers** — Automatically detect and remediate jobs with expired leases or lost heartbeats
- **Dynamic scaling** — Scale job workers and recovery workers up/down via API without restarting the server
- **JWT authentication** — Signup/signin flow with bcrypt password hashing
- **Job audit trail** — All job lifecycle events stored in a `JobEvent` table
- **Configurable retries** — Per-job max retry count with exponential backoff

## Prerequisites

- [Bun](https://bun.sh) v1.3.13+
- PostgreSQL database (hosted or local)

## Getting Started

```bash
# Install dependencies
bun install

# Configure environment
# Edit .env and set your DATABASE_URL (PostgreSQL connection string)
# Optionally set JWT_SECRET (default: "change-me")

# Run database migrations
bunx prisma migrate deploy

# Start the server
bun run dev
```

The server starts on port 3000 by default (configurable via `PORT` environment variable).

## API

### Authentication

| Method | Path                | Description                    |
| ------ | ------------------- | ------------------------------ |
| POST   | `/api/auth/signup`  | Register (email + password)    |
| POST   | `/api/auth/signin`  | Login, returns JWT             |

### Jobs

| Method | Path                | Description                    |
| ------ | ------------------- | ------------------------------ |
| POST   | `/api/jobs`         | Create a job                   |
| GET    | `/api/jobs`         | List recent 100 jobs           |
| GET    | `/api/jobs/:id`     | Get job details                |

### Workers

| Method | Path                       | Description                   |
| ------ | -------------------------- | ----------------------------- |
| GET    | `/api/workers/status`      | Current worker counts         |
| POST   | `/api/workers/job`         | Scale job workers (`{ count }`)  |
| POST   | `/api/workers/recovery`    | Scale recovery workers (`{ count }`) |

## Job Types (built-in)

| Type            | Description                                   |
| --------------- | --------------------------------------------- |
| `print`         | Logs a message                                |
| `sleep`         | Sleeps for N seconds                          |
| `fail-n-times`  | Fails N times before succeeding               |
| `infinite-loop` | Busy-loop for a duration                      |
| `no-heartbeat`  | Runs without heartbeats (tests recovery)      |
| `worker-crash`  | Throws immediately                            |
| `delayed`       | Execution with a delay                        |
| `high-throughput` | CPU-intensive loop                          |

## Architecture

```
┌─────────────┐     HTTP      ┌───────────────────┐    SQL     ┌────────────┐
│   Client    │ ──────────►   │  Express Server   │ ────────►  │ PostgreSQL │
└─────────────┘               │  (port 3000)      │            └────────────┘
                              │                   │
                              │  ┌─────────────┐  │
                              │  │  Job Workers │──│── poll for available jobs
                              │  └─────────────┘  │    execute handlers
                              │                   │    send heartbeats
                              │ ┌────────────────┐│
                              │ │Recovery Workers││── detect stale jobs
                              │ └────────────────┘│    recover/retry
                              └───────────────────┘
```

### Job Lifecycle

1. Client creates a job → status `PENDING`
2. Job worker acquires the job → status `LEASED` (with lease expiration)
3. Worker begins execution → status `RUNNING` (with periodic heartbeats)
4. On success → status `COMPLETED`
5. On failure → status `RETRYING` or `FAILED`
6. Recovery worker finds stale jobs → retries or marks as `TIMED_OUT`

## Technology Stack

| Technology        | Purpose                |
| ----------------- | ---------------------- |
| TypeScript        | Language               |
| Bun               | Runtime & package mgr  |
| Express           | HTTP framework         |
| Prisma            | ORM / database client  |
| PostgreSQL        | Database               |
| bcryptjs          | Password hashing       |
| jsonwebtoken      | JWT authentication     |

## Project Structure

```
├── prisma/
│   ├── schema.prisma          # Database schema
│   └── migrations/            # Migration files
├── src/
│   ├── index.ts               # Entry point
│   ├── db.ts                  # Prisma client setup
│   ├── jobQueue.ts            # Core queue logic
│   ├── logger.ts              # Console logger
│   ├── startWorkers.ts        # Worker pool management
│   ├── router/
│   │   ├── appRouter.ts       # Router mounting
│   │   ├── authRouter.ts      # Auth endpoints
│   │   ├── jobRouter.ts       # Job endpoints
│   │   └── workerRouter.ts    # Worker scaling endpoints
│   └── worker/
│       ├── jobWorker.ts       # Job worker implementation
│       └── recoveryWorker.ts  # Recovery worker implementation
├── package.json
├── tsconfig.json
└── .env
```
