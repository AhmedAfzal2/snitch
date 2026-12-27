import { useStore } from '../../store/useStore'
import { ESCALATION_COLOR, FILTERABLE, KIND_COLOR, LINK_COLOR } from './kinds'

function LineKey({ label, red, dashed }: { label: string; red?: boolean; dashed?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="22" height="6" aria-hidden>
        <line x1="0" y1="3" x2="22" y2="3" stroke={red ? ESCALATION_COLOR : LINK_COLOR} strokeWidth="2" strokeDasharray={dashed ? '5 3' : undefined} />
      </svg>
      {label}
    </span>
  )
}

export function GraphToolbar() {
  const hidden = useStore((state) => state.hiddenKinds)
  const toggle = useStore((state) => state.toggleKind)
  const isolate = useStore((state) => state.isolate)
  const setIsolate = useStore((state) => state.setIsolate)
  const search = useStore((state) => state.search)
  const setSearch = useStore((state) => state.setSearch)
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line bg-panel px-3 py-2 text-[13px]">
      <input
        type="search"
        aria-label="Search names"
        placeholder="Search names"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="w-40 rounded border border-line bg-card px-2 py-1"
      />
      <fieldset className="flex flex-wrap items-center gap-3">
        <legend className="sr-only">Show in graph</legend>
        {FILTERABLE.map(({ kind, label }) => (
          <label key={kind} className="flex cursor-pointer items-center gap-1">
            <input type="checkbox" checked={!hidden.has(kind)} onChange={() => toggle(kind)} style={{ accentColor: KIND_COLOR[kind] }} />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="flex cursor-pointer items-center gap-1">
        <input type="checkbox" checked={isolate} onChange={(event) => setIsolate(event.target.checked)} />
        Only show selection
      </label>
      <div className="ml-auto flex items-center gap-3 text-muted">
        <LineKey label="Escalation" red />
        <LineKey label="Conditional" red dashed />
        <LineKey label="Other link" />
      </div>
    </div>
  )
}
