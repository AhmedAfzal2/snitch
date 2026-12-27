import { useEffect, useState } from 'react'
import type { LayoutApi } from '../../worker/layout.worker'
import { WorkerClient } from '../../worker/client'
import type { Positions } from './layout'
import type { GraphView } from './view'

const client = new WorkerClient<LayoutApi>(
  () => new Worker(new URL('../../worker/layout.worker.ts', import.meta.url), { type: 'module' }),
)

/** Positions for the latest view; keeps the old ones while recomputing. */
export function useLayout(view: GraphView | null): { view: GraphView; positions: Positions } | null {
  const [state, setState] = useState<{ view: GraphView; positions: Positions } | null>(null)
  useEffect(() => {
    if (!view) return
    let current = true
    const input = {
      nodeIds: view.nodes.map((node) => node.id),
      edges: view.edges.map(({ source, target }) => ({ source, target })),
    }
    client
      .runLatest((api) => api.layout(input))
      .then((positions) => {
        if (current && positions) setState({ view, positions })
      })
      .catch((error: unknown) => console.error('Graph layout failed', error))
    return () => {
      current = false
    }
  }, [view])
  return view ? state : null
}
