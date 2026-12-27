import { DirectedGraph } from 'graphology'
import { singleSource } from 'graphology-shortest-path/unweighted'
import type { Finding, GraphEdge, GraphNode, Severity } from './model'

export const ADMIN_NODE_ID = 'admin'

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 }

type EdgeIndex = Map<string, GraphEdge>
const key = (source: string, target: string) => `${source}\u0000${target}`

/**
 * Shortest route from every node to the admin node. Searching backwards from
 * admin answers this for all identities in one pass.
 */
function routesToAdmin(nodes: GraphNode[], edges: GraphEdge[]): Record<string, string[]> {
  const reversed = new DirectedGraph()
  reversed.mergeNode(ADMIN_NODE_ID)
  for (const node of nodes) reversed.mergeNode(node.id)
  for (const edge of edges) {
    if (edge.source !== edge.target) reversed.mergeEdge(edge.target, edge.source)
  }
  const routes: Record<string, string[]> = singleSource(reversed, ADMIN_NODE_ID)
  return Object.fromEntries(Object.entries(routes).map(([id, route]) => [id, [...route].reverse()]))
}

/**
 * Turns escalation edges into findings: one per identity and first hop, each
 * extended with the shortest continuation to admin when there is one.
 */
export function findEscalationPaths(nodes: GraphNode[], edges: GraphEdge[]): Finding[] {
  const hops = edges.filter((edge) => edge.kind === 'escalates' || edge.kind === 'is-admin')
  const index: EdgeIndex = new Map(hops.map((edge) => [key(edge.source, edge.target), edge]))
  const labels = new Map(nodes.map((node) => [node.id, node.label]))
  const label = (id: string) => labels.get(id) ?? id

  const certainRoutes = routesToAdmin(nodes, hops.filter((edge) => edge.certainty === 'certain'))
  const anyRoutes = routesToAdmin(nodes, hops)

  const findings: Finding[] = []
  for (const edge of hops) {
    if (edge.kind !== 'escalates') continue
    const { source, target } = edge
    const usable = (route: string[] | undefined) => (route && !route.includes(source) ? route : undefined)
    const certainRoute = edge.certainty === 'certain' ? usable(certainRoutes[target]) : undefined
    const route = source === target ? undefined : (certainRoute ?? usable(anyRoutes[target]))
    const path = route ? [source, ...route] : [source, target]
    const edgeIds = path.slice(1).flatMap((id, i) => index.get(key(path[i], id))?.id ?? [])
    // Being an admin already is not an extra step for the attacker.
    const steps = edgeIds.filter((id) => !id.startsWith('is-admin:')).length

    findings.push({
      id: edge.id,
      ...describe(edge, path, { route: Boolean(route), certain: Boolean(certainRoute), steps }, label),
      path: source === target ? [source] : path,
      edgeIds,
    })
  }
  return findings.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      a.path.length - b.path.length ||
      a.title.localeCompare(b.title),
  )
}

function describe(
  edge: GraphEdge,
  path: string[],
  admin: { route: boolean; certain: boolean; steps: number },
  label: (id: string) => string,
): Pick<Finding, 'severity' | 'title' | 'summary'> {
  const from = label(edge.source)
  const to = label(edge.target)
  if (admin.route) {
    const { steps, certain: isCertain } = admin
    return {
      severity: isCertain ? 'critical' : 'medium',
      title: path.map(label).join(' → '),
      summary: `${from} can become an administrator in ${steps} ${steps === 1 ? 'step' : 'steps'}${isCertain ? '' : ', if certain conditions hold'}.`,
    }
  }
  if (edge.source === edge.target) {
    return {
      severity: edge.certainty === 'certain' ? 'high' : 'medium',
      title: `${from} can widen its own permissions`,
      summary: `${from} can edit its own permissions, but a permissions boundary still limits the result.`,
    }
  }
  // Being allowed to assume a non-admin role is how roles are meant to be used.
  const intended = edge.techniques?.every((use) => use.techniqueId === 'sts-001')
  return {
    severity: intended ? 'low' : edge.certainty === 'certain' ? 'high' : 'medium',
    title: `${from} → ${to}`,
    summary: `${from} can gain the access of ${to}.`,
  }
}
