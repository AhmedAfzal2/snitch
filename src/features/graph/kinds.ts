import type { NodeKind } from '../../core/model'

export const KIND_LABEL: Record<NodeKind, string> = {
  user: 'User',
  group: 'Group',
  role: 'Role',
  policy: 'Policy',
  resource: 'Resource',
  external: 'External principal',
  admin: 'Outcome',
}

/** SVG attributes cannot read CSS variables, so these mirror index.css. */
export const ESCALATION_COLOR = '#ff6b6b'
export const LINK_COLOR = '#6b7282'
export const GRID_COLOR = '#323742'

/** Identities get a hue; red is reserved for escalation; the rest is neutral. */
export const KIND_COLOR: Record<NodeKind, string> = {
  user: '#338ced',
  group: '#00a888',
  role: '#d28e05',
  policy: '#7b8290',
  resource: '#7b8290',
  external: '#7b8290',
  admin: ESCALATION_COLOR,
}

export const FILTERABLE: { kind: NodeKind; label: string }[] = [
  { kind: 'user', label: 'Users' },
  { kind: 'group', label: 'Groups' },
  { kind: 'role', label: 'Roles' },
  { kind: 'policy', label: 'Policies' },
  { kind: 'resource', label: 'Resources' },
  { kind: 'external', label: 'External' },
]
