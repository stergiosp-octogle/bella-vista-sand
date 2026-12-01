// From Sandboard by Scott Sun (https://github.com/scottstts/Sandboard), GPL-3.0-only.
// Modified for Bella Vista Antipaxos, 2026-12-01: a failure hands over to the page's WebGL sand (onFail) instead of
// showing a diagnostics panel, and the page can stop the sand when it leaves.
import type { InterfaceElements } from '../ui/interface'

export class BootMonitor {
  private currentStage = 'Starting'
  private failure: Error | undefined
  private stopper: (() => void) | undefined
  private adapter = 'unavailable'
  private readonly ui: InterfaceElements
  private readonly onFail: (error: Error) => void

  constructor(ui: InterfaceElements, onFail: (error: Error) => void) { this.ui = ui; this.onFail = onFail }
  stage(stage: string) { this.assertHealthy(); this.currentStage = stage; this.ui.status.textContent = `${stage}…` }
  setAdapter(description: string) { this.adapter = description }
  setStop(stop: () => void) { this.stopper = stop }
  stop() { this.stopper?.() }
  assertHealthy() { if (this.failure) throw this.failure }

  async run(start: () => Promise<void>) {
    try {
      await start()
      this.assertHealthy()
      this.currentStage = 'Running'
      this.ui.overlay.toggleAttribute('data-ready', true)
      this.ui.overlay.setAttribute('aria-hidden', 'true')
    } catch (error) { this.fail(error) }
  }

  fail(reason: unknown) {
    if (this.failure) return
    const error = reason instanceof Error ? reason : new Error(String(reason))
    this.failure = error
    this.stopper?.()
    console.warn(`[Sandboard: ${this.currentStage}; adapter ${this.adapter}] falling back to WebGL.`, error)
    this.onFail(error)
  }
}
