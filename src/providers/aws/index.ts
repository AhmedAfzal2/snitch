import { findEscalationPaths } from '../../core/graph'
import type { AccessQuery, AccessQueryResult, AnalysisResult } from '../../core/model'
import type { AnalysisSession, CloudProvider } from '../../core/provider'
import { findAccess } from './access'
import { actorsOf, type AwsAccount } from './account'
import { adminStatus, type AdminStatus } from './escalation/context'
import { findEscalations } from './escalation/engine'
import metadata from './escalation/metadata.json'
import { actionExists, Evaluator } from './evaluator'
import { parseAccount, parseSinglePolicy } from './parse'
import { isAccountExport, isPolicyDocument } from './schema'
import { describeStructure } from './structure'

class AwsSession implements AnalysisSession {
  private readonly account: AwsAccount
  private readonly evaluator: Evaluator

  constructor(account: AwsAccount) {
    this.account = account
    this.evaluator = new Evaluator(account)
  }

  async analyze(): Promise<AnalysisResult> {
    const { account, evaluator } = this
    const context = { account, evaluator }
    const admins = new Map<string, AdminStatus>()
    for (const identity of account.identities.values()) admins.set(identity.arn, await adminStatus(context, identity))
    const isAdmin = (arn: string) => Boolean(admins.get(arn))

    const structure = describeStructure(account, admins)
    const escalations = await findEscalations(context, isAdmin)
    const access = await findAccess(account, evaluator, isAdmin)
    const nodes = [...structure.nodes, ...access.nodes]
    const edges = [...structure.edges, ...escalations, ...access.edges]
    return {
      providerId: 'aws',
      nodes,
      edges,
      findings: findEscalationPaths(nodes, edges),
      techniques: metadata,
      diagnostics: account.diagnostics,
    }
  }

  async query({ action, resource }: AccessQuery): Promise<AccessQueryResult> {
    if (!(await actionExists(action))) {
      return { ok: false, error: `"${action}" is not a known AWS action. Use the form service:Action, such as s3:GetObject.` }
    }
    const assumes = action.toLowerCase() === 'sts:assumerole'
    const trust = assumes ? this.account.identities.get(resource)?.trust : undefined
    if (assumes && !trust) {
      return { ok: false, error: 'Enter the full ARN of a role in this account. Assuming a role depends on its trust policy.' }
    }
    const answers = await Promise.all(
      actorsOf(this.account).map(async (identity) => ({
        identity,
        decision: await this.evaluator.can(identity, { action, resource, trust }),
      })),
    )
    const error = answers.find(({ decision }) => decision.error)?.decision.error
    if (error) return { ok: false, error: QUERY_ERRORS[error] ?? `This request could not be evaluated: ${error}` }
    return {
      ok: true,
      grants: answers.flatMap(({ identity, decision }) =>
        decision.allowed
          ? [{ principalId: identity.arn, certainty: decision.allowed, conditions: decision.conditions, evidence: decision.evidence }]
          : [],
      ),
    }
  }
}

const QUERY_ERRORS: Record<string, string> = {
  'must.use.wildcard': 'This action does not apply to a single resource. Use * as the resource.',
  'no.resource.types': 'This action does not work on that type of resource. Check the ARN.',
}

export const awsProvider: CloudProvider = {
  id: 'aws',
  name: 'AWS IAM',
  detect: (json) => isAccountExport(json) || isPolicyDocument(json),
  open(json) {
    const result = isPolicyDocument(json) ? parseSinglePolicy(json) : parseAccount(json)
    return result.ok ? { ok: true, session: new AwsSession(result.account) } : result
  },
}
