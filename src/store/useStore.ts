import { create } from 'zustand'
import type { AccessGrant, AccessQuery, AccessQueryResult, AnalysisResult, Diagnostic, JsonPath, NodeKind } from '../core/model'
import type { AnalysisApi, AnalyzeResponse } from '../worker/analysis.worker'
import { WorkerClient } from '../worker/client'

export type Selection = { type: 'finding' | 'node' | 'edge'; id: string } | { type: 'query' }

interface State {
  text: string
  status: 'empty' | 'running' | 'ready' | 'failed'
  result: AnalysisResult | null
  diagnostics: Diagnostic[]
  selection: Selection | null
  hiddenKinds: ReadonlySet<NodeKind>
  /** Draw only what the selection is about. */
  isolate: boolean
  search: string
  query: { request: AccessQuery; grants: AccessGrant[] } | null
  queryError: string | null
  /** Bumped object so that asking for the same place twice scrolls again. */
  reveal: { path: JsonPath } | { offset: number } | null

  setText: (text: string) => void
  analyze: () => Promise<void>
  select: (selection: Selection | null) => void
  toggleKind: (kind: NodeKind) => void
  setIsolate: (isolate: boolean) => void
  setSearch: (search: string) => void
  runQuery: (request: AccessQuery) => Promise<void>
  dismissQueryError: () => void
  revealPath: (path: JsonPath) => void
  revealDiagnostic: (diagnostic: Diagnostic) => void
}

/** Above this size the whole graph is unreadable, so start with less. */
const LARGE_GRAPH = 60

const analysis = new WorkerClient<AnalysisApi>(
  () => new Worker(new URL('../worker/analysis.worker.ts', import.meta.url), { type: 'module' }),
)

function stillExists(result: AnalysisResult, selection: Selection | null): boolean {
  if (!selection || selection.type === 'query') return false
  const list = { finding: result.findings, node: result.nodes, edge: result.edges }[selection.type]
  return list.some((item) => item.id === selection.id)
}

export const useStore = create<State>()((set, get) => ({
  text: '',
  status: 'empty',
  result: null,
  diagnostics: [],
  selection: null,
  hiddenKinds: new Set(),
  isolate: false,
  search: '',
  query: null,
  queryError: null,
  reveal: null,

  setText: (text) => set({ text }),

  analyze: async () => {
    const { text, result: previous } = get()
    if (text.trim() === '') {
      set({ status: 'empty', result: null, diagnostics: [], selection: null, query: null, queryError: null })
      // Replaces a job that may still be running on the old text.
      await analysis.runLatest(async () => undefined)
      return
    }
    set({ status: 'running' })
    try {
      const response = await analysis.runLatest<AnalyzeResponse>(async (api) => api.analyze(text))
      if (!response) return
      if (!response.ok) {
        set({ status: 'failed', result: null, diagnostics: response.diagnostics, selection: null, query: null, queryError: null })
        return
      }
      const { result } = response
      const large = result.nodes.length > LARGE_GRAPH
      set(({ selection, hiddenKinds, isolate }) => ({
        status: 'ready',
        result,
        diagnostics: result.diagnostics,
        query: null,
        queryError: null,
        selection: stillExists(result, selection)
          ? selection
          : large && result.findings[0]
            ? { type: 'finding', id: result.findings[0].id }
            : null,
        // Keep the user's view while they edit; choose one for a new input.
        ...(previous
          ? { hiddenKinds, isolate }
          : { hiddenKinds: new Set<NodeKind>(large ? ['policy', 'resource', 'external'] : ['policy', 'resource']), isolate: false }),
      }))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      set({ status: 'failed', result: null, selection: null, diagnostics: [{ severity: 'error', message: `Analysis failed: ${message}` }] })
    }
  },

  select: (selection) => {
    const { result, reveal } = get()
    const finding = selection?.type === 'finding' ? result?.findings.find((item) => item.id === selection.id) : undefined
    const cause = result?.edges.find((edge) => edge.id === finding?.edgeIds[0])?.evidence[0]
    set({ selection, reveal: cause ? { path: cause.path } : reveal })
  },
  toggleKind: (kind) =>
    set(({ hiddenKinds }) => {
      const next = new Set(hiddenKinds)
      if (!next.delete(kind)) next.add(kind)
      return { hiddenKinds: next }
    }),
  setIsolate: (isolate) => set({ isolate }),
  setSearch: (search) => set({ search }),

  runQuery: async (request) => {
    const { result } = get()
    // Clearing first makes a repeated error count as a new one.
    set({ queryError: null })
    const answer = await analysis
      .run<AccessQueryResult>(async (api) => api.query(request))
      .catch((error: unknown): AccessQueryResult => ({ ok: false, error: String(error) }))
    // The account may have changed while the question was being answered.
    if (get().result !== result) return
    if (answer.ok) set({ query: { request, grants: answer.grants }, queryError: null, selection: { type: 'query' } })
    else set({ query: null, queryError: answer.error })
  },

  dismissQueryError: () => set({ queryError: null }),

  revealPath: (path) => set({ reveal: { path } }),
  revealDiagnostic: ({ path, range }) => set({ reveal: range ? { offset: range.from } : path ? { path } : null }),
}))

/** Replaces the input with something unrelated to what was there before. */
export function loadInput(text: string) {
  useStore.setState({ text, result: null, selection: null, search: '', reveal: null })
}
