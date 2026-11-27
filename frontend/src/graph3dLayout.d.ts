interface GraphLayoutNode {
  id: string
}

interface GraphLayoutEdge {
  source: string
  target: string
}

export function layoutGraph3D(
  nodes: GraphLayoutNode[],
  edges: GraphLayoutEdge[],
  iterations?: number,
): Map<string, [number, number, number]>
