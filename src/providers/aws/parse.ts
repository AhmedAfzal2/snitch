import { validateIdentityPolicy, validateTrustPolicy, type ValidationError } from '@cloud-copilot/iam-policy'
import type { Diagnostic, JsonPath } from '../../core/model'
import { isAwsManaged, type AwsAccount, type AwsIdentity, type AwsPolicy, type PolicyDocument } from './account'
import { accountSchema, type AccountExport } from './schema'

export type ParseResult = { ok: true; account: AwsAccount } | { ok: false; diagnostics: Diagnostic[] }

const PLACEHOLDER_ACCOUNT = '123456789012'
const PLACEHOLDER_NAME = 'pasted-policy'
const ADMIN_POLICY = 'AdministratorAccess'

/** "Statement[0].Action" -> ['Statement', 0, 'Action'] */
function toJsonPath(path: string): JsonPath {
  return (path.match(/[^.[\]#]+/g) ?? []).map((part) => (/^\d+$/.test(part) ? Number(part) : part))
}

class AccountBuilder {
  readonly policies = new Map<string, AwsPolicy>()
  readonly identities = new Map<string, AwsIdentity>()
  readonly diagnostics: Diagnostic[] = []

  /**
   * Validates a document before it reaches the simulator, which rejects a whole
   * request if any single policy in it is malformed.
   */
  readPolicy(
    raw: unknown,
    info: Pick<AwsPolicy, 'key' | 'name' | 'kind' | 'path'>,
    validate: (document: unknown) => ValidationError[] = validateIdentityPolicy,
  ): AwsPolicy | undefined {
    const encoded = typeof raw === 'string'
    let document = raw
    if (encoded) {
      try {
        document = JSON.parse(raw.trimStart().startsWith('{') ? raw : decodeURIComponent(raw))
      } catch {
        this.reject(info, 'is not readable JSON', info.path)
        return undefined
      }
    }
    if (typeof document !== 'object' || document === null || Array.isArray(document)) {
      this.reject(info, 'has no policy document', info.path)
      return undefined
    }
    const errors = validate(document)
    for (const error of errors) {
      this.reject(info, error.message, encoded ? info.path : [...info.path, ...toJsonPath(error.path)])
    }
    if (errors.length > 0) return undefined
    return { ...info, document: document as PolicyDocument, encoded }
  }

  addPolicy(raw: unknown, info: Pick<AwsPolicy, 'key' | 'name' | 'kind' | 'path'>): string[] {
    const policy = this.readPolicy(raw, info)
    if (!policy) return []
    this.policies.set(policy.key, policy)
    return [policy.key]
  }

  addInline(
    ownerArn: string,
    list: { PolicyName: string; PolicyDocument?: unknown }[],
    path: JsonPath,
  ): string[] {
    return list.flatMap((inline, i) =>
      this.addPolicy(inline.PolicyDocument, {
        key: `${ownerArn}#${inline.PolicyName}`,
        name: inline.PolicyName,
        kind: 'inline',
        path: [...path, i, 'PolicyDocument'],
      }),
    )
  }

  warn(message: string, path: JsonPath) {
    this.diagnostics.push({ severity: 'warning', message, path })
  }

  private reject(info: { name: string }, reason: string, path: JsonPath) {
    this.diagnostics.push({
      severity: 'error',
      message: `Policy "${info.name}" was skipped, so results may be incomplete: ${reason}`,
      path,
    })
  }
}

export function parseAccount(json: unknown): ParseResult {
  const parsed = accountSchema.safeParse(json)
  if (!parsed.success) {
    const diagnostics = parsed.error.issues.map(
      (issue): Diagnostic => ({
        severity: 'error',
        message: `${issue.path.join('.')}: ${issue.message}`,
        path: issue.path.filter((part) => typeof part !== 'symbol'),
      }),
    )
    return { ok: false, diagnostics }
  }

  const data = parsed.data
  const builder = new AccountBuilder()
  const unreadable = readManagedPolicies(data, builder)

  const attached = (list: { PolicyName: string; PolicyArn: string }[], path: JsonPath) =>
    list.flatMap(({ PolicyArn, PolicyName }, i) => {
      if (builder.policies.has(PolicyArn)) return [PolicyArn]
      if (unreadable.has(PolicyArn)) return []
      if (isAwsManaged(PolicyArn) && PolicyArn.endsWith(`/${ADMIN_POLICY}`)) {
        // Its content is fixed and well known, so a trimmed export still works.
        builder.policies.set(PolicyArn, {
          key: PolicyArn,
          name: PolicyName,
          kind: 'managed',
          document: { Version: '2012-10-17', Statement: { Effect: 'Allow', Action: '*', Resource: '*' } },
          path: [...path, i],
          encoded: true,
        })
        return [PolicyArn]
      }
      builder.warn(`Managed policy "${PolicyName}" is attached here but missing from "Policies", so it was ignored.`, [...path, i])
      return []
    })

  const groupArns = new Map(data.GroupDetailList.map((group) => [group.GroupName, group.Arn]))
  const tagsOf = (tags: { Key: string; Value: string }[]) =>
    Object.fromEntries(tags.map((tag) => [tag.Key, tag.Value]))

  data.GroupDetailList.forEach((group, i) => {
    const path = ['GroupDetailList', i]
    builder.identities.set(group.Arn, {
      arn: group.Arn,
      name: group.GroupName,
      kind: 'group',
      policyKeys: [
        ...builder.addInline(group.Arn, group.GroupPolicyList, [...path, 'GroupPolicyList']),
        ...attached(group.AttachedManagedPolicies, [...path, 'AttachedManagedPolicies']),
      ],
      groupArns: [],
      tags: {},
      hasInstanceProfile: false,
      path,
    })
  })

  data.UserDetailList.forEach((user, i) => {
    const path = ['UserDetailList', i]
    builder.identities.set(user.Arn, {
      arn: user.Arn,
      name: user.UserName,
      kind: 'user',
      policyKeys: [
        ...builder.addInline(user.Arn, user.UserPolicyList, [...path, 'UserPolicyList']),
        ...attached(user.AttachedManagedPolicies, [...path, 'AttachedManagedPolicies']),
      ],
      groupArns: user.GroupList.flatMap((name, g) => {
        const arn = groupArns.get(name)
        if (!arn) builder.warn(`Group "${name}" is missing from "GroupDetailList".`, [...path, 'GroupList', g])
        return arn ?? []
      }),
      boundaryKey: user.PermissionsBoundary?.PermissionsBoundaryArn,
      tags: tagsOf(user.Tags),
      hasInstanceProfile: false,
      path,
    })
  })

  data.RoleDetailList.forEach((role, i) => {
    const path = ['RoleDetailList', i]
    builder.identities.set(role.Arn, {
      arn: role.Arn,
      name: role.RoleName,
      kind: 'role',
      policyKeys: [
        ...builder.addInline(role.Arn, role.RolePolicyList, [...path, 'RolePolicyList']),
        ...attached(role.AttachedManagedPolicies, [...path, 'AttachedManagedPolicies']),
      ],
      groupArns: [],
      boundaryKey: role.PermissionsBoundary?.PermissionsBoundaryArn,
      tags: tagsOf(role.Tags),
      trust: builder.readPolicy(
        role.AssumeRolePolicyDocument,
        {
          key: `${role.Arn}#trust`,
          name: `${role.RoleName} trust policy`,
          kind: 'trust',
          path: [...path, 'AssumeRolePolicyDocument'],
        },
        validateTrustPolicy,
      ),
      hasInstanceProfile: role.InstanceProfileList.length > 0,
      path,
    })
  })

  for (const identity of builder.identities.values()) {
    if (identity.boundaryKey && !builder.policies.has(identity.boundaryKey)) {
      builder.warn(
        `The permissions boundary of "${identity.name}" is missing or unreadable, so its results are marked conditional.`,
        [...identity.path, 'PermissionsBoundary'],
      )
    }
  }

  const accountId =
    [...builder.identities.keys()].map((arn) => arn.split(':')[4]).find((id) => /^\d{12}$/.test(id)) ??
    PLACEHOLDER_ACCOUNT
  const { identities, policies, diagnostics } = builder
  return { ok: true, account: { accountId, identities, policies, diagnostics } }
}

/** Returns the ARNs of policies that are present but could not be read. */
function readManagedPolicies(data: AccountExport, builder: AccountBuilder): Set<string> {
  const unreadable = new Set<string>()
  data.Policies.forEach((policy, i) => {
    const versions = policy.PolicyVersionList
    const active = versions.findIndex(
      (version) => version.IsDefaultVersion ?? version.VersionId === policy.DefaultVersionId,
    )
    const added = builder.addPolicy(versions[active]?.Document, {
      key: policy.Arn,
      name: policy.PolicyName,
      kind: 'managed',
      path: active < 0 ? ['Policies', i] : ['Policies', i, 'PolicyVersionList', active, 'Document'],
    })
    if (added.length === 0) unreadable.add(policy.Arn)
  })
  return unreadable
}

/** A lone policy has no owner, so it is attached to a stand-in user. */
export function parseSinglePolicy(json: unknown): ParseResult {
  const builder = new AccountBuilder()
  const key = `arn:aws:iam::${PLACEHOLDER_ACCOUNT}:policy/${PLACEHOLDER_NAME}`
  const policyKeys = builder.addPolicy(json, { key, name: PLACEHOLDER_NAME, kind: 'managed', path: [] })
  if (policyKeys.length === 0) return { ok: false, diagnostics: builder.diagnostics }

  const arn = `arn:aws:iam::${PLACEHOLDER_ACCOUNT}:user/${PLACEHOLDER_NAME}`
  builder.identities.set(arn, {
    arn,
    name: 'Holder of this policy',
    kind: 'user',
    policyKeys,
    groupArns: [],
    tags: {},
    hasInstanceProfile: false,
    path: [],
    placeholder: true,
  })
  builder.diagnostics.push({
    severity: 'info',
    message:
      'This is a single policy, so it is shown on a placeholder identity. Routes through roles and other users need the full account export.',
  })
  const { identities, policies, diagnostics } = builder
  return { ok: true, account: { accountId: PLACEHOLDER_ACCOUNT, identities, policies, diagnostics } }
}
