const RESET = '\x1b[0m'
const COLORS: Record<string, string> = {
  info: '\x1b[32m',
  warn: '\x1b[33m',
  error: '\x1b[31m',
  debug: '\x1b[34m',
}

function ts() {
  return new Date().toISOString()
}

function format(moduleName: string, level: string, message: unknown) {
  const color = COLORS[level] ?? ''
  const msg = typeof message === 'string' ? message : JSON.stringify(message, null, 2)
  return `${color}[${ts()}] [${level.toUpperCase()}] [${moduleName}] ${msg}${RESET}`
}

export default {
  info(moduleName: string, message: unknown, ...meta: unknown[]) {
    console.log(format(moduleName, 'info', message), ...meta)
  },
  warn(moduleName: string, message: unknown, ...meta: unknown[]) {
    console.warn(format(moduleName, 'warn', message), ...meta)
  },
  error(moduleName: string, message: unknown, ...meta: unknown[]) {
    console.error(format(moduleName, 'error', message), ...meta)
  },
  debug(moduleName: string, message: unknown, ...meta: unknown[]) {
    console.debug(format(moduleName, 'debug', message), ...meta)
  },
}
