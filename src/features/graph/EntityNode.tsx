import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { memo } from 'react'
import type { GraphNode } from '../../core/model'
import { KIND_COLOR, KIND_LABEL } from './kinds'
import { NODE_HEIGHT, NODE_WIDTH } from './layout'

export type EntityNodeType = Node<{ entity: GraphNode; dimmed: boolean; active: boolean }, 'entity'>

export const EntityNode = memo(function EntityNode({ data }: NodeProps<EntityNodeType>) {
  const { entity, dimmed, active } = data
  const color = KIND_COLOR[entity.kind]
  const isOutcome = entity.kind === 'admin'
  return (
    <div
      title={entity.label}
      style={{ width: NODE_WIDTH, height: NODE_HEIGHT, borderLeftColor: color }}
      className={`flex flex-col justify-center rounded-md border border-l-4 px-2.5 transition-opacity ${
        isOutcome ? 'border-critical bg-critical/5' : 'border-line bg-card'
      } ${dimmed ? 'opacity-40' : ''} ${active ? 'ring-2 ring-accent' : ''}`}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} className="invisible!" />
      <div className="flex items-center justify-between text-[11px] text-muted">
        <span>{KIND_LABEL[entity.kind]}</span>
        {entity.admin && (
          <span className="font-semibold text-critical">{entity.admin === 'certain' ? 'Admin' : 'Admin, conditional'}</span>
        )}
      </div>
      <div className="truncate text-[13px] font-medium">{entity.label}</div>
      <Handle type="source" position={Position.Right} isConnectable={false} className="invisible!" />
    </div>
  )
})
