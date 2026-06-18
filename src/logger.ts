type LogLevel = 'info' | 'success' | 'warn' | 'error'

const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
}

function getTimestamp() {
  const now = new Date()
  return now.toISOString().split('T')[1].split('.')[0]
}

function colorize(level: LogLevel, text: string): string {
  const timestamp = `${colors.dim}[${getTimestamp()}]${colors.reset}`

  switch (level) {
    case 'info':
      return `${timestamp} ${colors.blue}ℹ${colors.reset} ${text}`
    case 'success':
      return `${timestamp} ${colors.green}✓${colors.reset} ${text}`
    case 'warn':
      return `${timestamp} ${colors.yellow}⚠${colors.reset} ${text}`
    case 'error':
      return `${timestamp} ${colors.red}✗${colors.reset} ${text}`
  }
}

export const logger = {
  info(label: string, message: string) {
    console.log(colorize('info', `${colors.cyan}${label}${colors.reset} ${message}`))
  },

  success(label: string, message: string) {
    console.log(colorize('success', `${colors.green}${label}${colors.reset} ${message}`))
  },

  warn(label: string, message: string) {
    console.warn(colorize('warn', `${colors.yellow}${label}${colors.reset} ${message}`))
  },

  error(label: string, message: string | Error) {
    const msg = message instanceof Error ? message.message : message
    console.error(colorize('error', `${colors.red}${label}${colors.reset} ${msg}`))
  },

  section(title: string) {
    console.log(
      `\n${colors.bright}${colors.magenta}▶ ${title}${colors.reset}\n`
    )
  },
}
