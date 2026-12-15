/**
 * Minimal Cordis-like context for loading an existing DSH tool plugin outside
 * the DSH Host. It captures ToolDefinitions; it does not run DSH services.
 */

function writeLog(level, message) {
  const text = typeof message === 'string' ? message : String(message)
  process.stderr.write(`[connector-mcp] ${level}: ${text}\n`)
}

/**
 * @param {{ credentials?: { resolve(ref: string): Promise<{ value: string } | undefined>, describe(ref: string): Promise<object> } }} [services]
 */
export function createCaptureContext(services = {}) {
  const definitions = new Map()
  const ctx = {
    tools: {
      register(definition) {
        if (definition === null || typeof definition !== 'object' || typeof definition.name !== 'string') {
          throw new TypeError('tool definition must have a name')
        }
        if (definitions.has(definition.name)) throw new Error(`duplicate tool definition: ${definition.name}`)
        definitions.set(definition.name, definition)
        return () => definitions.delete(definition.name)
      },
    },
    get(name) {
      if (name === 'credentials' && services.credentials !== undefined) return services.credentials
      return undefined
    },
    logger: {
      info: (message) => writeLog('info', message),
      warn: (message) => writeLog('warn', message),
      error: (message) => writeLog('error', message),
      debug: (message) => writeLog('debug', message),
    },
    // Only used by steam's optional webApi=auto retry path. The bridge uses on/off.
    effect(callback) {
      const dispose = callback()
      return typeof dispose === 'function' ? dispose : () => {}
    },
    inject(_dependencies, callback) {
      callback(ctx)
    },
  }
  return { ctx, tools: () => [...definitions.values()] }
}
