import type { AnalysisResult, GraphEdge } from '../../core/model'
import { useStore } from '../../store/useStore'
import { KIND_LABEL } from '../graph/kinds'
import { SeverityBadge } from '../findings/SeverityBadge'
import { Conditions, Evidence, Section, Techniques } from './parts'

const EDGE_TITLE: Record<GraphEdge['kind'], string> = {
  'member-of': 'is a member of',
  'has-policy': 'has the policy',
  trusts: 'is trusted by',
  access: 'can access',
  'is-admin': 'is an',
  escalates: 'can take over',
}

export function DetailsPanel() {
  const result = useStore((state) => state.result)
  const selection = useStore((state) => state.selection)
  return (
    <div className="h-full overflow-auto p-4 text-sm" aria-label="Details" role="region">
      {!result || !selection ? (
        <Empty />
      ) : selection.type === 'finding' ? (
        <FindingDetails result={result} id={selection.id} />
      ) : selection.type === 'node' ? (
        <NodeDetails result={result} id={selection.id} />
      ) : selection.type === 'edge' ? (
        <EdgeDetails result={result} id={selection.id} />
      ) : (
        <QueryDetails result={result} />
      )}
    </div>
  )
}

const labelIn = (result: AnalysisResult, id: string) => result.nodes.find((node) => node.id === id)?.label ?? id

function Empty() {
  return (
    <div className="text-muted">
      <p>Select a finding, a node or a connection to see why it exists.</p>
      <p className="mt-3 font-medium text-ink">Not checked</p>
      <ul className="ml-4 list-disc">
        <li>Organization policies (SCPs) and session policies</li>
        <li>Resource policies, such as S3 bucket policies</li>
        <li>Existing functions and instances, and the roles they use</li>
      </ul>
      <p className="mt-1">The IAM export does not contain these, so real access can be narrower or wider.</p>
    </div>
  )
}

function FindingDetails({ result, id }: { result: AnalysisResult; id: string }) {
  const finding = result.findings.find((item) => item.id === id)
  if (!finding) return null
  const hops = finding.edgeIds
    .flatMap((edgeId) => result.edges.find((edge) => edge.id === edgeId) ?? [])
    .filter((edge) => edge.kind === 'escalates')
  return (
    <>
      <SeverityBadge severity={finding.severity} />
      <h2 className="mt-1 text-base font-semibold break-words">{finding.title}</h2>
      <p className="mt-1">{finding.summary}</p>
      {hops.map((edge, i) => (
        <Section
          key={edge.id}
          title={`${hops.length > 1 ? `Step ${i + 1}: ` : ''}${labelIn(result, edge.source)} → ${labelIn(result, edge.target)}`}
        >
          <Techniques edge={edge} />
        </Section>
      ))}
    </>
  )
}

function NodeDetails({ result, id }: { result: AnalysisResult; id: string }) {
  const select = useStore((state) => state.select)
  const node = result.nodes.find((item) => item.id === id)
  if (!node) return null
  const findings = result.findings.filter((finding) => finding.path[0] === id)
  const outgoing = result.edges.filter((edge) => edge.source === id && edge.kind !== 'escalates')
  const incoming = result.edges.filter((edge) => edge.target === id)
  return (
    <>
      <div className="text-muted">{KIND_LABEL[node.kind]}</div>
      <h2 className="text-base font-semibold break-words">{node.label}</h2>
      {node.admin && (
        <p className="mt-1 font-medium text-critical">
          {node.admin === 'certain' ? 'Already an administrator' : 'Administrator when its conditions are met'}
        </p>
      )}
      <dl className="mt-2">
        {Object.entries(node.attributes).map(([name, value]) => (
          <div key={name} className="mt-1">
            <dt className="text-muted">{name}</dt>
            <dd className="font-mono text-[13px] break-all">{value}</dd>
          </div>
        ))}
      </dl>
      {node.source && node.source.path.length > 0 && <Evidence refs={[node.source]} />}
      {findings.length > 0 && (
        <Section title="Escalation routes from here">
          <ul>
            {findings.map((finding) => (
              <li key={finding.id}>
                <LinkButton onClick={() => select({ type: 'finding', id: finding.id })}>{finding.title}</LinkButton>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <EdgeList title="Connections" edges={outgoing} text={(edge) => `${EDGE_TITLE[edge.kind]} ${labelIn(result, edge.target)}`} />
      <EdgeList title="Reached from" edges={incoming} text={(edge) => `${labelIn(result, edge.source)} (${edge.kind === 'escalates' ? 'escalation' : edge.label})`} />
    </>
  )
}

function EdgeList({ title, edges, text }: { title: string; edges: GraphEdge[]; text: (edge: GraphEdge) => string }) {
  const select = useStore((state) => state.select)
  if (edges.length === 0) return null
  return (
    <Section title={title}>
      <ul>
        {edges.map((edge) => (
          <li key={edge.id}>
            <LinkButton onClick={() => select({ type: 'edge', id: edge.id })}>{text(edge)}</LinkButton>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function LinkButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className="w-full rounded px-1 py-0.5 text-left break-all text-accent hover:bg-hover">
      {children}
    </button>
  )
}

function EdgeDetails({ result, id }: { result: AnalysisResult; id: string }) {
  const edge = result.edges.find((item) => item.id === id)
  if (!edge) return null
  // A trust edge points at the role, but reads better from the role's side.
  const [from, to] = edge.kind === 'trusts' ? [edge.target, edge.source] : [edge.source, edge.target]
  return (
    <>
      <h2 className="text-base font-semibold break-words">
        {labelIn(result, from)} <span className="font-normal text-muted">{EDGE_TITLE[edge.kind]}</span> {labelIn(result, to)}
      </h2>
      {edge.techniques ? (
        <Section title="Techniques">
          <Techniques edge={edge} />
        </Section>
      ) : (
        <>
          <Conditions items={edge.conditions} />
          {edge.kind === 'trusts' && edge.certainty === 'conditional' && (
            <p className="mt-2 text-muted">The trust policy adds conditions. Check the statement below.</p>
          )}
          <Evidence refs={edge.evidence} />
          {edge.items && (
            <Section title={`${edge.items.length} allowed ${edge.items.length === 1 ? 'action' : 'actions'} (${edge.label})`}>
              <ul className="font-mono text-[13px]">
                {edge.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </>
  )
}

function QueryDetails({ result }: { result: AnalysisResult }) {
  const query = useStore((state) => state.query)
  if (!query) return null
  const { request, grants } = query
  return (
    <>
      <h2 className="text-base font-semibold break-all">
        Who can {request.action} on {request.resource}?
      </h2>
      <p className="mt-1">
        {grants.length === 0 ? 'No user or role in this account.' : `${grants.length} ${grants.length === 1 ? 'identity' : 'identities'}, directly and without escalating.`}
      </p>
      <ul className="mt-3 space-y-2">
        {grants.map((grant) => (
          <li key={grant.principalId} className="rounded-md border border-line bg-card p-3">
            <div className="font-semibold">{labelIn(result, grant.principalId)}</div>
            <Conditions items={grant.conditions} />
            <Evidence refs={grant.evidence} />
          </li>
        ))}
      </ul>
    </>
  )
}
