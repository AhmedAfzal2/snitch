/**
 * Escalation techniques, one row each. Ids match https://pathfinding.cloud, and
 * their descriptions come from metadata.json (run `npm run vendor:techniques`
 * after adding an id).
 *
 * Omitted on purpose: iam-003 (CreateAccessKey + DeleteAccessKey), because
 * iam-002 already reports everyone who holds CreateAccessKey.
 */

/** Something whose permissions can be edited. */
export type Editable = 'policy' | 'user' | 'role' | 'group'

export type Rule = { id: string } & (
  | { strategy: 'assume-role' }
  /** Edit your own permissions. */
  | { strategy: 'edit-self'; action: string; edits: Editable }
  | { strategy: 'join-group'; action: string }
  /** Obtain another identity's credentials. `unknown` is what the export cannot tell us. */
  | { strategy: 'take-over'; action: string; target: 'user' | 'role'; unknown?: string }
  /** Raise another identity's permissions, then obtain its credentials. */
  | { strategy: 'edit-and-take-over'; edit: string; edits: Editable; takeOver: string; target: 'user' | 'role' }
  /** Hand a role to a compute service and run code there. */
  | { strategy: 'pass-role'; service: string; actions: string[]; needsInstanceProfile?: boolean }
)

const passRole = (id: string, service: string, ...actions: string[]): Rule => ({
  id,
  strategy: 'pass-role',
  service: `${service}.amazonaws.com`,
  actions,
})

export const RULES: Rule[] = [
  { id: 'sts-001', strategy: 'assume-role' },

  { id: 'iam-001', strategy: 'edit-self', action: 'iam:CreatePolicyVersion', edits: 'policy' },
  { id: 'iam-005', strategy: 'edit-self', action: 'iam:PutRolePolicy', edits: 'role' },
  { id: 'iam-007', strategy: 'edit-self', action: 'iam:PutUserPolicy', edits: 'user' },
  { id: 'iam-008', strategy: 'edit-self', action: 'iam:AttachUserPolicy', edits: 'user' },
  { id: 'iam-009', strategy: 'edit-self', action: 'iam:AttachRolePolicy', edits: 'role' },
  { id: 'iam-010', strategy: 'edit-self', action: 'iam:AttachGroupPolicy', edits: 'group' },
  { id: 'iam-011', strategy: 'edit-self', action: 'iam:PutGroupPolicy', edits: 'group' },
  { id: 'iam-013', strategy: 'join-group', action: 'iam:AddUserToGroup' },

  { id: 'iam-002', strategy: 'take-over', action: 'iam:CreateAccessKey', target: 'user' },
  { id: 'iam-004', strategy: 'take-over', action: 'iam:CreateLoginProfile', target: 'user', unknown: 'the user has no console password yet' },
  { id: 'iam-006', strategy: 'take-over', action: 'iam:UpdateLoginProfile', target: 'user', unknown: 'the user already has a console password' },
  { id: 'iam-012', strategy: 'take-over', action: 'iam:UpdateAssumeRolePolicy', target: 'role' },

  { id: 'iam-014', strategy: 'edit-and-take-over', edit: 'iam:AttachRolePolicy', edits: 'role', takeOver: 'sts:AssumeRole', target: 'role' },
  { id: 'iam-015', strategy: 'edit-and-take-over', edit: 'iam:AttachUserPolicy', edits: 'user', takeOver: 'iam:CreateAccessKey', target: 'user' },
  { id: 'iam-016', strategy: 'edit-and-take-over', edit: 'iam:CreatePolicyVersion', edits: 'policy', takeOver: 'sts:AssumeRole', target: 'role' },
  { id: 'iam-017', strategy: 'edit-and-take-over', edit: 'iam:PutRolePolicy', edits: 'role', takeOver: 'sts:AssumeRole', target: 'role' },
  { id: 'iam-018', strategy: 'edit-and-take-over', edit: 'iam:PutUserPolicy', edits: 'user', takeOver: 'iam:CreateAccessKey', target: 'user' },
  { id: 'iam-019', strategy: 'edit-and-take-over', edit: 'iam:AttachRolePolicy', edits: 'role', takeOver: 'iam:UpdateAssumeRolePolicy', target: 'role' },
  { id: 'iam-020', strategy: 'edit-and-take-over', edit: 'iam:CreatePolicyVersion', edits: 'policy', takeOver: 'iam:UpdateAssumeRolePolicy', target: 'role' },
  { id: 'iam-021', strategy: 'edit-and-take-over', edit: 'iam:PutRolePolicy', edits: 'role', takeOver: 'iam:UpdateAssumeRolePolicy', target: 'role' },

  passRole('lambda-001', 'lambda', 'lambda:CreateFunction', 'lambda:InvokeFunction'),
  passRole('lambda-002', 'lambda', 'lambda:CreateFunction', 'lambda:CreateEventSourceMapping'),
  passRole('lambda-006', 'lambda', 'lambda:CreateFunction', 'lambda:AddPermission'),
  { ...passRole('ec2-001', 'ec2', 'ec2:RunInstances'), needsInstanceProfile: true } as Rule,
  { ...passRole('ec2-003', 'ec2', 'ec2:RequestSpotInstances'), needsInstanceProfile: true } as Rule,
  passRole('ecs-004', 'ecs-tasks', 'ecs:RegisterTaskDefinition', 'ecs:RunTask'),
  passRole('cloudformation-001', 'cloudformation', 'cloudformation:CreateStack'),
  passRole('glue-001', 'glue', 'glue:CreateDevEndpoint'),
  passRole('glue-003', 'glue', 'glue:CreateJob', 'glue:StartJobRun'),
  passRole('codebuild-001', 'codebuild', 'codebuild:CreateProject', 'codebuild:StartBuild'),
  passRole('sagemaker-001', 'sagemaker', 'sagemaker:CreateNotebookInstance'),
  passRole('sagemaker-002', 'sagemaker', 'sagemaker:CreateTrainingJob'),
  passRole('sagemaker-003', 'sagemaker', 'sagemaker:CreateProcessingJob'),
]
