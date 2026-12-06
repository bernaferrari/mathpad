import { WORKER_READY } from "./types"

const STARTUP_DEADLINE_MS = 15_000
const SUPERSEDE_GRACE_MS = 80
const WORKER_DEADLINE_MS = 3000

/** Retain a warm worker across short overlaps and deliver only the newest request. */
export class MathWorkerClient<Request, Response> {
  private worker: Worker | null = null
  private deadline: ReturnType<typeof setTimeout> | undefined
  private grace: ReturnType<typeof setTimeout> | undefined
  private pending: { input: Request } | undefined
  private generation = 0
  private phase: "idle" | "starting" | "evaluating" = "idle"

  constructor(
    private receive: (response: Response) => void,
    private fail: (message: string) => void,
  ) {}

  request(input: Request) {
    if (this.phase === "idle") {
      this.start(input)
      return
    }
    this.pending = { input }
    if (this.phase === "starting") return
    // More edits replace the queued request without extending the grace period.
    this.grace ??= setTimeout(() => this.restartPending(), SUPERSEDE_GRACE_MS)
  }

  private start(input: Request, retryStartup = true) {
    let worker: Worker
    try {
      worker = this.worker ?? new Worker(new URL("./notebook.worker.ts", import.meta.url), { type: "module" })
    } catch {
      this.dispose()
      this.fail("Calculations couldn't start — allow workers for this site and reload")
      return
    }
    const generation = ++this.generation
    const starting = this.worker === null
    this.phase = starting ? "starting" : "evaluating"
    this.worker = worker
    const failed = () => {
      if (generation !== this.generation) return
      if (starting && retryStartup) {
        const latest = this.pending ? this.pending.input : input
        this.dispose()
        this.start(latest, false)
      } else if (this.pending && !starting) this.restartPending()
      else {
        this.dispose()
        this.fail(
          starting
            ? "Calculations couldn’t start — reload the notebook to try again"
            : "Calculation stopped — simplify this notebook or split it into smaller notebooks",
        )
      }
    }
    worker.onerror = (event) => {
      event.preventDefault()
      failed()
    }
    worker.onmessage = (event) => {
      if (generation !== this.generation) return
      if (starting && event.data !== WORKER_READY) return
      this.clearTimers()
      this.phase = "idle"
      const next = this.pending
      this.pending = undefined
      if (next) this.start(next.input)
      else if (starting) this.start(input)
      else this.receive(event.data as Response)
    }
    this.deadline = setTimeout(failed, starting ? STARTUP_DEADLINE_MS : WORKER_DEADLINE_MS)
    try {
      worker.postMessage(starting ? WORKER_READY : input)
    } catch {
      failed()
    }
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
    this.phase = "idle"
  }
}
