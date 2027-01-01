export type Camera = { yaw: number; tilt: number; zoom: number }
export const initial: Camera = { yaw: 0, tilt: 0.93, zoom: 1 }
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export function camera(c: Camera): Camera {
  return {
    yaw: c.yaw % (2 * Math.PI),
    tilt: clamp(c.tilt, 0.72, 1.28),
    zoom: clamp(c.zoom, 0.82, 1.15),
  }
}

// A unit circle in the XZ plane, viewed from above. Positive depth faces the
// viewer. Fit the projected orbit separately along the two viewport axes.
export function scene(width: number, count: number, view: Camera) {
  const compact = width < 520
  const height = (compact ? 530 : 492)+Math.max(0,count-6)*46
  const cx = width / 2,
    cy = height / 2 - 19
  const { yaw, zoom, tilt } = camera(view)
  const caption = compact
    ? Math.min(106, Math.floor(width / 3) - 5)
    : Math.min(154, Math.floor(width / 4))
  const rx = (cx - caption / 2 - 9) / 1.16
  const ry = (compact ? 181 : 161)+Math.max(0,count-6)*22
  function project(angle: number, r = 1, altitude = 0) {
    const x = Math.cos(angle) * r,
      z = Math.sin(angle) * r
    const depth = z * Math.cos(tilt) + altitude * Math.sin(tilt)
    const scale = zoom / (1 - depth * 0.21)
    return {
      x: cx + rx * x * scale,
      y: cy + ry * (z * Math.sin(tilt) - altitude * Math.cos(tilt)) * scale,
      depth,
      scale,
    }
  }
  const hub = { x: cx, y: cy, r: compact ? 32 : 42 }
  const occupied = [{ x: cx, y: cy, w: caption, h: hub.r + 32 }]
  const points = Array.from({ length: count }, (_, i) => {
    const angle = yaw + (count === 2 ? -Math.PI / 3 : 0) + ((i + 0.5) * 2 * Math.PI) / count
    const p = project(angle)
    const r = Math.round((compact ? 18 : 23) * p.scale)
    // Keep billboard labels readable when perspective compresses the back row.
    const fits = (x: number, y: number) =>
      occupied.every(
        (o) => Math.abs(x - o.x) >= caption / 2 + o.w / 2 + 2 || Math.abs(y - o.y) >= o.h + r + 36,
      )
    let x = p.x,
      y = p.y
    if (!fits(x, y)) {
      let best = Infinity
      for (let yy = 32; yy <= height - 60; yy += 6)
        for (let xx = caption / 2 + 2; xx <= width - caption / 2; xx += 6) {
          const cost = (xx - p.x) ** 2 + (yy - p.y) ** 2
          if (cost < best && fits(xx, yy)) {
            best = cost
            x = xx
            y = yy
          }
        }
    }
    occupied.push({ x, y, w: caption, h: r })
    return { ...p, x, y, r, index: i }
  })
  return { height, cx, cy, hub, points, caption, project }
}
