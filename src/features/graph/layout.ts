import dagre from '@dagrejs/dagre'

export const NODE_WIDTH = 190
export const NODE_HEIGHT = 48

export interface LayoutInput {
  nodeIds: string[]
  edges: { source: string; target: string }[]
}
export type Positions = Record<string, { x: number; y: number }>

export function computeLayout({ nodeIds, edges }: LayoutInput): Positions {
  const graph = new dagre.graphlib.Graph()
  graph.setGraph({ rankdir: 'LR', nodesep: 18, ranksep: 110 })
  graph.setDefaultEdgeLabel(() => ({}))
  for (const id of nodeIds) graph.setNode(id, { width: NODE_WIDTH, height: NODE_HEIGHT })
  for (const { source, target } of edges) graph.setEdge(source, target)
  dagre.layout(graph)
  return Object.fromEntries(
    nodeIds.map((id) => {
      const { x, y } = graph.node(id) as { x: number; y: number }
      return [id, { x: x - NODE_WIDTH / 2, y: y - NODE_HEIGHT / 2 }]
    }),
  )
}
