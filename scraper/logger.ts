/**
 * Structured JSON-lines logger. One JSON object per line keeps GitHub Actions
 * logs grep-able and easy to ship to a log tool later.
 */
type Level = 'debug' | 'info' | 'warn' | 'error'

const levelOrder: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 }
const minLevel = (process.env.LOG_LEVEL as Level | undefined) ?? 'info'

const serializeError = (error: unknown) =>
  error instanceof Error ? { errorName: error.name, errorMessage: error.message } : { errorMessage: String(error) }

const write = (level: Level, scope: string, msg: string, data?: Record<string, unknown>) => {
  if (levelOrder[level] < (levelOrder[minLevel] ?? 20)) {
    return
  }

  const payload: Record<string, unknown> = { ts: new Date().toISOString(), level, scope, msg }
  for (const [key, value] of Object.entries(data ?? {})) {
    Object.assign(payload, key === 'error' ? serializeError(value) : { [key]: value })
  }

  const line = JSON.stringify(payload)
  if (level === 'error' || level === 'warn') {
    console.error(line)
  } else {
    console.log(line)
  }
}

export const createLogger = (scope: string) => ({
  debug: (msg: string, data?: Record<string, unknown>) => write('debug', scope, msg, data),
  info: (msg: string, data?: Record<string, unknown>) => write('info', scope, msg, data),
  warn: (msg: string, data?: Record<string, unknown>) => write('warn', scope, msg, data),
  error: (msg: string, data?: Record<string, unknown>) => write('error', scope, msg, data),
})

export type Logger = ReturnType<typeof createLogger>
