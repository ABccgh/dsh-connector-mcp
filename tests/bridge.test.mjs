import test from 'node:test'
import assert from 'node:assert/strict'
import { loadService } from '../adapters/index.mjs'
import { startServer } from './harness.mjs'

const EXPECTED = {
  ck3wiki: {
    count: 12,
    names: [
      'ck3wiki_status', 'ck3wiki_search', 'ck3wiki_titles', 'ck3wiki_sections', 'ck3wiki_page',
      'ck3wiki_page_info', 'ck3wiki_links', 'ck3wiki_category', 'ck3wiki_recent_changes',
      'ck3wiki_categories', 'ck3wiki_pages', 'ck3wiki_revision',
    ],
  },
  prts: {
    count: 10,
    names: [
      'prts_status', 'prts_search', 'prts_titles', 'prts_sections', 'prts_page',
      'prts_page_info', 'prts_links', 'prts_category', 'prts_recent_changes', 'prts_operator',
    ],
  },
  steam: {
    count: 14,
    names: [
      'steam_status', 'steam_games', 'steam_game', 'steam_library_health', 'steam_workshop_local',
      'steam_search', 'steam_store_app', 'steam_reviews', 'steam_app_stats', 'steam_player',
      'steam_owned_games', 'steam_recent_games', 'steam_achievements', 'steam_workshop_search',
    ],
  },
}

for (const id of Object.keys(EXPECTED)) {
  test(`${id}: registered definitions and MCP discovery match`, async () => {
    const directly = await loadService(id)
    assert.equal(directly.tools.length, EXPECTED[id].count)
    assert.deepEqual(directly.tools.map(tool => tool.name), EXPECTED[id].names)

    const client = await startServer(id, { env: { STEAM_API_KEY: '' } })
    try {
      const init = await client.initialize()
      assert.equal(init.protocolVersion, '2025-11-25')
      assert.equal(init.serverInfo.name, `dsh-connector-${id}`)
      const listed = await client.request('tools/list', {})
      assert.equal(listed.tools.length, EXPECTED[id].count)
      for (const tool of listed.tools) {
        const original = directly.tools.find(candidate => candidate.name === tool.name)
        assert.ok(original, `unexpected tool ${tool.name}`)
        assert.equal(tool.description, original.description, `${tool.name} description`)
        assert.deepEqual(tool.inputSchema, original.parameters, `${tool.name} input schema`)
        assert.equal(tool.annotations?.readOnlyHint, true)
      }
      // Every frame on stdout parsed as JSON-RPC in the harness; there were no
      // extra frames, and the server logged its ready line on stderr only.
      assert.equal(client.notifications.filter(n => n.method !== undefined).length, 0)
      assert.match(client.stderr, /ready with \d+ tools/)
    } finally {
      const exit = await client.close()
      assert.equal(exit.code, 0, 'stdin EOF should let the server exit cleanly')
    }
  })
}

test('MCP tool errors are returned as isError without killing the server', async () => {
  const client = await startServer('ck3wiki')
  try {
    await client.initialize()
    const failed = await client.request('tools/call', { name: 'ck3wiki_page', arguments: {} })
    assert.equal(failed.isError, true)
    assert.match(failed.content[0].text, /ck3wiki_page/)
    const listed = await client.request('tools/list', {})
    assert.equal(listed.tools.length, 12)
  } finally {
    await client.close()
  }
})

test('unknown tool names are JSON-RPC errors', async () => {
  const client = await startServer('prts')
  try {
    await client.initialize()
    await assert.rejects(
      client.request('tools/call', { name: 'not_a_real_tool', arguments: {} }),
      /not_a_real_tool|not found|Unknown/i,
    )
    assert.equal((await client.request('tools/list', {})).tools.length, 10)
  } finally {
    await client.close()
  }
})

test('steam reads its key only from the injected environment and never prints it', async () => {
  const sentinel = 'unit-test-secret-value-1234567890'
  const client = await startServer('steam', { env: { STEAM_API_KEY: sentinel } })
  try {
    await client.initialize()
    const status = await client.request('tools/call', { name: 'steam_status', arguments: {} })
    assert.equal(status.isError, undefined)
    const text = status.content[0].text
    assert.match(text, /STEAM_API_KEY）：已配置/)
    assert.match(text, /来源：env/)
    assert.ok(!text.includes(sentinel), 'tool output must not echo the key')
    assert.ok(!client.stderr.includes(sentinel), 'stderr must not include the key')
    assert.ok(!client.stdout.includes(sentinel), 'stdout must not include the key')

    const games = await client.request('tools/call', { name: 'steam_games', arguments: { limit: 1 } })
    assert.equal(games.isError, undefined)
    assert.match(games.content[0].text, /已安装游戏|没有匹配|本机没有已安装/)
  } finally {
    await client.close()
  }
})

test('unknown service ids fail fast with a usage message', async () => {
  const client = await startServer('nope')
  try {
    const exit = await client.waitForExit(5000)
    assert.equal(exit.code, 2)
    assert.match(client.stderr, /usage:/)
  } finally {
    await client.close()
  }
})
