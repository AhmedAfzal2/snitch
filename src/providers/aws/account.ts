import type { Diagnostic, JsonPath, SourceRef } from '../../core/model'

export type PolicyDocument = Record<string, unknown>

export interface AwsPolicy {
  /** ARN for managed policies, owner ARN + name for inline and trust policies. */
  key: string
  name: string
  kind: 'managed' | 'inline' | 'trust'
  document: PolicyDocument
  /** Location of the document in the input. */
  path: JsonPath
  /** The document was a URL-encoded string, so its statements have no location. */
  encoded: boolean
}

export interface AwsIdentity {
  arn: string
  name: string
  kind: 'user' | 'group' | 'role'
  policyKeys: string[]
  groupArns: string[]
  boundaryKey?: string
  tags: Record<string, string>
  trust?: AwsPolicy
  hasInstanceProfile: boolean
  path: JsonPath
  /** Stand-in owner of a policy that was pasted on its own. */
  placeholder?: boolean
}

export interface AwsAccount {
  accountId: string
  identities: Map<string, AwsIdentity>
  policies: Map<string, AwsPolicy>
  diagnostics: Diagnostic[]
}

export interface Statement {
  Effect?: unknown
  Principal?: unknown
  NotPrincipal?: unknown
  Action?: unknown
  NotAction?: unknown
  Resource?: unknown
  NotResource?: unknown
  Condition?: unknown
}

export const toList = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string')

export function statementsOf(policy: AwsPolicy): Statement[] {
  const { Statement } = policy.document
  return (Array.isArray(Statement) ? Statement : [Statement]) as Statement[]
}

export function statementRef(policy: AwsPolicy, index: number): SourceRef {
  const label = `${policy.name}, statement ${index + 1}`
  if (policy.encoded) return { path: policy.path, label }
  const inList = Array.isArray(policy.document.Statement)
  return { path: [...policy.path, 'Statement', ...(inList ? [index] : [])], label }
}

/** Users act with their own policies plus those of their groups. */
export function effectivePolicies(account: AwsAccount, identity: AwsIdentity): AwsPolicy[] {
  const groups = identity.groupArns.flatMap((arn) => account.identities.get(arn)?.policyKeys ?? [])
  const keys = new Set([...identity.policyKeys, ...groups])
  return [...keys].flatMap((key) => account.policies.get(key) ?? [])
}

export const isAwsManaged = (policyArn: string) => /^arn:[^:]+:iam::aws:/.test(policyArn)

/** AWS blocks customers from editing or passing these roles. */
export const isProtectedRole = (identity: AwsIdentity) =>
  /:role\/(aws-service-role|aws-reserved)\//.test(identity.arn)

/** Identities that can make requests. Groups only carry policies. */
export const actorsOf = (account: AwsAccount) =>
  [...account.identities.values()].filter((identity) => identity.kind !== 'group')

export const rolesOf = (account: AwsAccount) =>
  [...account.identities.values()].filter((identity) => identity.kind === 'role')
