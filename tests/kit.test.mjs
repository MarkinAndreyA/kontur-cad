import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { version, client, partSession, assembly, measurePart, measureAssembly,
  exportChecked, verifyDelivery } from '../kit/tools/kontur100.mjs'
import { poses, layout, hits } from '../kit/consumer/case99.mjs'

const read = file => readFileSync(new URL('../kit/' + file, import.meta.url))
const sha = file => createHash('sha256').update(read(file)).digest('hex')

test('the 43 listed files match the RC checksums and the consumer lock', () => {
  const sums = JSON.parse(read('SHA256SUMS.json'))
  assert.equal(Object.keys(sums).length, 43)
  for (const [file, hash] of Object.entries(sums)) assert.equal(sha(file), hash, file)
  assert.equal(version, '1.0.0-rc.1')
  assert.equal(read('VERSION').toString().trim(), version)
  assert.equal(JSON.parse(read('consumer/kontur.lock.json')).sha256, sha('releases/' + version + '.json'))
})

test('the public entry exposes the modeling and verification functions', () => {
  for (const fn of [partSession, assembly, measurePart, measureAssembly, exportChecked, verifyDelivery])
    assert.equal(typeof fn, 'function')
})

test('the MCP version guard accepts 0.21.1 and refuses 0.24.0 on a mock transport', async () => {
  const mock = server_version => async name => {
    assert.equal(name, 'kompas_capabilities')
    return { structuredContent: { status: 'succeeded', contract_version: '1.0', result: { server_version } } }
  }
  await client(mock('0.21.1'), 'mock')
  await assert.rejects(client(mock('0.24.0'), 'mock'), /0\.21\.1/)
})

test('the example specifies two collision controls and a return to the start', () => {
  assert.equal(Object.keys(poses).length, 7)
  assert.deepEqual(Object.keys(poses).filter(key => hits(key).length), ['front', 'rear'])
  assert.deepEqual(layout(poses.back), layout(poses.home))
  for (const z of Object.values(poses)) {
    const rows = layout(z)
    assert.equal(rows.length, 4)
    assert.deepEqual(rows.filter(row => !row.fixed).map(row => row.transform.origin_mm), [[0, 0, z]])
  }
})
