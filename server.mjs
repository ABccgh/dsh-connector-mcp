#!/usr/bin/env node
/**
 * stdio MCP entry point: server.mjs <ck3wiki|prts|steam>
 *
 * stdout belongs exclusively to MCP JSON-RPC. Diagnostics go to stderr.
 */
import { McpServer, fromJsonSchema } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { loadService, SERVICE_IDS } from './adapters/index.mjs'

// Some libraries log through console.log. Redirect it so a stray log line can
// never corrupt the stdio protocol stream.
console.log = (...args) => console.error(...args)

function redactSecrets(text) {
  let result = String(text)
  for (const [name, value] of Object.entries(process.env)) {
    if (!/KEY|TOKEN|SECRET|PASSWORD/i.test(name) || typeof value !== 'string' || value.length < 8) continue
    for (const candidate of new Set([value, encodeURIComponent(value)])) {
      result = result.split(candidate).join('[redacted]')
    }
  }
  return result
}

function log(level, message) {
  process.stderr.write(`[connector-mcp] ${level}: ${redactSecrets(message)}\n`)
}

async function main() {
  const id = process.argv[2]
  if (!SERVICE_IDS.includes(id)) {
    process.stderr.write(`usage: node server.mjs <${SERVICE_IDS.join('|')}>\n`)
    process.exitCode = 2
    return
  }

  const service = await loadService(id)
  const server = new McpServer(
    { name: service.name, version: service.version },
    { capabilities: { tools: {} } },
  )

  for (const tool of service.tools) {
    const inputSchema = tool.parameters ?? { type: 'object', properties: {}, additionalProperties: false }
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        // The existing tools already publish JSON Schema. Adapt that schema
        // (without replacing it with a hand-written Zod shape) for SDK v2.
        inputSchema: fromJsonSchema(inputSchema),
        annotations: { readOnlyHint: true },
      },
      async (args, extra) => {
        try {
          const signal = extra?.signal ?? new AbortController().signal
          const value = await tool.execute(args ?? {}, { signal })
          const text = typeof value?.text === 'string'
            ? value.text
            : typeof value === 'string'
              ? value
              : JSON.stringify(value ?? null)
          return { content: [{ type: 'text', text }] }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          log('error', `${tool.name}: ${error instanceof Error ? error.name : 'Error'}`)
          return {
            isError: true,
            content: [{ type: 'text', text: `${tool.name} 执行失败：${redactSecrets(message)}` }],
          }
        }
      },
    )
  }

  const transport = new StdioServerTransport()
  await server.connect(transport)
  log('info', `${service.name} ${service.version} ready with ${service.tools.length} tools`)
}

main().catch((error) => {
  log('fatal', error instanceof Error ? `${error.name}: ${error.message}` : String(error))
  process.exitCode = 1
})
