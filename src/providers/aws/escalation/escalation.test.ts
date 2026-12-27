import { describe, expect, it } from 'vitest'
import { ADMIN, allow, analyze, arn, deny, escalations, group, managed, policy, role, trust, trustAccount, trustService, user, type TestAccount } from '../testing'
import metadata from './metadata.json'
import { RULES } from './rules'

const techniques = async (account: TestAccount) => escalations(await analyze(account))
const mfa = { Condition: { Bool: { 'aws:MultiFactorAuthPresent': 'true' } } }

describe('rule table', () => {
  it('has unique ids and a description for each', () => {
    expect(new Set(RULES.map((rule) => rule.id)).size).toBe(RULES.length)
    for (const rule of RULES) expect(metadata).toHaveProperty(rule.id)
  })
})

/** Who holds the permissions, and what must be found. */
interface Case {
  id: string
  actions: string[]
  edge: string
  conditional?: boolean
  account: (document: Record<string, unknown>) => TestAccount
}
const alice = (document: Record<string, unknown>) => user('alice', document)
const withUser = (document: Record<string, unknown>): TestAccount => ({ users: [alice(document), user('bob')] })
const assumable = (document: Record<string, unknown>): TestAccount => ({ users: [alice(document)], roles: [role('R', trustAccount, undefined, { attached: [arn('policy/p')] })], policies: [managed('p', policy(allow('s3:ListAllMyBuckets')))] })
const closedRole = (document: Record<string, unknown>): TestAccount => ({ ...assumable(document), roles: [role('R', trustService('ec2'), undefined, { attached: [arn('policy/p')] })] })
const asRole = (document: Record<string, unknown>): TestAccount => ({ roles: [role('R', trustService('ec2'), document)] })
const viaGroup = (document: Record<string, unknown>): TestAccount => ({ users: [user('alice', undefined, { groups: ['g'] })], groups: [group('g', document)] })
const service = (name: string) => (document: Record<string, unknown>): TestAccount => ({ users: [alice(document)], roles: [role('R', trustService(name), undefined, { profile: true })] })

const CASES: Case[] = [
  { id: 'sts-001', actions: ['sts:AssumeRole'], edge: 'alice -> R', account: assumable },
  { id: 'iam-001', actions: ['iam:CreatePolicyVersion'], edge: 'alice -> admin', account: (d) => ({ users: [user('alice', undefined, { attached: [arn('policy/p')] })], policies: [managed('p', d)] }) },
  { id: 'iam-002', actions: ['iam:CreateAccessKey'], edge: 'alice -> bob', account: withUser },
  { id: 'iam-004', actions: ['iam:CreateLoginProfile'], edge: 'alice -> bob', conditional: true, account: withUser },
  { id: 'iam-005', actions: ['iam:PutRolePolicy'], edge: 'R -> admin', account: asRole },
  { id: 'iam-006', actions: ['iam:UpdateLoginProfile'], edge: 'alice -> bob', conditional: true, account: withUser },
  { id: 'iam-007', actions: ['iam:PutUserPolicy'], edge: 'alice -> admin', account: withUser },
  { id: 'iam-008', actions: ['iam:AttachUserPolicy'], edge: 'alice -> admin', account: withUser },
  { id: 'iam-009', actions: ['iam:AttachRolePolicy'], edge: 'R -> admin', account: asRole },
  { id: 'iam-010', actions: ['iam:AttachGroupPolicy'], edge: 'alice -> admin', account: viaGroup },
  { id: 'iam-011', actions: ['iam:PutGroupPolicy'], edge: 'alice -> admin', account: viaGroup },
  { id: 'iam-012', actions: ['iam:UpdateAssumeRolePolicy'], edge: 'alice -> R', account: closedRole },
  { id: 'iam-013', actions: ['iam:AddUserToGroup'], edge: 'alice -> g', account: (d) => ({ users: [alice(d)], groups: [group('g')] }) },
  { id: 'iam-014', actions: ['iam:AttachRolePolicy', 'sts:AssumeRole'], edge: 'alice -> admin', account: assumable },
  { id: 'iam-015', actions: ['iam:AttachUserPolicy', 'iam:CreateAccessKey'], edge: 'alice -> admin', account: withUser },
  { id: 'iam-016', actions: ['iam:CreatePolicyVersion', 'sts:AssumeRole'], edge: 'alice -> admin', account: assumable },
  { id: 'iam-017', actions: ['iam:PutRolePolicy', 'sts:AssumeRole'], edge: 'alice -> admin', account: assumable },
  { id: 'iam-018', actions: ['iam:PutUserPolicy', 'iam:CreateAccessKey'], edge: 'alice -> admin', account: withUser },
  { id: 'iam-019', actions: ['iam:AttachRolePolicy', 'iam:UpdateAssumeRolePolicy'], edge: 'alice -> admin', account: closedRole },
  { id: 'iam-020', actions: ['iam:CreatePolicyVersion', 'iam:UpdateAssumeRolePolicy'], edge: 'alice -> admin', account: closedRole },
  { id: 'iam-021', actions: ['iam:PutRolePolicy', 'iam:UpdateAssumeRolePolicy'], edge: 'alice -> admin', account: closedRole },
  ...RULES.flatMap((rule): Case[] =>
    rule.strategy === 'pass-role'
      ? [{ id: rule.id, actions: ['iam:PassRole', ...rule.actions], edge: 'alice -> R', account: service(rule.service.split('.')[0]) }]
      : [],
  ),
]

it('covers every rule', () => {
  expect(CASES.map((item) => item.id).sort()).toEqual(RULES.map((rule) => rule.id).sort())
})

