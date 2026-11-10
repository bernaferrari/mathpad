import {afterEach, beforeEach, expect, it, vi} from "vitest"
import {MathWorkerClient} from "../lib/math/worker-client"

class WorkerStub {
  static all: WorkerStub[] = []
  onmessage?: (event: {data: unknown}) => void
  onerror?: (event: {preventDefault: () => void}) => void
  terminate = vi.fn()
  postMessage = vi.fn()
  constructor() { WorkerStub.all.push(this) }
}
beforeEach(() => { vi.useFakeTimers(); WorkerStub.all = []; vi.stubGlobal("Worker", WorkerStub) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
it("terminates runaway work, ignores stale responses, and recovers on the next request", () => {
  const receive = vi.fn(), fail = vi.fn()
  const client = new MathWorkerClient(receive, fail)
  client.request("runaway")
  const old = WorkerStub.all[0]
  client.request("replacement")
  vi.advanceTimersByTime(80)
  expect(old.terminate).toHaveBeenCalledOnce()
  old.onmessage?.({data: "stale answer"})
  expect(receive).not.toHaveBeenCalled()
  WorkerStub.all[1].onmessage?.({data: 42})
  expect(receive).toHaveBeenCalledWith(42)
  client.request("stalled")
  vi.advanceTimersByTime(3000)
  expect(fail).toHaveBeenCalledOnce()
  expect(WorkerStub.all[1].terminate).toHaveBeenCalledOnce()
  client.request("recovered")
  WorkerStub.all[2].onmessage?.({data: 7})
  expect(receive).toHaveBeenLastCalledWith(7)
  client.dispose()
})


it("keeps the warm worker when a superseded evaluation finishes during the grace period", () => {
  const receive = vi.fn()
  const client = new MathWorkerClient(receive, vi.fn())
  client.request("first")
  client.request("obsolete")
  client.request("newest")
  const worker = WorkerStub.all[0]
  worker.onmessage?.({data: "stale"})
  expect(worker.terminate).not.toHaveBeenCalled()
  expect(worker.postMessage.mock.calls).toEqual([["first"], ["newest"]])
  expect(receive).not.toHaveBeenCalled()
  worker.onmessage?.({data: "current"})
  expect(receive).toHaveBeenCalledExactlyOnceWith("current")
  vi.advanceTimersByTime(3000)
  expect(WorkerStub.all).toHaveLength(1)
  expect(worker.terminate).not.toHaveBeenCalled()
  client.dispose()
})
