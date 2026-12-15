/**
 * Load the vendored implementations and capture the tools they register.
 * No tool logic is duplicated here: each original apply() still builds its
 * HTTP client, cache, Steam library reader and tool definitions.
 */
import { readFileSync } from 'node:fs'
import { createCaptureContext } from './context.mjs'

function readConfig(id) {
  return JSON.parse(readFileSync(new URL(`../servers/${id}.json`, import.meta.url), 'utf8'))
}

async function loadWiki(id, packageVersion) {
  const { apply } = await import(new URL(`../vendor/${id}/lib/index.js`, import.meta.url).href)
  const captured = createCaptureContext()
  await apply(captured.ctx, readConfig(id))
  return {
    name: `dsh-connector-${id}`,
    version: packageVersion,
    tools: captured.tools(),
    sourceVersion: packageVersion,
  }
}

function createEnvironmentCredentials(envName) {
  const read = () => {
    const value = process.env[envName]
    return typeof value === 'string' && value.trim() !== '' ? value : undefined
  }
  return {
    async resolve(_ref) {
      const value = read()
      return value === undefined ? undefined : { value }
    },
    async describe(_ref) {
      return read() === undefined
        ? { configured: false, writable: false }
        : { configured: true, source: 'env', writable: false }
    },
  }
}

async function loadSteam() {
  const { apply } = await import(new URL('../vendor/steam/lib/index.js', import.meta.url).href)
  const config = readConfig('steam')
  const captured = createCaptureContext({
    credentials: createEnvironmentCredentials(config.apiKeyEnv ?? 'STEAM_API_KEY'),
  })
  await apply(captured.ctx, config)
  return {
    name: 'dsh-connector-steam',
    version: '0.3.0',
    tools: captured.tools(),
    sourceVersion: '0.3.0',
  }
}

/**
 * @param {'ck3wiki' | 'prts' | 'steam'} id
 */
export async function loadService(id) {
  if (id === 'ck3wiki') return await loadWiki('ck3wiki', '0.2.0')
  if (id === 'prts') return await loadWiki('prts', '1.1.0')
  if (id === 'steam') return await loadSteam()
  throw new Error(`unknown connector MCP service: ${String(id)}`)
}

export const SERVICE_IDS = Object.freeze(['ck3wiki', 'prts', 'steam'])
