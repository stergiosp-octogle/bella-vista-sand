import { WebglSand } from "./webgl-sand";

// The 404's beach (NotFound.astro): Sandboard's WebGPU sand (./sandboard, GPL-3.0) where the browser has WebGPU, the
// page's own WebGL sand where it has not or where WebGPU fails to start.
type Running = { stop(): void };

export class SandElement extends HTMLElement {
  #sandboard: Running | null = null;
  #webgl: WebglSand | null = null;
  #connected = false;

  connectedCallback() {
    this.#connected = true;

    if (!("gpu" in navigator)) {
      this.#fallBack();

      return;
    }

    // The quiet moment covers the sand while WebGPU starts; without scripts it never shows.
    this.querySelector("[data-sand-overlay]")?.removeAttribute("hidden");
    import("./sandboard/start")
      .then(({ bootSandboard }) => {
        if (this.#connected) {
          this.#sandboard = bootSandboard(this, () => this.#fallBack());
        }
      })
      .catch(() => this.#fallBack());
  }

  disconnectedCallback() {
    this.#connected = false;
    this.#sandboard?.stop();
    this.#sandboard = null;
    this.#webgl?.stop();
    this.#webgl = null;
  }

  #fallBack() {
    if (!this.#connected || this.#webgl) {
      return;
    }

    const canvas = this.querySelector("[data-sand-canvas]");

    this.#sandboard = null;
    // A canvas that has once given a WebGPU context never gives a WebGL one.
    canvas?.replaceWith(canvas.cloneNode(false));

    for (const control of this.querySelectorAll<HTMLInputElement | HTMLButtonElement>("[data-sand-finger], [data-sand-reset]")) {
      control.disabled = false;
    }

    this.#webgl = new WebglSand(this);
    this.#webgl.start();
    this.querySelector("[data-sand-overlay]")?.toggleAttribute("data-ready", true);
  }
}

if (!customElements.get("bv-sand")) {
  customElements.define("bv-sand", SandElement);
}
