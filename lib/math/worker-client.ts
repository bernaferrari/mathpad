const SUPERSEDE_GRACE_MS = 80
const WORKER_DEADLINE_MS = 3000

/** Retain a warm worker across short overlaps and deliver only the newest request. */
export class MathWorkerClient<Request, Response> {
  private worker: Worker | null = null
  private deadline: ReturnType<typeof setTimeout> | undefined
  private grace: ReturnType<typeof setTimeout> | undefined
  private pending: {input: Request} | undefined
  private generation = 0
  private busy = false

  constructor(private receive: (response: Response) => void, private fail: (message: string) => void) {}

  request(input: Request) {
    if (!this.busy) {
      this.start(input)
      return
    }
    this.pending = {input}
    // More edits replace the queued request without extending the grace period.
    this.grace ??= setTimeout(() => this.restartPending(), SUPERSEDE_GRACE_MS)
  }

  private start(input: Request) {
    let worker: Worker
    try {
      worker = this.worker ?? new Worker(new URL("./notebook.worker.ts", import.meta.url), {type: "module"})
    } catch {
      this.dispose()
      this.fail("Calculations couldn't start — allow workers for this site and reload")
      return
    }
    const generation = ++this.generation
    this.busy = true
    this.worker = worker
    const failed = () => {
      if (generation !== this.generation) return
      if (this.pending) this.restartPending()
      else {
        this.dispose()
        this.fail("Calculation stopped — simplify this notebook or split it into smaller notebooks")
      }
    }
    worker.onerror = event => { event.preventDefault(); failed() }
    worker.onmessage = event => {
      if (generation !== this.generation) return
      this.clearTimers()
      this.busy = false
      const next = this.pending
      this.pending = undefined
      if (next) this.start(next.input)
      else this.receive(event.data as Response)
    }
    this.deadline = setTimeout(failed, WORKER_DEADLINE_MS)
    try { worker.postMessage(input) } catch { failed() }
  }

  private restartPending() {
    const next = this.pending
    this.dispose()
    if (next) this.start(next.input)
  }

  private clearTimers() {
    clearTimeout(this.deadline)
    clearTimeout(this.grace)
    this.deadline = this.grace = undefined
  }

  dispose() {
    ++this.generation
    this.clearTimers()
    this.pending = undefined
    this.worker?.terminate()
    this.worker = null
    this.busy = false
  }
}
