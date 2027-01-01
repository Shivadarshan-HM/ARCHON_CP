import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from '../../phase1/node_modules/esbuild/lib/main.js'
const source = await build({
  entryPoints: ['../src/browser/architecture/orbit.ts'],
  platform: 'node',
  bundle: true,
  format: 'esm',
  write: false,
})
const { camera, scene, initial } = await import(
  'data:text/javascript;base64,' + Buffer.from(source.outputFiles[0].contents).toString('base64')
)
test('camera clamps tilt and zoom and wraps the orbit', () => {
  assert.deepEqual(camera({ yaw: 2 * Math.PI, zoom: 20, tilt: 6 }), {
    yaw: 0,
    zoom: 1.15,
    tilt: 1.28,
  })
  assert.deepEqual(camera({ yaw: 0, zoom: -1, tilt: -1 }), { yaw: 0, zoom: 0.82, tilt: 0.72 })
})
test('perspective changes size and reverses depth after a half turn', () => {
  const [a, b] = scene(900, 2, initial).points
  assert.ok(a.depth > b.depth && a.r > b.r && a.y > b.y)
  assert.deepEqual(scene(900, 2, initial).points, [a, b])
  assert.ok(scene(900, 2, { ...initial, yaw: Math.PI }).points[0].depth < 0)
})
test('six page sizes fit without overlapping labels through camera sweep', () => {
  for (const width of [255, 280, 337, 460, 519, 520, 620, 911, 1140])
    for (let n = 1; n <= 6; n++)
      for (const tilt of [0.72, 0.93, 1.28])
        for (const zoom of [0.82, 1, 1.15])
          for (let i = 0; i < 24; i++) {
            const { points, hub, height, caption } = scene(width, n, {
              yaw: (i * Math.PI) / 12,
              tilt,
              zoom,
            })
            const nodes = [hub, ...points]
            for (const [j, p] of nodes.entries()) {
              const msg = JSON.stringify({ width, n, tilt, zoom, i, j, p })
              assert.ok(
                p.x >= caption / 2 &&
                  p.x <= width - caption / 2 &&
                  p.y >= p.r + 5 &&
                  p.y + p.r + 30 <= height,
                msg,
              )
              for (const q of nodes.slice(0, j)) {
                assert.ok(
                  Math.abs(p.x - q.x) >= caption || Math.abs(p.y - q.y) >= p.r + q.r + 34,
                  msg + JSON.stringify(q),
                )
              }
            }
          }
})
