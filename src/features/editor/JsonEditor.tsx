import { json } from '@codemirror/lang-json'
import { setDiagnostics } from '@codemirror/lint'
import { RangeSetBuilder } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import CodeMirror, { type ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { useEffect, useMemo, useRef } from 'react'
import type { SourceRef } from '../../core/model'
import { useStore } from '../../store/useStore'
import { useSelectionEvidence } from '../details/useSelectionEvidence'
import { locate, parseText, type Range } from './locate'

const highlightedLine = Decoration.line({ class: 'cm-evidence' })
const baseExtensions = [json(), EditorView.contentAttributes.of({ 'aria-label': 'Policy JSON' })]

function highlight(ranges: Range[]) {
  return EditorView.decorations.compute(['doc'], (state) => {
    const starts = new Set<number>()
    for (const { from, to } of ranges) {
      if (to > state.doc.length) continue
      const last = state.doc.lineAt(to).number
      for (let line = state.doc.lineAt(from).number; line <= last; line++) starts.add(state.doc.line(line).from)
    }
    const builder = new RangeSetBuilder<Decoration>()
    for (const start of [...starts].sort((a, b) => a - b)) builder.add(start, start, highlightedLine)
    return builder.finish()
  })
}

export function JsonEditor() {
  const editor = useRef<ReactCodeMirrorRef>(null)
  const text = useStore((state) => state.text)
  const setText = useStore((state) => state.setText)
  const diagnostics = useStore((state) => state.diagnostics)
  const reveal = useStore((state) => state.reveal)
  const evidence = useSelectionEvidence()
  const tree = useMemo(() => parseText(text), [text])

  const extensions = useMemo(() => {
    const ranges = evidence.flatMap((ref: SourceRef) => locate(tree, ref.path) ?? [])
    return [...baseExtensions, highlight(ranges)]
  }, [evidence, tree])

  useEffect(() => {
    const view = editor.current?.view
    if (!view) return
    const length = view.state.doc.length
    const marks = diagnostics.flatMap((item) => {
      const range = item.range ?? (item.path && locate(tree, item.path))
      if (!range) return []
      return { from: Math.min(range.from, length), to: Math.min(range.to, length), severity: item.severity, message: item.message }
    })
    view.dispatch(setDiagnostics(view.state, marks))
  }, [diagnostics, tree])

  // Runs only on an explicit request, so typing never moves the view.
  const treeRef = useRef(tree)
  useEffect(() => {
    treeRef.current = tree
  }, [tree])
  useEffect(() => {
    const view = editor.current?.view
    if (!view || !reveal) return
    const offset = 'offset' in reveal ? reveal.offset : locate(treeRef.current, reveal.path)?.from
    if (offset === undefined || offset > view.state.doc.length) return
    view.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'center' }) })
  }, [reveal])

  return (
    <CodeMirror
      ref={editor}
      value={text}
      onChange={setText}
      extensions={extensions}
      height="100%"
      theme="dark"
      className="h-full min-h-0 flex-1 overflow-hidden text-[13px]"
      placeholder={'Paste the output of:\n\n  aws iam get-account-authorization-details\n\nor a single IAM policy document.'}
    />
  )
}