describe.each(CASES)('$id', ({ id, actions, edge, conditional, account }) => {
  const find = async (document: Record<string, unknown>) =>
    ((await techniques(account(document)))[edge] ?? []).filter((use) => use.replace('?', '') === id)

  it('is found', async () => {
    expect(await find(policy(allow(actions)))).toEqual([id + (conditional ? '?' : '')])
  })
  it.each(actions)('needs %s', async (action) => {
    const rest = actions.filter((other) => other !== action)
    expect(await find(policy(allow([...rest, 's3:ListAllMyBuckets'])))).toEqual([])
  })
  it.each(actions)('is stopped by denying %s', async (action) => {
    expect(await find(policy(allow(actions), deny(action)))).toEqual([])
  })
  it('is conditional when it needs MFA', async () => {
    expect(await find(policy(allow(actions, '*', mfa)))).toEqual([`${id}?`])
  })
})

describe('trust and boundaries', () => {
  it('needs the role to trust the caller', async () => {
    const roles = [role('R', trust({ AWS: arn('user/bob') }), ADMIN)]
    expect(await techniques({ users: [user('alice', policy(allow('sts:AssumeRole'))), user('bob')], roles })).toEqual({ 'bob -> R': ['sts-001'] })
  })
  it('needs caller permission when only the account is trusted', async () => {
    expect(await techniques({ users: [user('alice')], roles: [role('R', trustAccount, ADMIN)] })).toEqual({})
  })
  it('needs the role to trust the service', async () => {
    const users = [user('alice', policy(allow(['iam:PassRole', 'lambda:*'])))]
    expect(await techniques({ users, roles: [role('R', trustService('ec2'), ADMIN)] })).toEqual({})
  })
  it('respects iam:PassedToService', async () => {
    const pass = (name: string) => allow('iam:PassRole', '*', { Condition: { StringEquals: { 'iam:PassedToService': `${name}.amazonaws.com` } } })
    const roles = [role('R', trustService('lambda'), ADMIN)]
    const run = (name: string) => techniques({ users: [user('alice', policy(allow('lambda:*'), pass(name)))], roles })
    expect(await run('ec2')).toEqual({})
    expect(await run('lambda')).toEqual({ 'alice -> R': ['lambda-001', 'lambda-002', 'lambda-006'] })
  })
  it('respects the resource of iam:PassRole', async () => {
    const users = [user('alice', policy(allow('lambda:*'), allow('iam:PassRole', arn('role/other'))))]
    expect(await techniques({ users, roles: [role('R', trustService('lambda'), ADMIN)] })).toEqual({})
  })
  it('needs every resource type of a multi-resource action', async () => {
    const users = [user('alice', policy(allow('iam:PassRole'), allow('ec2:RunInstances', `arn:aws:ec2:*:*:volume/*`)))]
    expect(await techniques({ users, roles: [role('R', trustService('ec2'), ADMIN, { profile: true })] })).toEqual({})
  })
  it('flags EC2 roles without an instance profile as conditional', async () => {
    const users = [user('alice', policy(allow(['iam:PassRole', 'ec2:RunInstances'])))]
    expect(await techniques({ users, roles: [role('R', trustService('ec2'), ADMIN)] })).toEqual({ 'alice -> R': ['ec2-001?'] })
  })
  it('is stopped by a boundary that lacks the action', async () => {
    const users = [user('alice', policy(allow('iam:PutUserPolicy')), { boundary: arn('policy/b') })]
    expect(await techniques({ users, policies: [managed('b', policy(allow('s3:*')))] })).toEqual({})
  })
  it('does not call a capped identity an admin', async () => {
    const users = [user('alice', policy(allow('iam:PutUserPolicy')), { boundary: arn('policy/b') })]
    const result = await analyze({ users, policies: [managed('b', policy(allow(['iam:*', 's3:*'])))] })
    expect(escalations(result)).toEqual({ 'alice -> alice': ['iam-007'] })
    expect(result.findings[0]).toMatchObject({ severity: 'high', title: 'alice can widen its own permissions' })
  })
  it('ignores service-linked roles', async () => {
    const linked = { ...role('L', trustService('ecs'), ADMIN), Arn: arn('role/aws-service-role/ecs.amazonaws.com/L') }
    expect(await techniques({ users: [user('alice', policy(allow('iam:UpdateAssumeRolePolicy')))], roles: [linked] })).toEqual({})
  })
  it('limits self-service policies that use ${aws:username}', async () => {
    const own = policy(allow('iam:*', arn('user/${aws:username}')))
    const result = await techniques({ users: [user('alice', own), user('bob')] })
    expect(Object.keys(result)).toEqual(['alice -> admin'])
  })
})

describe('admin detection', () => {
  const isAdmin = async (document: Record<string, unknown>, options = {}, policies: Record<string, unknown>[] = []) =>
    (await analyze({ users: [user('alice', document, options)], policies })).nodes.find((node) => node.label === 'alice')?.admin

  it('accepts * on *', async () => expect(await isAdmin(ADMIN)).toBe('certain'))
  it('survives an unrelated deny', async () => expect(await isAdmin(policy(allow('*'), deny('s3:DeleteBucket')))).toBe('certain'))
  it('rejects a deny of IAM', async () => expect(await isAdmin(policy(allow('*'), deny('iam:*')))).toBeUndefined())
  it('marks MFA-only admins as conditional', async () => expect(await isAdmin(policy(allow('*', '*', mfa)))).toBe('conditional'))
  it('rejects a capped admin', async () =>
    expect(await isAdmin(ADMIN, { boundary: arn('policy/b') }, [managed('b', policy(allow('s3:*')))])).toBeUndefined())
  it('recognizes AdministratorAccess even when its document is missing', async () =>
    expect(await isAdmin(policy(allow('s3:*')), { attached: ['arn:aws:iam::aws:policy/AdministratorAccess'] })).toBe('certain'))
})
