import { findNodeAtLocation, parseTree } from 'jsonc-parser'
import { describe, expect, it } from 'vitest'
import { registry } from '..'
import { openText } from '../../core/analyzeText'
import { SAMPLES } from '../../samples'
import { ADMIN, allow, analyze, arn, deny, exportOf, managed, open, policy, role, titles, trust, trustAccount, user } from './testing'

const sample = (name: string) => SAMPLES.find((item) => item.id === name)!.load()
const errorsOf = (text: string) => {
  const result = openText(text, registry)
  return result.ok ? [] : result.diagnostics
}

describe('samples', () => {
  it('enterprise hides one eight-step chain', async () => {
    const { findings } = await open(await sample('enterprise')).analyze()
    const chain = ['casey-contractor', 'ContractorPortalRole', 'ReportingJobRole', 'svc-dashboard-sync', 'DataLakeReaderRole', 'ci-schema-migrations', 'PartnerSyncRole', 'TagComplianceRole', 'Account admin']
    // Every identity along the chain is a finding of its own; nothing else reaches admin.
    const suffixes = chain.slice(0, -1).map((_, i) => `critical: ${chain.slice(i).join(' → ')}`).reverse()
    expect(titles(findings)).toEqual([...suffixes, 'high: DataLakeReaderRole → ci-docs-site', 'high: DataLakeReaderRole → ci-unit-tests'])
  })

  it.each([
    ['company', [
      'critical: dev-dana → LambdaAdminRole → Account admin',
      'medium: helpdesk-hana → analyst-ana',
      'low: intern-ivan → StagingRole',
      'low: StagingRole → ReleaseRole',
    ]],
    ['safe', []],
    ['blocked-by-deny', []],
    ['assume-role', ['critical: alice → DeployRole → Account admin']],
    ['lambda-passrole', ['critical: dev-dana → LambdaAdmin → Account admin', 'high: dev-dana → LambdaLogs']],
    ['multi-hop', [
      'critical: PipelineRole → Account admin',
      'critical: BuildRole → PipelineRole → Account admin',
      'critical: intern-ivan → BuildRole → PipelineRole → Account admin',
    ]],
    ['single-policy', ['critical: Holder of this policy → Account admin']],
  ])('%s', async (name, expected) => {
    expect(titles((await open(await sample(name)).analyze()).findings)).toEqual(expected)
  })

  it('points every piece of evidence at real JSON', async () => {
    const text = await sample('company')
    const tree = parseTree(text)!
    const { edges } = await open(text).analyze()
    const refs = edges.flatMap((edge) => edge.evidence)
    expect(refs.length).toBeGreaterThan(10)
    for (const ref of refs) expect(findNodeAtLocation(tree, ref.path)?.type, ref.label).toBe('object')
    for (const edge of edges.filter((item) => item.kind === 'escalates')) expect(edge.evidence, edge.id).not.toEqual([])
  })
})

describe('paths', () => {
  it('handles cycles', async () => {
    const hop = (name: string, from: string, to: string) => role(name, trust({ AWS: arn(`role/${from}`) }), policy(allow('sts:AssumeRole', arn(`role/${to}`))))
    const { findings } = await analyze({ roles: [hop('A', 'B', 'B'), hop('B', 'A', 'A')] })
    expect(titles(findings)).toEqual(['low: A → B', 'low: B → A'])
  })
  it('counts steps without the admin marker', async () => {
    const { findings } = await open(await sample('multi-hop')).analyze()
    expect(findings.map((finding) => finding.summary)).toEqual([
      'PipelineRole can become an administrator in 1 step.',
      'BuildRole can become an administrator in 2 steps.',
      'intern-ivan can become an administrator in 3 steps.',
    ])
  })
  it('downgrades a route with one conditional hop', async () => {
    const { findings } = await analyze({
      users: [user('alice', policy(allow('sts:AssumeRole')))],
      roles: [role('R', trust({ AWS: arn('root') }, { Condition: { Bool: { 'aws:MultiFactorAuthPresent': 'true' } } }), ADMIN)],
    })
    expect(titles(findings)).toEqual(['medium: alice → R → Account admin'])
  })
})

