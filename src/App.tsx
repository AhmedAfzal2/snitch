import { useEffect } from 'react'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { DetailsPanel } from './features/details/DetailsPanel'
import { Diagnostics } from './features/editor/Diagnostics'
import { JsonEditor } from './features/editor/JsonEditor'
import { FindingsPanel } from './features/findings/FindingsPanel'
import { GraphPanel } from './features/graph/GraphPanel'
import { Header } from './features/Header'
import { useStore } from './store/useStore'

const TYPING_PAUSE_MS = 500

function useAutoAnalyze() {
  const text = useStore((state) => state.text)
  const analyze = useStore((state) => state.analyze)
  useEffect(() => {
    // Nothing on screen yet means a fresh load, which needs no typing pause.
    const fresh = useStore.getState().result === null
    const timer = setTimeout(() => void analyze(), fresh ? 50 : TYPING_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [text, analyze])
}

function Status() {
  const status = useStore((state) => state.status)
  return (
    <div className="flex shrink-0 items-center justify-between border-b border-line bg-panel px-3 py-2 text-[13px]">
      <h2 className="font-semibold">Policy JSON</h2>
      <span role="status" className="text-muted">
        {{ empty: 'Stays in this browser', running: 'Analyzing…', ready: 'Up to date', failed: 'Needs attention' }[status]}
      </span>
    </div>
  )
}

export default function App() {
  useAutoAnalyze()
  return (
    <div className="flex h-screen flex-col">
      <Header />
      <main className="min-h-0 flex-1">
        <Group orientation="horizontal">
          <Panel defaultSize="32" minSize="15">
            <div className="flex h-full flex-col">
              <Status />
              <JsonEditor />
              <Diagnostics />
            </div>
          </Panel>
          <Separator className="w-1 bg-line hover:bg-accent" />
          <Panel minSize="30">
            <Group orientation="vertical">
              <Panel defaultSize="60" minSize="20">
                <GraphPanel />
              </Panel>
              <Separator className="h-1 bg-line hover:bg-accent" />
              <Panel minSize="15">
                <Group orientation="horizontal">
                  <Panel defaultSize="45" minSize="20">
                    <FindingsPanel />
                  </Panel>
                  <Separator className="w-1 bg-line hover:bg-accent" />
                  <Panel minSize="20">
                    <DetailsPanel />
                  </Panel>
                </Group>
              </Panel>
            </Group>
          </Panel>
        </Group>
      </main>
    </div>
  )
}
