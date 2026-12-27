import type { Severity } from '../../core/model'

const STYLE: Record<Severity, { className: string; icon: string; label: string }> = {
  critical: { className: 'text-critical', icon: '▲', label: 'Critical' },
  high: { className: 'text-high', icon: '◆', label: 'High' },
  medium: { className: 'text-medium', icon: '●', label: 'Medium' },
  low: { className: 'text-muted', icon: '○', label: 'Low' },
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const { className, icon, label } = STYLE[severity]
  return (
    <span className={`inline-flex items-center gap-1 text-[13px] font-semibold ${className}`}>
      <span aria-hidden>{icon}</span>
      {label}
    </span>
  )
}
