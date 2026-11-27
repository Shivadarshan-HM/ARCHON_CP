import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutGraph3D } from '../src/graph3dLayout.js'

const nodes = [
  { id: 'repository' },
  { id: 'frontend' },
  { id: 'api' },
  { id: 'database' },
]

test('3D layout returns stable finite positions for each graph node', () => {
  const first = layoutGraph3D(nodes, [
    { source: 'repository', target: 'frontend' },
    { source: 'frontend', target: 'api' },
    { source: 'api', target: 'database' },
  ])
  const second = layoutGraph3D(nodes, [
    { source: 'repository', target: 'frontend' },
    { source: 'frontend', target: 'api' },
    { source: 'api', target: 'database' },
  ])

  assert.deepEqual([...first.keys()], nodes.map((node) => node.id))
  assert.deepEqual([...first], [...second])
  for (const position of first.values()) {
    assert.equal(position.length, 3)
    assert.ok(position.every(Number.isFinite))
  }
})

test('3D layout uses relationship edges to position the graph', () => {
  const connected = layoutGraph3D(nodes, [{ source: 'repository', target: 'frontend' }])
  const disconnected = layoutGraph3D(nodes, [])

  assert.notDeepEqual(connected.get('repository'), disconnected.get('repository'))
  assert.notDeepEqual(connected.get('frontend'), disconnected.get('frontend'))
})
