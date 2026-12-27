import * as Comlink from 'comlink'
import { openText } from '../core/analyzeText'
import type { AccessQuery, AccessQueryResult, AnalysisResult, Diagnostic } from '../core/model'
import type { AnalysisSession } from '../core/provider'
import { registry } from '../providers'

export type AnalyzeResponse = { ok: true; result: AnalysisResult } | { ok: false; diagnostics: Diagnostic[] }

let session: AnalysisSession | undefined

const api = {
  async analyze(text: string): Promise<AnalyzeResponse> {
    session = undefined
    const opened = openText(text, registry)
    if (!opened.ok) return opened
    session = opened.session
    return { ok: true, result: await session.analyze() }
  },
  async query(query: AccessQuery): Promise<AccessQueryResult> {
    return session ? session.query(query) : { ok: false, error: 'Load an account first.' }
  },
}

export type AnalysisApi = typeof api
Comlink.expose(api)
