import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import type { GraphEdge, SourceRef, TechniqueInfo, TechniqueUse } from '../../core/model'
import { useStore } from '../../store/useStore'

const MAX_VIA = 5

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-4">
      <h3 className="mb-1 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

export function Evidence({ refs }: { refs: SourceRef[] }) {
  const reveal = useStore((state) => state.revealPath)
  if (refs.length === 0) return null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="text-muted">In the JSON:</span>
      {refs.map((ref) => (
        <button
          key={ref.label}
          type="button"
          onClick={() => reveal(ref.path)}
          className="rounded border border-line bg-card px-1.5 py-0.5 text-accent hover:bg-hover"
        >
          {ref.label}
        </button>
      ))}
    </div>
  )
}

export function Conditions({ items }: { items: string[] }) {
  if (items.length === 0) return null
  return (
    <div className="mt-2 rounded border border-medium/40 bg-medium/5 px-2 py-1.5">
      <span className="font-medium">Only works if:</span>
      <ul className="ml-4 list-disc break-words">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

/** Markdown from the vendored dataset. Raw HTML is not rendered. */
function Prose({ children }: { children: string }) {
  return (
    <div className="prose-snitch">
      <Markdown components={{ a: ({ href, children: text }) => <a href={href} target="_blank" rel="noreferrer">{text}</a> }}>{children}</Markdown>
    </div>
  )
}

function Technique({ use, info }: { use: TechniqueUse; info?: TechniqueInfo }) {
  const more = use.via.length - MAX_VIA
  return (
    <li className="rounded-md border border-line bg-card p-3">
      <div className="font-mono text-[13px] font-semibold break-words">{info?.name ?? use.techniqueId}</div>
      {use.via.length > 0 && (
        <div className="mt-1 text-muted">
          Through {use.via.slice(0, MAX_VIA).join(', ')}
          {more > 0 && ` and ${more} more`}
        </div>
      )}
      <Conditions items={use.conditions} />
      <Evidence refs={use.evidence} />
      {info && (
        <>
          <details className="mt-2">
            <summary className="cursor-pointer font-medium">Why this works</summary>
            <Prose>{info.description}</Prose>
          </details>
          <details className="mt-1">
            <summary className="cursor-pointer font-medium">How to fix it</summary>
            <Prose>{info.recommendation}</Prose>
          </details>
          <details className="mt-1">
            <summary className="cursor-pointer font-medium">References</summary>
            <ul className="mt-1 ml-4 list-disc">
              {info.references.map((reference) => (
                <li key={reference.url}>
                  <a className="text-accent underline" href={reference.url} target="_blank" rel="noreferrer">
                    {reference.title}
                  </a>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </li>
  )
}

export function Techniques({ edge }: { edge: GraphEdge }) {
  const techniques = useStore((state) => state.result?.techniques)
  return (
    <ul className="space-y-2">
      {edge.techniques?.map((use) => (
        <Technique key={use.techniqueId} use={use} info={techniques?.[use.techniqueId]} />
      ))}
    </ul>
  )
}
