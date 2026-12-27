import type { GraphEdge, TechniqueUse } from '../../../core/model'
import { actorsOf, type AwsIdentity } from '../account'
import type { EscalationContext } from './context'
import { RULES, type Rule } from './rules'
import { STRATEGIES, type Hop } from './strategies'

function run<S extends Rule['strategy']>(
  context: EscalationContext,
  source: AwsIdentity,
  rule: Extract<Rule, { strategy: S }>,
): Promise<Hop[]> {
  return STRATEGIES[rule.strategy as S](context, source, rule)
}

/** Runs every rule for every identity that is not already an admin. */
export async function findEscalations(
  context: EscalationContext,
  isAdmin: (arn: string) => boolean,
  rules: Rule[] = RULES,
): Promise<GraphEdge[]> {
  const edges: GraphEdge[] = []
  for (const source of actorsOf(context.account)) {
    if (isAdmin(source.arn)) continue
    const byTarget = new Map<string, TechniqueUse[]>()
    for (const rule of rules) {
      for (const { target, use } of await run(context, source, rule)) {
        byTarget.set(target, [...(byTarget.get(target) ?? []), use])
      }
    }
    for (const [target, techniques] of byTarget) edges.push(toEdge(source.arn, target, techniques))
  }
  return edges
}

function toEdge(source: string, target: string, uses: TechniqueUse[]): GraphEdge {
  const techniques = uses.toSorted((a, b) => Number(a.certainty === 'conditional') - Number(b.certainty === 'conditional'))
  const [best] = techniques
  return {
    id: `escalates:${source}->${target}`,
    source,
    target,
    kind: 'escalates',
    label: techniques.length === 1 ? '1 technique' : `${techniques.length} techniques`,
    certainty: best.certainty,
    conditions: best.conditions,
    evidence: [...new Map(techniques.flatMap((use) => use.evidence).map((ref) => [ref.label, ref])).values()],
    techniques,
  }
}
