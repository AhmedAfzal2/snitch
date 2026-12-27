import { iamActionDetails, iamActionExists, iamServiceExists } from '@cloud-copilot/iam-data'
import { runSimulation, type Simulation } from '@cloud-copilot/iam-simulate'
import type { Certainty, SourceRef } from '../../core/model'
import { effectivePolicies, statementRef, type AwsAccount, type AwsIdentity, type AwsPolicy } from './account'

export interface Decision {
  allowed: false | Certainty
  conditions: string[]
  evidence: SourceRef[]
  /** Set when the request itself was impossible, e.g. a wrong resource type. */
  error?: string
}

export interface EvaluationRequest {
  action: string
  resource: string
  /** Trust policy of the role being assumed. */
  trust?: AwsPolicy
  /** Request facts we know, such as iam:PassedToService. */
  context?: Record<string, string>
}

type SimulationResult = Awaited<ReturnType<typeof runSimulation>>
type Analysis = Extract<SimulationResult, { resultType: 'single' }>['result']['analysis']
type ConditionExpression = NonNullable<Analysis['conditions']>
type StatementAnalysis = NonNullable<Analysis['identityAnalysis']>['allowStatements'][number]

const DENIED: Decision = { allowed: false, conditions: [], evidence: [] }

const ALLOW_ALL: Simulation['identityPolicies'] = [
  { name: 'allow-all', policy: { Version: '2012-10-17', Statement: { Effect: 'Allow', Action: '*', Resource: '*' } } },
]

/** The only place that talks to iam-simulate. */
export class Evaluator {
  private readonly account: AwsAccount
  private readonly cache = new Map<string, Promise<Decision>>()
  private readonly applicability = new Map<string, Promise<boolean>>()
  private readonly policyInputs = new Map<string, { list: AwsPolicy[]; input: Simulation['identityPolicies'] }>()

  constructor(account: AwsAccount) {
    this.account = account
  }

  /** Can this identity perform the action on the resource? */
  can(identity: AwsIdentity, request: EvaluationRequest): Promise<Decision> {
    const key = [identity.arn, request.action, request.resource, request.trust?.key, JSON.stringify(request.context)].join('|')
    let decision = this.cache.get(key)
    if (!decision) {
      decision = this.evaluate(identity, request)
      this.cache.set(key, decision)
    }
    return decision
  }

  /** Does this role's trust policy let an AWS service use the role? */
  async trustsService(role: AwsIdentity, service: string): Promise<Decision> {
    if (!role.trust) return DENIED
    const result = await this.simulate({
      principal: service,
      action: 'sts:AssumeRole',
      resource: role.arn,
      trust: role.trust,
      identityPolicies: [],
      context: {},
      known: [],
    })
    return this.toDecision(result, 'sts:AssumeRole', [role.trust])
  }

  /** Can this action target this resource at all? The answer is the same for everyone. */
  applies(action: string, resource: string): Promise<boolean> {
    const key = `${action}|${resource}`
    let answer = this.applicability.get(key)
    if (!answer) {
      answer = this.simulate({
        principal: `arn:aws:iam::${this.account.accountId}:user/snitch-probe`,
        action,
        resource,
        identityPolicies: ALLOW_ALL,
        context: {},
        known: [],
      }).then((result) => result.resultType !== 'error' && result.overallResult === 'Allowed')
      this.applicability.set(key, answer)
    }
    return answer
  }

  private policiesOf(identity: AwsIdentity) {
    let entry = this.policyInputs.get(identity.arn)
    if (!entry) {
      const list = effectivePolicies(this.account, identity)
      entry = { list, input: list.map((policy) => ({ name: policy.key, policy: policy.document })) }
      this.policyInputs.set(identity.arn, entry)
    }
    return entry
  }

  private async evaluate(identity: AwsIdentity, request: EvaluationRequest): Promise<Decision> {
    const { list, input } = this.policiesOf(identity)
    const boundary = identity.boundaryKey ? this.account.policies.get(identity.boundaryKey) : undefined
    const context: Record<string, string> = {
      'aws:PrincipalArn': identity.arn,
      'aws:PrincipalAccount': this.account.accountId,
      ...(identity.kind === 'user' && !identity.placeholder && { 'aws:username': identity.name }),
      ...Object.fromEntries(Object.entries(identity.tags).map(([tag, value]) => [`aws:PrincipalTag/${tag}`, value])),
      ...request.context,
    }
    const result = await this.simulate({
      principal: identity.arn,
      action: request.action,
      resource: request.resource,
      trust: request.trust,
      identityPolicies: input,
      boundary,
      context,
      // Everything else in a condition is unknown and yields "conditional".
      known: identity.placeholder ? Object.keys(request.context ?? {}) : [...Object.keys(context), 'aws:username'],
    })
    const sources = [...list, ...(boundary ? [boundary] : []), ...(request.trust ? [request.trust] : [])]
    const decision = await this.toDecision(result, request.action, sources)
    if (!decision.allowed) return decision

    const extra: string[] = []
    if (identity.boundaryKey && !boundary) extra.push('the permissions boundary, which is missing from the input, allows it')
    const owner = foreignOwner(this.account, request.resource)
    if (owner) extra.push(`account ${owner} also grants access`)
    return extra.length > 0
      ? { ...decision, allowed: 'conditional', conditions: [...decision.conditions, ...extra] }
      : decision
  }

