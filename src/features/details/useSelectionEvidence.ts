import { useMemo } from 'react'
import type { SourceRef } from '../../core/model'
import { useStore } from '../../store/useStore'

/** The parts of the JSON responsible for whatever is selected. */
export function useSelectionEvidence(): SourceRef[] {
  const result = useStore((state) => state.result)
  const selection = useStore((state) => state.selection)
  const query = useStore((state) => state.query)
  return useMemo(() => {
    if (!result || !selection) return []
    switch (selection.type) {
      case 'finding': {
        const ids = new Set(result.findings.find((finding) => finding.id === selection.id)?.edgeIds)
        return result.edges.filter((edge) => ids.has(edge.id)).flatMap((edge) => edge.evidence)
      }
      case 'edge':
        return result.edges.find((edge) => edge.id === selection.id)?.evidence ?? []
      case 'node':
        return result.nodes.find((node) => node.id === selection.id)?.source?.path.length
          ? [result.nodes.find((node) => node.id === selection.id)!.source!]
          : []
      case 'query':
        return query?.grants.flatMap((grant) => grant.evidence) ?? []
    }
  }, [result, selection, query])
}
