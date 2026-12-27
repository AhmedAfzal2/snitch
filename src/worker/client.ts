import * as Comlink from 'comlink'

/** Resolves to undefined when a newer call replaced this one. */
type Latest<T> = Promise<T | undefined>

/**
 * Keeps one worker and drops it if a new exclusive job starts while the last
 * one is still running, so stale work never delays the user.
 */
export class WorkerClient<Api> {
  private readonly create: () => Worker
  private worker?: Worker
  private api?: Comlink.Remote<Api>
  private abort?: () => void

  constructor(create: () => Worker) {
    this.create = create
  }

  /** Runs a job that replaces any job still in progress. */
  async runLatest<T>(job: (api: Comlink.Remote<Api>) => Promise<T>): Latest<T> {
    this.abort?.()
    const api = this.connect()
    let superseded = false
    const interrupted = new Promise<undefined>((resolve, reject) => {
      this.abort = () => {
        superseded = true
        this.reset()
        resolve(undefined)
      }
      this.worker!.onerror = (event) => {
        this.reset()
        reject(new Error(event.message || 'The background worker failed to start.'))
      }
    })
    const own = this.abort
    try {
      const value = await Promise.race([job(api), interrupted])
      return superseded ? undefined : value
    } finally {
      if (this.abort === own) this.abort = undefined
    }
  }

  /** Runs a small job next to whatever else is happening. */
  run<T>(job: (api: Comlink.Remote<Api>) => Promise<T>): Promise<T> {
    return job(this.connect())
  }

  private connect(): Comlink.Remote<Api> {
    if (!this.api) {
      this.worker = this.create()
      this.api = Comlink.wrap<Api>(this.worker)
    }
    return this.api
  }

  private reset() {
    this.worker?.terminate()
    this.worker = undefined
    this.api = undefined
    this.abort = undefined
  }
}