describe('input', () => {
  it('locates syntax errors', () => {
    expect(errorsOf('{"a": }')[0]).toMatchObject({ severity: 'error', range: { from: 6 } })
  })
  it.each(['', '[]', '42', '{"foo": 1}'])('rejects %j', (text) => expect(errorsOf(text).length).toBeGreaterThan(0))
  it('reports wrong field types with their location', () => {
    expect(errorsOf('{"UserDetailList": [{"UserName": 5, "Arn": "x"}]}')[0].path).toEqual(['UserDetailList', 0, 'UserName'])
  })
  it('skips an invalid policy but keeps the rest', async () => {
    const broken = policy({ Effect: 'allow', Action: 's3:*', Resource: '*' })
    const { diagnostics, findings } = await analyze({ users: [user('bad', broken), user('alice', policy(allow('iam:PutUserPolicy')))] })
    expect(diagnostics[0].path).toEqual(['UserDetailList', 0, 'UserPolicyList', 0, 'PolicyDocument', 'Statement', 0, 'Effect'])
    expect(titles(findings)).toEqual(['critical: alice → Account admin'])
  })
  it('reads URL-encoded documents', async () => {
    const encoded = encodeURIComponent(JSON.stringify(ADMIN)) as unknown as Record<string, unknown>
    const { nodes } = await analyze({ users: [user('alice', encoded)] })
    expect(nodes.find((node) => node.label === 'alice')?.admin).toBe('certain')
  })
  it('warns about missing managed policies', async () => {
    const { diagnostics } = await analyze({ users: [user('alice', undefined, { attached: [arn('policy/gone')] })] })
    expect(diagnostics[0]).toMatchObject({ severity: 'warning', message: expect.stringContaining('gone') })
  })
  it('uses only the default policy version', async () => {
    const versions = { ...managed('p', ADMIN), DefaultVersionId: 'v2', PolicyVersionList: [
      { VersionId: 'v1', IsDefaultVersion: false, Document: ADMIN },
      { VersionId: 'v2', IsDefaultVersion: true, Document: policy(allow('s3:ListAllMyBuckets')) },
    ] }
    const { nodes } = await analyze({ users: [user('alice', undefined, { attached: [arn('policy/p')] })], policies: [versions] })
    expect(nodes.find((node) => node.label === 'alice')?.admin).toBeUndefined()
  })
})

describe('access', () => {
  const access = async (document: Record<string, unknown>) =>
    (await analyze({ users: [user('alice', document)] })).edges.filter((edge) => edge.kind === 'access')

  it('removes denied actions', async () => {
    const [edge] = await access(policy(allow(['s3:GetObject', 's3:PutObject'], 'arn:aws:s3:::b/*'), deny('s3:PutObject')))
    expect(edge).toMatchObject({ target: 'resource:arn:aws:s3:::b/*', label: 'Read', items: ['s3:GetObject'] })
  })
  it('ignores actions that cannot apply to the resource', async () => {
    expect(await access(policy(allow('s3:GetObject', 'arn:aws:s3:::b')))).toEqual([])
  })
  it('groups broad grants by service', async () => {
    const edges = await access(policy(allow(['s3:GetObject', 'sqs:SendMessage'])))
    expect(edges.map((edge) => edge.target).sort()).toEqual(['resource:All s3', 'resource:All sqs'])
  })
  it('marks foreign resources as conditional', async () => {
    const [edge] = await access(policy(allow('sqs:SendMessage', 'arn:aws:sqs:us-east-1:999999999999:q')))
    expect(edge).toMatchObject({ certainty: 'conditional' })
  })
})

describe('query', () => {
  const session = open(exportOf({
    users: [user('alice', policy(allow('s3:GetObject', 'arn:aws:s3:::b/*'))), user('bob'), user('root', ADMIN)],
    roles: [role('R', trustAccount)],
  }))
  const names = async (action: string, resource: string) => {
    const result = await session.query({ action, resource })
    return result.ok ? result.grants.map((grant) => grant.principalId.split('/').at(-1)) : result.error
  }
  it('lists who is allowed', async () => expect(await names('s3:GetObject', 'arn:aws:s3:::b/file')).toEqual(['alice', 'root']))
  it('uses trust policies for AssumeRole', async () => expect(await names('sts:AssumeRole', arn('role/R'))).toEqual(['root']))
  it('explains bad questions', async () => {
    expect(await names('s3:Nope', '*')).toContain('not a known AWS action')
    expect(await names('s3:ListAllMyBuckets', 'arn:aws:s3:::b')).toContain('Use *')
    expect(await names('sts:AssumeRole', '*')).toContain('full ARN')
  })
})
