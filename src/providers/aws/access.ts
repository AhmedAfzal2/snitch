import { iamActionDetails } from '@cloud-copilot/iam-data'
import { actionMatchesPattern, expandIamActions } from '@cloud-copilot/iam-expand'
import type { Certainty, GraphEdge, GraphNode, SourceRef } from '../../core/model'
import { actorsOf, effectivePolicies, statementRef, statementsOf, toList, type AwsAccount, type AwsIdentity } from './account'
import { foreignOwner, type Evaluator } from './evaluator'

interface Grant {
  resource: string
  /** Name of the graph node: broad grants are split per service. */
  label: string
  actions: Map<string, { certainty: Certainty; conditions: string[] }>
  evidence: Map<string, SourceRef>
}

/** Effective resource access of every non-admin identity. */
export async function findAccess(
  account: AwsAccount,
  evaluator: Evaluator,
  isAdmin: (arn: string) => boolean,
): Promise<{ nodes: GraphNode[]; edges: GraphEdge[] }> {
  const nodes = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []
  for (const identity of actorsOf(account)) {
    if (isAdmin(identity.arn)) continue
    for (const grant of (await grantsOf(account, evaluator, identity)).values()) {
      const id = `resource:${grant.label}`
      nodes.set(id, { id, kind: 'resource', label: shorten(grant.label), attributes: { Resource: grant.resource } })
      edges.push(await toEdge(identity.arn, id, grant))
    }
  }
  return { nodes: [...nodes.values()], edges }
}

async function grantsOf(account: AwsAccount, evaluator: Evaluator, identity: AwsIdentity) {
  const grants = new Map<string, Grant>()
  const policies = effectivePolicies(account, identity)
  // A grant stands as written unless a boundary or a deny touches it, which
  // saves simulating hundreds of actions per identity for every "s3:*".
  const denies = policies.flatMap(statementsOf).filter((statement) => statement.Effect === 'Deny')
  const canBeReduced = (action: string) =>
    Boolean(identity.boundaryKey) ||
    denies.some((deny) => deny.NotAction !== undefined || toList(deny.Action).some((pattern) => actionMatchesPattern(action, pattern)))

  for (const policy of policies) {
    for (const [index, statement] of statementsOf(policy).entries()) {
      if (statement.Effect !== 'Allow') continue
      const evidence = statementRef(policy, index)
      const add = (resource: string, label: string, action: string, certainty: Certainty, conditions: string[]) => {
        const grant = grants.get(label) ?? { resource, label, actions: new Map(), evidence: new Map() }
        // A conditional statement never weakens an unconditional one.
        if (grant.actions.get(action)?.certainty !== 'certain') grant.actions.set(action, { certainty, conditions })
        grant.evidence.set(evidence.label, evidence)
        grants.set(label, grant)
      }

      if (statement.NotAction !== undefined) {
        add('*', `Everything except ${summarize(toList(statement.NotAction))}`, 'All other actions', 'conditional', [
          'listed as written; exclusions and denies are not expanded',
        ])
        continue
      }
      const patterns = toList(statement.Action)
      const resources = statement.NotResource === undefined ? toList(statement.Resource) : ['*']
      const suffix = statement.NotResource === undefined ? '' : ' with exceptions'
      for (const resource of resources) {
        for (const action of await expand(patterns, resource)) {
          const label = resource === '*' ? `All ${action.split(':')[0]}${suffix}` : resource
          const standsAsWritten =
            !canBeReduced(action) && !resource.includes('${') && !foreignOwner(account, resource)
          if (standsAsWritten) {
            if (resource !== '*' && !(await evaluator.applies(action, resource))) continue
            const conditional = statement.Condition !== undefined
            add(resource, label, action, conditional ? 'conditional' : 'certain', conditional ? ['the statement\'s Condition block matches'] : [])
            continue
          }
          const decision = await evaluator.can(identity, { action, resource })
          if (decision.allowed) add(resource, label, action, decision.allowed, decision.conditions)
        }
      }
    }
  }
  return grants
}

/** Expands wildcards; "*" on a specific ARN only means that ARN's service. */
function expand(patterns: string[], resource: string): Promise<string[]> {
  const service = resource.split(':')[2]
  const scoped = patterns.map((pattern) => (pattern === '*' || pattern === '*:*') && service ? `${service}:*` : pattern)
  return expandIamActions(scoped)
}

/** "arn:aws:s3:::reports/*" -> "s3: reports/*"; the node keeps the full ARN. */
const shorten = (label: string) => label.replace(/^arn:[^:]*:([^:]*):[^:]*:[^:]*:/, '$1: ')

const summarize = (items: string[]) => (items.length > 3 ? `${items.slice(0, 3).join(', ')}…` : items.join(', '))

async function toEdge(source: string, target: string, grant: Grant): Promise<GraphEdge> {
  const levels = new Set<string>()
  for (const action of grant.actions.keys()) {
    const [service, name] = action.split(':')
    if (name) levels.add((await iamActionDetails(service, name)).accessLevel)
  }
  const uses = [...grant.actions.values()]
  const certain = uses.some((use) => use.certainty === 'certain')
  return {
    id: `access:${source}->${target}`,
    source,
    target,
    kind: 'access',
    label: [...levels].sort().join(', ') || 'Broad access',
    certainty: certain ? 'certain' : 'conditional',
    conditions: certain ? [] : [...new Set(uses.flatMap((use) => use.conditions))],
    evidence: [...grant.evidence.values()],
    items: [...grant.actions].map(([action, use]) => (use.certainty === 'certain' ? action : `${action} (conditional)`)).sort(),
  }
}
