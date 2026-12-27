import type { TechniqueUse } from '../../../core/model'
import { effectivePolicies, isAwsManaged, statementsOf, toList, type AwsAccount, type AwsIdentity } from '../account'
import type { Decision, Evaluator } from '../evaluator'
import type { Editable } from './rules'

export interface EscalationContext {
  account: AwsAccount
  evaluator: Evaluator
}

export type AdminStatus = Decision['allowed']

/** An edit that grants full access when the editor chooses the new content. */
const ADMIN_PROBES: [action: string, type: 'user' | 'role' | 'policy'][] = [
  ['iam:AttachUserPolicy', 'user'],
  ['iam:PutUserPolicy', 'user'],
  ['iam:AttachRolePolicy', 'role'],
  ['iam:PutRolePolicy', 'role'],
  ['iam:CreatePolicyVersion', 'policy'],
]

const allowsEverything = (statement: ReturnType<typeof statementsOf>[number]) =>
  statement.Effect === 'Allow' &&
  toList(statement.Action).some((action) => action === '*' || action === '*:*') &&
  toList(statement.Resource).includes('*')

/**
 * Admin = "*" on "*" that is not cancelled by a deny or a boundary. The probes
 * catch policies that allow everything and then deny IAM changes.
 */
export async function adminStatus({ account, evaluator }: EscalationContext, identity: AwsIdentity): Promise<AdminStatus> {
  if (!effectivePolicies(account, identity).some((policy) => statementsOf(policy).some(allowsEverything))) return false
  if (isCapped(account, identity)) return false
  const decisions = await Promise.all(
    ADMIN_PROBES.map(([action, type]) =>
      evaluator.can(identity, { action, resource: `arn:aws:iam::${account.accountId}:${type}/snitch-probe` }),
    ),
  )
  if (decisions.some((decision) => decision.allowed === 'certain')) return 'certain'
  return decisions.some((decision) => decision.allowed) ? 'conditional' : false
}

/** A boundary limits an identity no matter what policies it gains. */
export function isCapped(account: AwsAccount, identity: AwsIdentity): boolean {
  if (!identity.boundaryKey) return false
  const boundary = account.policies.get(identity.boundaryKey)
  if (!boundary) return true
  const statements = statementsOf(boundary)
  return !statements.some((statement) => allowsEverything(statement) && !statement.Condition) || statements.some((s) => s.Effect === 'Deny')
}

/** Things to edit in order to change what `identity` may do. */
export function editableObjects(account: AwsAccount, identity: AwsIdentity, edits: Editable): string[] {
  // The kind of a placeholder's owner is unknown, so try every kind.
  if (identity.placeholder && edits !== 'policy') return [identity.arn.replace(':user/', `:${edits}/`)]
  if (edits === 'policy') {
    return effectivePolicies(account, identity)
      .filter((policy) => policy.kind === 'managed' && !isAwsManaged(policy.key))
      .map((policy) => policy.key)
  }
  if (edits === 'group') return identity.groupArns
  return identity.kind === edits ? [identity.arn] : []
}

/** Combines decisions that must all be positive. */
export function allOf(decisions: Decision[], extraConditions: string[] = []): Decision {
  if (decisions.some((decision) => !decision.allowed)) return { allowed: false, conditions: [], evidence: [] }
  const conditions = [...new Set([...decisions.flatMap((decision) => decision.conditions), ...extraConditions])]
  const certain = conditions.length === 0 && decisions.every((decision) => decision.allowed === 'certain')
  return {
    allowed: certain ? 'certain' : 'conditional',
    conditions,
    evidence: [...new Map(decisions.flatMap((d) => d.evidence).map((ref) => [ref.label, ref])).values()],
  }
}

export interface Option {
  decision: Decision
  via?: string
}

/** Merges alternatives, preferring those that work unconditionally. */
export function anyOf(techniqueId: string, options: Option[]): TechniqueUse | undefined {
  const certain = options.filter(({ decision }) => decision.allowed === 'certain')
  const usable = certain.length > 0 ? certain : options.filter(({ decision }) => decision.allowed)
  if (usable.length === 0) return undefined
  return {
    techniqueId,
    certainty: certain.length > 0 ? 'certain' : 'conditional',
    conditions: [...new Set(usable.flatMap(({ decision }) => decision.conditions))],
    via: [...new Set(usable.flatMap(({ via }) => via ?? []))],
    evidence: [...new Map(usable.flatMap(({ decision }) => decision.evidence).map((ref) => [ref.label, ref])).values()],
  }
}

export const shortName = (arn: string) => arn.split('/').at(-1) ?? arn
