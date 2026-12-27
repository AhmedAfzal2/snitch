import { z } from 'zod'

/**
 * Shape of `aws iam get-account-authorization-details`. Only the fields we use
 * are described; unknown fields are ignored. Policy documents stay `unknown`
 * because iam-policy validates them properly.
 */
const document = z.unknown()

const inlinePolicy = z.object({ PolicyName: z.string(), PolicyDocument: document })
const attachedPolicy = z.object({ PolicyName: z.string(), PolicyArn: z.string() })
const tag = z.object({ Key: z.string(), Value: z.string() })
const boundary = z.object({ PermissionsBoundaryArn: z.string() })

const user = z.object({
  UserName: z.string(),
  Arn: z.string(),
  UserPolicyList: z.array(inlinePolicy).default([]),
  AttachedManagedPolicies: z.array(attachedPolicy).default([]),
  GroupList: z.array(z.string()).default([]),
  PermissionsBoundary: boundary.optional(),
  Tags: z.array(tag).default([]),
})

const group = z.object({
  GroupName: z.string(),
  Arn: z.string(),
  GroupPolicyList: z.array(inlinePolicy).default([]),
  AttachedManagedPolicies: z.array(attachedPolicy).default([]),
})

const role = z.object({
  RoleName: z.string(),
  Arn: z.string(),
  AssumeRolePolicyDocument: document,
  RolePolicyList: z.array(inlinePolicy).default([]),
  AttachedManagedPolicies: z.array(attachedPolicy).default([]),
  InstanceProfileList: z.array(z.unknown()).default([]),
  PermissionsBoundary: boundary.optional(),
  Tags: z.array(tag).default([]),
})

const managedPolicy = z.object({
  PolicyName: z.string(),
  Arn: z.string(),
  DefaultVersionId: z.string().optional(),
  PolicyVersionList: z
    .array(
      z.object({
        VersionId: z.string().optional(),
        IsDefaultVersion: z.boolean().optional(),
        Document: document,
      }),
    )
    .default([]),
})

export const accountSchema = z.object({
  UserDetailList: z.array(user).default([]),
  GroupDetailList: z.array(group).default([]),
  RoleDetailList: z.array(role).default([]),
  Policies: z.array(managedPolicy).default([]),
})

export type AccountExport = z.infer<typeof accountSchema>

const isObject = (json: unknown): json is Record<string, unknown> =>
  typeof json === 'object' && json !== null && !Array.isArray(json)

export const isAccountExport = (json: unknown): boolean =>
  isObject(json) && Object.keys(accountSchema.shape).some((name) => name in json)

export const isPolicyDocument = (json: unknown): json is Record<string, unknown> =>
  isObject(json) && 'Statement' in json
