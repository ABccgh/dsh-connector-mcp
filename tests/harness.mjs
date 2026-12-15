// Small raw JSON-RPC stdio client for offline tests. It deliberately does not
// reuse the server SDK so framing and stdout purity are tested independently.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const serverPath = path.join(here, '..', 'server.mjs')

/**
 * @param {string} serviceId
 * @param {{ env?: Record<string,string>, protocolVersion?: string }} [options]
 */
export async function startServer(serviceId, options = {}) {
  const child = spawn(process.execPath, [serverPath, serviceId], {
    cwd: path.join(here, '..'),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...(options.env ?? {}) },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let nextId = 0
  const pending = new Map()
  const notifications = []
  let buffer = ''
  let stdout = ''
  let stderr = ''
  let exited = false
  let exitPromise
  exitPromise = new Promise((resolve) => child.once('exit', (code, signal) => {
    exited = true
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer)
      reject(new Error(`server exited (${code ?? signal}) while waiting for a response\nstderr: ${stderr}`))
    }
    pending.clear()
    resolve({ code, signal })
  }))
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => { stderr += chunk })
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    stdout += chunk
    buffer += chunk
    for (;;) {
      const newline = buffer.indexOf('\n')
      if (newline < 0) break
      const line = buffer.slice(0, newline).replace(/\r$/, '')
      buffer = buffer.slice(newline + 1)
      if (line.trim() === '') continue
      let message
      try { message = JSON.parse(line) } catch (error) {
        throw new Error(`invalid JSON-RPC line on stdout: ${line.slice(0, 200)}`, { cause: error })
      }
      if (message.id !== undefined && pending.has(message.id)) {
        const { resolve, reject, timer } = pending.get(message.id)
        pending.delete(message.id)
        clearTimeout(timer)
        if (message.error) reject(new Error(`${message.error.code}: ${message.error.message}`))
        else resolve(message.result)
      } else {
        notifications.push(message)
      }
    }
  })
  child.stdin.on('error', () => {})

  const client = {
    child,
    notifications,
    get stderr() { return stderr },
    get stdout() { return stdout },
    get exited() { return exited },
    waitForExit(timeoutMs = 5000) {
      return Promise.race([
        exitPromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('timed out waiting for server exit')), timeoutMs)),
      ])
    },
    send(message) {
      if (exited) throw new Error('server has exited')
      child.stdin.write(JSON.stringify(message) + '\n')
    },
    notify(method, params) {
      this.send(params === undefined ? { jsonrpc: '2.0', method } : { jsonrpc: '2.0', method, params })
    },
    request(method, params, timeoutMs = 30000) {
      if (exited) return Promise.reject(new Error(`server already exited\nstderr: ${stderr}`))
      const id = ++nextId
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`request timed out: ${method}\nstderr: ${stderr}`))
        }, timeoutMs)
        pending.set(id, { resolve, reject, timer })
        this.send({ jsonrpc: '2.0', id, method, params: params ?? {} })
      })
    },
    async initialize(protocolVersion = options.protocolVersion ?? '2025-11-25') {
      const result = await this.request('initialize', {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: 'connector-mcp-test', version: '1.0.0' },
      })
      await this.notify('notifications/initialized')
      return result
    },
    async close() {
      if (!exited) child.stdin.end()
      try { return await this.waitForExit(5000) } catch {
        child.kill()
        return await exitPromise
      }
    },
  }
  return client
}
