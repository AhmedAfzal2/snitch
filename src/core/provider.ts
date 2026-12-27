import type { AccessQuery, AccessQueryResult, AnalysisResult, Diagnostic } from './model'

/** A parsed account, ready to be analyzed and queried. */
export interface AnalysisSession {
  analyze(): Promise<AnalysisResult>
  query(query: AccessQuery): Promise<AccessQueryResult>
}

export type OpenResult =
  | { ok: true; session: AnalysisSession }
  | { ok: false; diagnostics: Diagnostic[] }

/** Implement and register this to support another cloud. */
export interface CloudProvider {
  id: string
  name: string
  /** Cheap check: does this JSON look like something we understand? */
  detect(json: unknown): boolean
  open(json: unknown): OpenResult
}

export class ProviderRegistry {
  private readonly providers: CloudProvider[]

  constructor(providers: CloudProvider[]) {
    this.providers = providers
  }

  find(json: unknown): CloudProvider | undefined {
    return this.providers.find((provider) => provider.detect(json))
  }

  get names(): string[] {
    return this.providers.map((provider) => provider.name)
  }
}
