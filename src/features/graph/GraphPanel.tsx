import { Background, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, type Edge } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useEffect, useMemo, useRef } from 'react'
import type { GraphEdge } from '../../core/model'
import { useStore, type Selection } from '../../store/useStore'
import { EntityNode, type EntityNodeType } from './EntityNode'
import { GraphToolbar } from './GraphToolbar'
import { ESCALATION_COLOR, GRID_COLOR, KIND_COLOR, LINK_COLOR } from './kinds'
import { NODE_HEIGHT, NODE_WIDTH } from './layout'
import { useLayout } from './useLayout'
import { MAX_ZOOM, MIN_ZOOM, usePinchZoom } from './usePinchZoom'
import { focusOf, visibleGraph, type Focus } from './view'

const nodeTypes = { entity: EntityNode }
const MINIMAP_FROM = 40

function toFlowEdge(edge: GraphEdge, focus: Focus | undefined): Edge {
  const risky = edge.kind === 'escalates' || edge.kind === 'is-admin'
  const focused = focus?.edges.has(edge.id) ?? false
  const color = risky ? ESCALATION_COLOR : LINK_COLOR
  return {
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: focused ? edge.label : undefined,
    labelBgPadding: [6, 3],
    labelStyle: { fontSize: 11 },
    zIndex: focused ? 2 : risky ? 1 : 0,
    style: {
      stroke: color,
      strokeWidth: focused ? 2.5 : edge.kind === 'escalates' ? 1.75 : 1,
      strokeDasharray: edge.certainty === 'conditional' ? '6 4' : undefined,
      opacity: focus && !focused ? 0.2 : 1,
    },
    markerEnd: { type: MarkerType.ArrowClosed, color },
  }
}

function Graph() {
  const result = useStore((state) => state.result)
  const status = useStore((state) => state.status)
  const hiddenKinds = useStore((state) => state.hiddenKinds)
  const isolate = useStore((state) => state.isolate)
  const selection = useStore((state) => state.selection)
  const query = useStore((state) => state.query)
  const search = useStore((state) => state.search)
  const select = useStore((state) => state.select)
  const { fitView } = useReactFlow()
  const container = usePinchZoom()

  const focus = useMemo(() => (result ? focusOf(result, selection, query?.grants ?? []) : undefined), [result, selection, query])
  const only = isolate ? focus?.nodes : undefined
  const view = useMemo(() => (result ? visibleGraph(result, hiddenKinds, only) : null), [result, hiddenKinds, only])
  const layout = useLayout(view)

  const matches = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (!needle || !layout) return undefined
    return new Set(layout.view.nodes.filter((node) => node.label.toLowerCase().includes(needle)).map((node) => node.id))
  }, [search, layout])

  const nodes = useMemo<EntityNodeType[]>(
    () =>
      layout?.view.nodes.map((entity) => ({
        id: entity.id,
        type: 'entity',
        position: layout.positions[entity.id],
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        data: {
          entity,
          dimmed: Boolean((focus && !focus.nodes.has(entity.id)) || (matches && !matches.has(entity.id))),
          active: selection?.type === 'node' && selection.id === entity.id,
        },
      })) ?? [],
    [layout, focus, matches, selection],
  )
  const edges = useMemo(() => layout?.view.edges.map((edge) => toFlowEdge(edge, focus)) ?? [], [layout, focus])

  // What was clicked in the graph is already in view, so the camera stays put.
  const clickedInGraph = useRef(false)
  const fittedLayout = useRef<typeof layout>(null)
  const pick = (next: Selection | null) => {
    if (!next && !selection) return
    clickedInGraph.current = true
    select(next)
  }

  useEffect(() => {
    // Wait for a pending layout instead of moving once now and again after it.
    if (!layout || layout.view !== view) return
    const stay = clickedInGraph.current && fittedLayout.current === layout
    clickedInGraph.current = false
    fittedLayout.current = layout
    if (stay) return
    const wanted = matches?.size ? matches : focus?.nodes
    const targets = layout.view.nodes.filter((node) => wanted?.has(node.id)).map(({ id }) => ({ id }))
    const frame = requestAnimationFrame(() => {
      void fitView({ nodes: targets.length > 0 ? targets : undefined, duration: 300, maxZoom: 1.1, padding: 0.2 })
    })
    return () => cancelAnimationFrame(frame)
  }, [layout, view, focus, matches, fitView])

  return (
    <div className="flex h-full flex-col">
      <GraphToolbar />
      <div ref={container} className="relative min-h-0 flex-1" data-testid="graph">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => pick({ type: 'node', id: node.id })}
          onEdgeClick={(_, edge) => pick({ type: 'edge', id: edge.id })}
          onPaneClick={() => pick(null)}
          nodesConnectable={false}
          nodesDraggable={false}
          deleteKeyCode={null}
          onlyRenderVisibleElements
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
        >
          <Background color={GRID_COLOR} />
          <Controls showInteractive={false} />
          {nodes.length > MINIMAP_FROM && (
            <MiniMap<EntityNodeType> pannable zoomable nodeColor={(node) => KIND_COLOR[node.data.entity.kind]} />
          )}
        </ReactFlow>
        {!result && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center text-muted">
            {status === 'running'
              ? 'Analyzing…'
              : status === 'failed'
                ? 'Fix the problems listed under the editor to see the graph.'
                : 'Paste an account export on the left, or load a sample.'}
          </p>
        )}
      </div>
    </div>
  )
}

export function GraphPanel() {
  return (
    <ReactFlowProvider>
      <Graph />
    </ReactFlowProvider>
  )
}
