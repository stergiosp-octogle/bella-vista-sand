/*!
 * Sandboard, copyright Scott Sun (https://github.com/scottstts/Sandboard), modified for Bella Vista Antipaxos.
 * Free software under the GNU General Public License v3.0 only, with no warranty. Source of this version and the
 * licence: https://github.com/stergiosp-octogle/bella-vista-sand
 */
// The 404's way into Sandboard (Bella Vista Antipaxos, 2026-12-01, GPL-3.0-only with the code it starts): binds the
// page's markup, boots the WebGPU sand and hands any failure back, so the page can fall back to its WebGL sand.
import { BootMonitor } from './platform/boot'
import { startSandboard } from './runtime'
import { bindInterface } from './ui/interface'

export function bootSandboard(root: HTMLElement, onFail: (error: Error) => void) {
  const ui = bindInterface(root)
  if (!ui) throw new Error('The sand page is missing its markup.')
  const monitor = new BootMonitor(ui, onFail)
  void monitor.run(async () => {
    monitor.stage('Loading simulation')
    await startSandboard(ui, monitor)
  })
  return monitor
}
