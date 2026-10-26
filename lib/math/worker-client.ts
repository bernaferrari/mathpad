/** Latest request wins; an unresponsive worker is terminated, never allowed to block typing. */
export class MathWorkerClient<Request, Response> {
  private worker: Worker | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private version = 0
  private busy = false
  constructor(private receive: (response: Response) => void, private fail: (message: string) => void) {}
  request(input: Request) {
    const id = ++this.version
    if (this.timer) clearTimeout(this.timer)
    // Cancel obsolete work, including a runaway request, before evaluating the latest draft.
    if (this.busy) { this.worker?.terminate(); this.worker = null }
    let worker: Worker
    try { worker = this.worker ?? new Worker(new URL("./notebook.worker.ts", import.meta.url), {type: "module"}) }
    catch { this.dispose(); this.fail("Calculations couldn't start — allow workers for this site and reload"); return }
    this.busy = true
    this.worker = worker
    const failed = () => {
      if (id !== this.version) return
      this.dispose()
      this.fail("Calculation stopped — simplify this notebook or split it into smaller notebooks")
    }
    worker.onerror = (event) => { event.preventDefault(); failed() }
    worker.onmessage = (event) => {
      if (id !== this.version) return
      if (this.timer) clearTimeout(this.timer)
      this.timer = null
      this.busy = false
      this.receive(event.data as Response)
    }
    this.timer = setTimeout(failed, 3000)
    try { worker.postMessage(input) } catch { failed() }
  }
  dispose() {
    ++this.version
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.worker?.terminate()
    this.worker = null
    this.busy = false
  }
}