  private simulate(options: {
    principal: string
    action: string
    resource: string
    trust?: AwsPolicy
    identityPolicies: Simulation['identityPolicies']
    boundary?: AwsPolicy
    context: Record<string, string>
    known: string[]
  }): Promise<SimulationResult> {
    return runSimulation(
      {
        request: {
          principal: options.principal,
          action: options.action,
          resource: { resource: options.resource, accountId: this.account.accountId },
          contextVariables: options.context,
        },
        identityPolicies: options.identityPolicies,
        resourcePolicy: options.trust?.document,
        permissionBoundaryPolicies: options.boundary && [
          { name: options.boundary.key, policy: options.boundary.document },
        ],
        serviceControlPolicies: [],
        resourceControlPolicies: [],
      },
      {
        simulationMode: 'Discovery',
        discoveryContextKeyConstraints: options.known.map((keyName) => ({
          keyName,
          presenceIsKnown: true,
          valueIsKnown: true,
        })),
      },
    )
  }

  private async toDecision(result: SimulationResult, action: string, sources: AwsPolicy[]): Promise<Decision> {
    if (result.resultType === 'error') return { ...DENIED, error: result.errors.message }
    if (result.resultType === 'single') {
      const { analysis } = result.result
      return analysis.result === 'Allowed' ? describe([analysis], sources) : DENIED
    }

    // A wildcard resource asks "is there any resource this works on?". Actions
    // like ec2:RunInstances touch several resource types and need all of them.
    const allowed = result.results.filter((item) => item.analysis.result === 'Allowed')
    if (allowed.length === 0) return DENIED
    const [service, name] = action.split(':')
    const details = await iamActionDetails(service, name)
    const required = details.resourceTypes.filter((type) => type.required).map((type) => type.name)
    const covered = new Set(allowed.map((item) => item.resourceType))
    if (required.some((type) => !covered.has(type))) return DENIED

    const certain = allowed.filter((item) => !item.analysis.conditions)
    const certainTypes = new Set(certain.map((item) => item.resourceType))
    const enough = certain.length > 0 && required.every((type) => certainTypes.has(type))
    return describe((enough ? certain : allowed).map((item) => item.analysis), sources)
  }
}

/** The other account that owns this ARN, if any. */
export function foreignOwner(account: AwsAccount, resource: string): string | undefined {
  const owner = resource.split(':')[4] ?? ''
  return /^\d{12}$/.test(owner) && owner !== account.accountId ? owner : undefined
}

function describe(analyses: Analysis[], sources: AwsPolicy[]): Decision {
  const byKey = new Map(sources.map((policy) => [policy.key, policy]))
  const trust = sources.find((policy) => policy.kind === 'trust')
  const evidence = new Map<string, SourceRef>()
  const add = (statement: StatementAnalysis, fallback?: AwsPolicy) => {
    const policy = byKey.get(statement.policyId) ?? fallback
    if (!policy) return
    const ref = statementRef(policy, statement.statement.index() - 1)
    evidence.set(ref.label, ref)
  }
  for (const analysis of analyses) {
    analysis.identityAnalysis?.allowStatements.forEach((statement) => add(statement))
    analysis.resourceAnalysis?.allowStatements.forEach((statement) => add(statement, trust))
  }
  const conditions = new Set(
    analyses.flatMap((analysis) => (analysis.conditions ? [describeCondition(analysis.conditions)] : [])),
  )
  return {
    allowed: analyses.some((analysis) => analysis.conditions) ? 'conditional' : 'certain',
    conditions: [...conditions],
    evidence: [...evidence.values()],
  }
}

function describeCondition(expression: ConditionExpression): string {
  switch (expression.conditionType) {
    case 'always':
      return 'always'
    case 'never':
      return 'never'
    case 'sessionName':
      return `the role session name is ${expression.sessionName.join(' or ')}`
    case 'condition': {
      const text = `${expression.key} ${expression.op} ${expression.values.join(' or ')}`
      return expression.inverted ? `not (${text})` : text
    }
    case 'group':
      return expression.conditions
        .map((child) => (child.conditionType === 'group' ? `(${describeCondition(child)})` : describeCondition(child)))
        .join(` ${expression.operator} `)
  }
}

export async function actionExists(action: string): Promise<boolean> {
  const [service, name, ...rest] = action.split(':')
  if (!service || !name || rest.length > 0) return false
  return (await iamServiceExists(service)) && (await iamActionExists(service, name))
}
