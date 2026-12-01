// From Sandboard by Scott Sun (https://github.com/scottstts/Sandboard), GPL-3.0-only.
// Modified for Bella Vista Antipaxos, 2026-12-01: binds to the 404 page's markup (NotFound.astro) instead of writing
// its own, and adds the sound switch.
export type InterfaceElements = {
  canvas: HTMLCanvasElement
  overlay: HTMLElement
  status: HTMLElement
  radius: HTMLInputElement
  reset: HTMLButtonElement
  sound: HTMLButtonElement | null
}

export function bindInterface(root: HTMLElement): InterfaceElements | null {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-sand-canvas]')
  const overlay = root.querySelector<HTMLElement>('[data-sand-overlay]')
  const status = root.querySelector<HTMLElement>('[data-sand-status]')
  const radius = root.querySelector<HTMLInputElement>('[data-sand-finger]')
  const reset = root.querySelector<HTMLButtonElement>('[data-sand-reset]')
  if (!canvas || !overlay || !status || !radius || !reset) return null
  return { canvas, overlay, status, radius, reset, sound: root.querySelector<HTMLButtonElement>('[data-sand-sound]') }
}
