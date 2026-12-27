import { ADMIN_NODE_ID } from '../../core/graph'
import type { GraphEdge, GraphNode } from '../../core/model'
import { isAwsManaged, statementRef, statementsOf, toList, type AwsAccount, type AwsIdentity } from './account'
import type { AdminStatus } from './escalation/context'

/** Nodes and edges that are stated directly in the export. */
export function describeStructure(account: AwsAccount, admins: Map<string, AdminStatus>) {
  const nodes = new Map<string, GraphNode>()
  const edges = new Map<string, GraphEdge>()
  const connect = (edge: Omit<GraphEdge, 'id' | 'conditions'>) => {
    const id = `${edge.kind}:${edge.source}->${edge.target}`
    if (!edges.has(id)) edges.set(id, { ...edge, id, conditions: [] })
  }

  nodes.set(ADMIN_NODE_ID, {
    id: ADMIN_NODE_ID,
    kind: 'admin',
    label: 'Account admin',
    attributes: { Meaning: 'Full control of every resource in the account' },
  })

  for (const identity of account.identities.values()) {
    const admin = admins.get(identity.arn) || undefined
    nodes.set(identity.arn, {
      id: identity.arn,
      kind: identity.kind,
      label: identity.name,
      admin,
      attributes: {
        ARN: identity.arn,
        ...(identity.boundaryKey && { 'Permissions boundary': identity.boundaryKey }),
        ...Object.fromEntries(Object.entries(identity.tags).map(([tag, value]) => [`Tag: ${tag}`, value])),
      },
      source: { path: identity.path, label: identity.name },
    })
    if (admin) {
      connect({ source: identity.arn, target: ADMIN_NODE_ID, kind: 'is-admin', label: 'is admin', certainty: admin, evidence: [] })
    }
    for (const groupArn of identity.groupArns) {
      connect({ source: identity.arn, target: groupArn, kind: 'member-of', label: 'member of', certainty: 'certain', evidence: [] })
    }
    for (const key of identity.policyKeys) {
      const policy = account.policies.get(key)
      if (!policy) continue
      nodes.set(key, {
        id: key,
        kind: 'policy',
        label: policy.name,
        attributes: {
          Type: policy.kind === 'inline' ? 'Inline' : isAwsManaged(key) ? 'AWS managed' : 'Customer managed',
          ...(policy.kind === 'managed' && { ARN: key }),
        },
        source: { path: policy.path, label: policy.name },
      })
      connect({ source: identity.arn, target: key, kind: 'has-policy', label: 'has policy', certainty: 'certain', evidence: [] })
    }
    for (const { id, label, certainty, statement } of trustedBy(account, identity)) {
      if (!nodes.has(id) && !account.identities.has(id)) {
        nodes.set(id, { id, kind: 'external', label, attributes: { Principal: label } })
      }
      connect({ source: id, target: identity.arn, kind: 'trusts', label: 'trusted by', certainty, evidence: [statement] })
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] }
}

function trustedBy(account: AwsAccount, role: AwsIdentity) {
  const { trust } = role
  if (!trust) return []
  return statementsOf(trust).flatMap((statement, index) => {
    if (statement.Effect !== 'Allow') return []
    const { Principal } = statement
    const names =
      typeof Principal === 'object' && Principal !== null ? Object.values(Principal).flatMap(toList) : toList(Principal)
    return names.map((name) => {
      const isKnown = account.identities.has(name)
      return {
        id: isKnown ? name : `external:${principalLabel(account, name)}`,
        label: principalLabel(account, name),
        certainty: statement.Condition === undefined ? ('certain' as const) : ('conditional' as const),
        statement: statementRef(trust, index),
      }
    })
  })
}

function principalLabel(account: AwsAccount, name: string): string {
  if (name === '*') return 'Anyone (*)'
  const id = /^(?:arn:[^:]+:iam::)?(\d{12})(?::root)?$/.exec(name)?.[1]
  if (id) return id === account.accountId ? 'This account' : `Account ${id}`
  return name
}
