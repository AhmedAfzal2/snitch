import type { AccessGrant, AnalysisResult, GraphEdge, GraphNode, NodeKind } from '../../core/model'
import type { Selection } from '../../store/useStore'

export interface GraphView {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

/** Applies the kind filter and removes edges that repeat a stronger one. */
export function visibleGraph(result: AnalysisResult, hidden: ReadonlySet<NodeKind>, only?: ReadonlySet<string>): GraphView {
  const nodes = result.nodes.filter((node) => (only ? only.has(node.id) : !hidden.has(node.kind)))
  const ids = new Set(nodes.map((node) => node.id))
  const escalations = new Set(result.edges.filter((e) => e.kind === 'escalates').map((e) => `${e.source}|${e.target}`))
  const edges = result.edges.filter(
    (edge) =>
      ids.has(edge.source) &&
      ids.has(edge.target) &&
      edge.source !== edge.target &&
      !(edge.kind === 'trusts' && escalations.has(`${edge.source}|${edge.target}`)),
  )
  // The admin node is noise in an account where nothing leads to it.
  const adminUsed = edges.some((edge) => edge.target === 'admin')
  return { nodes: adminUsed ? nodes : nodes.filter((node) => node.kind !== 'admin'), edges }
}

export interface Focus {
  nodes: Set<string>
  edges: Set<string>
}

/** What the current selection is about, or undefined for "everything". */
export function focusOf(result: AnalysisResult, selection: Selection | null, grants: AccessGrant[]): Focus | undefined {
  switch (selection?.type) {
    case 'finding': {
      const finding = result.findings.find((item) => item.id === selection.id)
      return finding && { nodes: new Set(finding.path), edges: new Set(finding.edgeIds) }
    }
    case 'edge': {
      const edge = result.edges.find((item) => item.id === selection.id)
      return edge && { nodes: new Set([edge.source, edge.target]), edges: new Set([edge.id]) }
    }
    case 'node': {
      const edges = result.edges.filter((edge) => edge.source === selection.id || edge.target === selection.id)
      return {
        nodes: new Set([selection.id, ...edges.flatMap((edge) => [edge.source, edge.target])]),
        edges: new Set(edges.map((edge) => edge.id)),
      }
    }
    case 'query':
      return { nodes: new Set(grants.map((grant) => grant.principalId)), edges: new Set() }
    default:
      return undefined
  }
}
