import { ADMIN_NODE_ID } from '../../../core/graph'
import type { TechniqueUse } from '../../../core/model'
import { isProtectedRole, rolesOf, statementsOf, type AwsIdentity } from '../account'
import type { Decision } from '../evaluator'
import { allOf, anyOf, editableObjects, isCapped, shortName, type EscalationContext, type Option } from './context'
import type { Rule } from './rules'

/** `use` moves the source identity to `target`. */
export interface Hop {
  target: string
  use: TechniqueUse
}

type RuleOf<S extends Rule['strategy']> = Extract<Rule, { strategy: S }>
type Strategy<S extends Rule['strategy']> = (
  context: EscalationContext,
  source: AwsIdentity,
  rule: RuleOf<S>,
) => Promise<Hop[]>

/** One hop per target the decision allows. */
async function hopsTo(
  targets: AwsIdentity[],
  rule: Rule,
  decide: (target: AwsIdentity) => Promise<Decision>,
): Promise<Hop[]> {
  const hops = await Promise.all(
    targets.map(async (target) => {
      const use = anyOf(rule.id, [{ decision: await decide(target) }])
      return use ? [{ target: target.arn, use }] : []
    }),
  )
  return hops.flat()
}

/** Quick test that avoids checking every target when nothing can match. */
const worksSomewhere = async ({ evaluator }: EscalationContext, source: AwsIdentity, action: string) =>
  Boolean((await evaluator.can(source, { action, resource: '*' })).allowed)

/** Only trust policies that name AWS principals can admit users and roles. */
const admitsIdentities = (role: AwsIdentity) =>
  role.trust !== undefined &&
  statementsOf(role.trust).some(({ Principal, NotPrincipal }) =>
    NotPrincipal !== undefined || Principal === '*' || (typeof Principal === 'object' && Principal !== null && 'AWS' in Principal),
  )

function othersOfKind({ account }: EscalationContext, source: AwsIdentity, kind: 'user' | 'role') {
  return [...account.identities.values()].filter(
    (identity) => identity.kind === kind && identity.arn !== source.arn && !isProtectedRole(identity),
  )
}

const assumeRole: Strategy<'assume-role'> = ({ account, evaluator }, source, rule) => {
  const targets = rolesOf(account).filter((role) => role.arn !== source.arn && admitsIdentities(role))
  return hopsTo(targets, rule, (role) =>
    evaluator.can(source, { action: 'sts:AssumeRole', resource: role.arn, trust: role.trust }),
  )
}

const editSelf: Strategy<'edit-self'> = async ({ account, evaluator }, source, rule) => {
  const options = await Promise.all(
    editableObjects(account, source, rule.edits).map(
      async (resource): Promise<Option> => ({
        decision: await evaluator.can(source, { action: rule.action, resource }),
        via: rule.edits === 'policy' || rule.edits === 'group' ? shortName(resource) : undefined,
      }),
    ),
  )
  const use = anyOf(rule.id, options)
  return use ? [{ target: isCapped(account, source) ? source.arn : ADMIN_NODE_ID, use }] : []
}

const joinGroup: Strategy<'join-group'> = async ({ account, evaluator }, source, rule) => {
  if (source.kind !== 'user' || source.placeholder) return []
  const groups = [...account.identities.values()].filter(
    (identity) => identity.kind === 'group' && !source.groupArns.includes(identity.arn),
  )
  return hopsTo(groups, rule, (group) => evaluator.can(source, { action: rule.action, resource: group.arn }))
}

const takeOver: Strategy<'take-over'> = async (context, source, rule) => {
  if (!(await worksSomewhere(context, source, rule.action))) return []
  return hopsTo(othersOfKind(context, source, rule.target), rule, async (target) =>
    allOf(
      [await context.evaluator.can(source, { action: rule.action, resource: target.arn })],
      rule.unknown ? [rule.unknown] : [],
    ),
  )
}

const editAndTakeOver: Strategy<'edit-and-take-over'> = async (context, source, rule) => {
  const { account, evaluator } = context
  if (!(await worksSomewhere(context, source, rule.edit))) return []
  const assumes = rule.takeOver === 'sts:AssumeRole'
  if (!assumes && !(await worksSomewhere(context, source, rule.takeOver))) return []

  const targets = othersOfKind(context, source, rule.target).filter(
    (target) => !isCapped(account, target) && (!assumes || admitsIdentities(target)),
  )
  const options = await Promise.all(
    targets.map(async (target): Promise<Option[]> => {
      const access = await evaluator.can(source, {
        action: rule.takeOver,
        resource: target.arn,
        trust: assumes ? target.trust : undefined,
      })
      if (!access.allowed) return []
      return Promise.all(
        editableObjects(account, target, rule.edits).map(async (resource) => ({
          decision: allOf([await evaluator.can(source, { action: rule.edit, resource }), access]),
          via: target.name,
        })),
      )
    }),
  )
  const use = anyOf(rule.id, options.flat())
  return use ? [{ target: ADMIN_NODE_ID, use }] : []
}

const passRole: Strategy<'pass-role'> = async (context, source, rule) => {
  const { account, evaluator } = context
  if (!(await worksSomewhere(context, source, 'iam:PassRole'))) return []
  const actions = allOf(await Promise.all(rule.actions.map((action) => evaluator.can(source, { action, resource: '*' }))))
  if (!actions.allowed) return []

  const targets = rolesOf(account).filter((role) => role.arn !== source.arn && !isProtectedRole(role))
  return hopsTo(targets, rule, async (role) => {
    const trust = await evaluator.trustsService(role, rule.service)
    if (!trust.allowed) return trust
    const pass = await evaluator.can(source, {
      action: 'iam:PassRole',
      resource: role.arn,
      context: { 'iam:PassedToService': rule.service },
    })
    const missingProfile = rule.needsInstanceProfile && !role.hasInstanceProfile
    return allOf([pass, actions, trust], missingProfile ? ['the role is added to an instance profile'] : [])
  })
}

export const STRATEGIES: { [S in Rule['strategy']]: Strategy<S> } = {
  'assume-role': assumeRole,
  'edit-self': editSelf,
  'join-group': joinGroup,
  'take-over': takeOver,
  'edit-and-take-over': editAndTakeOver,
  'pass-role': passRole,
}
