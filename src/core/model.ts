/**
 * Provider-neutral vocabulary. The UI only ever reads these types, so a new
 * cloud provider can be added without touching any component.
 */

/** Location of a value inside the pasted JSON, e.g. ['Policies', 0, 'Arn']. */
export type JsonPath = (string | number)[]

export interface SourceRef {
  path: JsonPath
  label: string
}

export type NodeKind = 'user' | 'group' | 'role' | 'policy' | 'resource' | 'external' | 'admin'

/** 'conditional' means allowed only if facts missing from the input hold. */
export type Certainty = 'certain' | 'conditional'

export interface GraphNode {
  id: string
  kind: NodeKind
  label: string
  /** Set when this identity already has full administrative access. */
  admin?: Certainty
  attributes: Record<string, string>
  source?: SourceRef
}

export type EdgeKind = 'member-of' | 'has-policy' | 'trusts' | 'access' | 'is-admin' | 'escalates'

/** One way of moving along an escalation edge. */
export interface TechniqueUse {
  techniqueId: string
  certainty: Certainty
  /** Human-readable facts that must hold for this to work. */
  conditions: string[]
  /** Intermediate objects, such as the policy that gets edited. */
  via: string[]
  evidence: SourceRef[]
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  kind: EdgeKind
  label: string
  certainty: Certainty
  conditions: string[]
  evidence: SourceRef[]
  /** Present on 'escalates' edges only. */
  techniques?: TechniqueUse[]
  /** Present on 'access' edges only: the allowed actions. */
  items?: string[]
}

export interface TechniqueInfo {
  id: string
  name: string
  description: string
  recommendation: string
  references: { title: string; url: string }[]
}

export type Severity = 'critical' | 'high' | 'medium' | 'low'

export interface Finding {
  id: string
  severity: Severity
  title: string
  summary: string
  /** Node ids from the starting identity to where it ends up. */
  path: string[]
  edgeIds: string[]
}

export interface Diagnostic {
  severity: 'error' | 'warning' | 'info'
  message: string
  /** Where to underline. Syntax errors use a range because no path exists. */
  path?: JsonPath
  range?: { from: number; to: number }
}

export interface AnalysisResult {
  providerId: string
  nodes: GraphNode[]
  edges: GraphEdge[]
  findings: Finding[]
  techniques: Record<string, TechniqueInfo>
  diagnostics: Diagnostic[]
}

export interface AccessQuery {
  action: string
  resource: string
}

export interface AccessGrant {
  principalId: string
  certainty: Certainty
  conditions: string[]
  evidence: SourceRef[]
}

export type AccessQueryResult = { ok: true; grants: AccessGrant[] } | { ok: false; error: string }
