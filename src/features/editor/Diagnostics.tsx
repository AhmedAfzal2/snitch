import { useStore } from '../../store/useStore'

const STYLE = { error: 'text-critical', warning: 'text-medium', info: 'text-muted' }
const LABEL = { error: 'Error', warning: 'Warning', info: 'Note' }

export function Diagnostics() {
  const diagnostics = useStore((state) => state.diagnostics)
  const reveal = useStore((state) => state.revealDiagnostic)
  if (diagnostics.length === 0) return null
  return (
    <ul aria-label="Problems" className="max-h-40 shrink-0 overflow-auto border-t border-line bg-panel p-2 text-sm">
      {diagnostics.map((item, i) => (
        <li key={i}>
          <button
            type="button"
            disabled={!item.path && !item.range}
            onClick={() => reveal(item)}
            className="w-full rounded px-2 py-1 text-left enabled:hover:bg-hover"
          >
            <span className={`font-semibold ${STYLE[item.severity]}`}>{LABEL[item.severity]}: </span>
            {item.message}
          </button>
        </li>
      ))}
    </ul>
  )
}
