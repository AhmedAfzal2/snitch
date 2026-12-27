import { useMemo, useState } from 'react'
import { useStore } from '../../store/useStore'
import { SeverityBadge } from './SeverityBadge'

const PAGE = 100

export function FindingsPanel() {
  const result = useStore((state) => state.result)
  const status = useStore((state) => state.status)
  const search = useStore((state) => state.search)
  const selection = useStore((state) => state.selection)
  const select = useStore((state) => state.select)
  const [limit, setLimit] = useState(PAGE)

  const findings = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return (result?.findings ?? []).filter((finding) => finding.title.toLowerCase().includes(needle))
  }, [result, search])
  const admins = result?.nodes.filter((node) => node.admin).length ?? 0

  return (
    <div className="flex h-full flex-col" role="region" aria-label="Findings">
      <div className="flex shrink-0 items-baseline justify-between border-b border-line px-4 py-2">
        <h2 className="font-semibold">Findings{result && ` (${findings.length})`}</h2>
        {result && (
          <span className="text-sm text-muted">
            {admins} existing {admins === 1 ? 'admin' : 'admins'}
          </span>
        )}
      </div>
      {findings.length === 0 ? (
        <p className="p-4 text-sm text-muted">
          {status === 'running' && !result
            ? 'Analyzing…'
            : !result
              ? 'Findings appear here after you load an account.'
              : search
                ? 'No finding matches the search.'
                : 'No escalation routes found with the techniques Snitch checks.'}
        </p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-auto p-2">
          {findings.slice(0, limit).map((finding) => {
            const active = selection?.type === 'finding' && selection.id === finding.id
            return (
              <li key={finding.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => select(active ? null : { type: 'finding', id: finding.id })}
                  className={`w-full rounded-md px-3 py-2 text-left text-sm ${active ? 'bg-selected' : 'hover:bg-hover'}`}
                >
                  <SeverityBadge severity={finding.severity} />
                  <div className="font-medium break-words">{finding.title}</div>
                  <div className="text-muted">{finding.summary}</div>
                </button>
              </li>
            )
          })}
          {findings.length > limit && (
            <li>
              <button type="button" onClick={() => setLimit(limit + PAGE)} className="w-full rounded-md px-3 py-2 text-sm text-accent hover:bg-hover">
                Show more ({findings.length - limit} left)
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
