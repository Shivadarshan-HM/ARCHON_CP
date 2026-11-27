export function layoutGraph3D(nodes, edges, iterations = 36) {
  const points = nodes.map((node, index) => {
    const hash = Array.from(node.id).reduce(
      (value, character) => (value * 31 + character.charCodeAt(0)) >>> 0,
      index + 1,
    )
    const theta = (hash % 100003) / 100003 * Math.PI * 2
    const vertical = ((hash >>> 7) % 100003) / 100003 * 2 - 1
    const radius = 2.4 + Math.sqrt(index + 1) * 0.22
    const ring = Math.sqrt(Math.max(0, 1 - vertical * vertical))
    return {
      id: node.id,
      x: Math.cos(theta) * ring * radius,
      y: vertical * radius,
      z: Math.sin(theta) * ring * radius,
    }
  })
  const pointById = new Map(points.map((point) => [point.id, point]))
  const pointIndexById = new Map(points.map((point, index) => [point.id, index]))
  const links = edges
    .map((edge) => ({
      source: pointById.get(edge.source),
      target: pointById.get(edge.target),
      sourceIndex: pointIndexById.get(edge.source),
      targetIndex: pointIndexById.get(edge.target),
    }))
    .filter(({ source, target }) => source && target && source !== target)

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const cooling = 1 - iteration / Math.max(iterations, 1)
    const forces = points.map(() => ({ x: 0, y: 0, z: 0 }))

    for (let left = 0; left < points.length; left += 1) {
      for (let right = left + 1; right < points.length; right += 1) {
        const a = points[left]
        const b = points[right]
        let dx = a.x - b.x
        let dy = a.y - b.y
        let dz = a.z - b.z
        let distance = Math.sqrt(dx * dx + dy * dy + dz * dz)
        if (distance < 0.001) {
          dx = (left + 1) * 0.013
          dy = (right + 1) * 0.017
          dz = 0.021
          distance = Math.sqrt(dx * dx + dy * dy + dz * dz)
        }
        if (distance < 2.8) {
          const magnitude = ((2.8 - distance) / distance) * 0.018
          forces[left].x += dx * magnitude
          forces[left].y += dy * magnitude
          forces[left].z += dz * magnitude
          forces[right].x -= dx * magnitude
          forces[right].y -= dy * magnitude
          forces[right].z -= dz * magnitude
        }
      }
    }

    for (const { source, target, sourceIndex, targetIndex } of links) {
      const dx = target.x - source.x
      const dy = target.y - source.y
      const dz = target.z - source.z
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.001
      const magnitude = ((distance - 2.1) / distance) * 0.025
      forces[sourceIndex].x += dx * magnitude
      forces[sourceIndex].y += dy * magnitude
      forces[sourceIndex].z += dz * magnitude
      forces[targetIndex].x -= dx * magnitude
      forces[targetIndex].y -= dy * magnitude
      forces[targetIndex].z -= dz * magnitude
    }

    points.forEach((point, index) => {
      point.x += (forces[index].x - point.x * 0.0015) * cooling
      point.y += (forces[index].y - point.y * 0.0015) * cooling
      point.z += (forces[index].z - point.z * 0.0015) * cooling
    })
  }

  return new Map(points.map((point) => [point.id, [point.x, point.y, point.z]]))
}
