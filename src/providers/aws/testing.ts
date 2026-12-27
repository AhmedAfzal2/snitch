/** Compact builders for test accounts. */
import { openText } from '../../core/analyzeText'
import type { AnalysisResult, Finding } from '../../core/model'
import type { AnalysisSession } from '../../core/provider'
import { registry } from '..'

export const ACCOUNT = '123456789012'
export const arn = (path: string) => `arn:aws:iam::${ACCOUNT}:${path}`

type Json = Record<string, unknown>

export const policy = (...Statement: Json[]): Json => ({ Version: '2012-10-17', Statement })
export const allow = (Action: string | string[], Resource: string | string[] = '*', extra: Json = {}): Json => ({ Effect: 'Allow', Action, Resource, ...extra })
export const deny = (Action: string | string[], Resource: string | string[] = '*', extra: Json = {}): Json => ({ Effect: 'Deny', Action, Resource, ...extra })
export const trust = (Principal: unknown, extra: Json = {}): Json => policy({ Effect: 'Allow', Principal, Action: 'sts:AssumeRole', ...extra })
export const trustService = (service: string) => trust({ Service: `${service}.amazonaws.com` })
export const trustAccount = trust({ AWS: arn('root') })
export const ADMIN = policy(allow('*'))

const inline = (document?: Json) => (document ? [{ PolicyName: 'inline', PolicyDocument: document }] : [])
const attached = (arns: string[] = []) => arns.map((PolicyArn) => ({ PolicyName: PolicyArn.split('/').at(-1), PolicyArn }))

interface Options {
  attached?: string[]
  groups?: string[]
  boundary?: string
  profile?: boolean
}
const boundary = (options: Options) => (options.boundary ? { PermissionsBoundary: { PermissionsBoundaryArn: options.boundary } } : {})

export const user = (name: string, document?: Json, options: Options = {}): Json => ({
  UserName: name, Arn: arn(`user/${name}`), UserPolicyList: inline(document), GroupList: options.groups ?? [],
  AttachedManagedPolicies: attached(options.attached), ...boundary(options),
})
export const group = (name: string, document?: Json, options: Options = {}): Json => ({
  GroupName: name, Arn: arn(`group/${name}`), GroupPolicyList: inline(document), AttachedManagedPolicies: attached(options.attached),
})
export const role = (name: string, assume: Json, document?: Json, options: Options = {}): Json => ({
  RoleName: name, Arn: arn(`role/${name}`), AssumeRolePolicyDocument: assume, RolePolicyList: inline(document),
  AttachedManagedPolicies: attached(options.attached), InstanceProfileList: options.profile ? [{}] : [], ...boundary(options),
})
export const managed = (name: string, Document: Json): Json => ({
  PolicyName: name, Arn: arn(`policy/${name}`), DefaultVersionId: 'v1', PolicyVersionList: [{ VersionId: 'v1', IsDefaultVersion: true, Document }],
})

export interface TestAccount {
  users?: Json[]
  groups?: Json[]
  roles?: Json[]
  policies?: Json[]
}
export const exportOf = ({ users = [], groups = [], roles = [], policies = [] }: TestAccount): Json => ({
  UserDetailList: users, GroupDetailList: groups, RoleDetailList: roles, Policies: policies,
})

export function open(json: unknown): AnalysisSession {
  const result = openText(typeof json === 'string' ? json : JSON.stringify(json), registry)
  if (!result.ok) throw new Error(result.diagnostics.map((item) => item.message).join('\n'))
  return result.session
}
export const analyze = (account: TestAccount): Promise<AnalysisResult> => open(exportOf(account)).analyze()

/** "alice -> admin: iam-007, iam-008?" where ? marks conditional techniques. */
export const escalations = (result: AnalysisResult) =>
  Object.fromEntries(
    result.edges
      .filter((edge) => edge.kind === 'escalates')
      .map((edge) => [
        [edge.source, edge.target].map((id) => id.split('/').at(-1)).join(' -> '),
        edge.techniques!.map((use) => use.techniqueId + (use.certainty === 'conditional' ? '?' : '')).sort(),
      ]),
  )
export const titles = (findings: Finding[]) => findings.map((finding) => `${finding.severity}: ${finding.title}`)
