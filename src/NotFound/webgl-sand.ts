import { SandAudio } from "./sand-audio";
import { palmShadow } from "./sand-palm";
import { BASE, FLUX, PRESS, RENDER, SETTLE, VERTEX } from "./sand-shaders";

// The 404's sand where WebGPU is missing (SandElement), on WebGL2: a finger draws, the sand slumps to the angle it
// rests at, Start again sends a wave up the beach. Without WebGL2 and float targets it stays plain sand.
const SIM = 0.5;
const DPR_CAP = 1.5;
const REPOSE = 0.67 / SIM;
const RATE = 0.25;
const RELAX = 4;
const SETTLE_FOR = 1.5;
const RUSH = 1.7;
const HOLD = 0.6;
const RECEDE = 2.5;
const LOW = -0.08;
const HIGH = 1.12;
const DRY = 3.5;
const SMOOTHING = 6;
const KEY_SPEED = 320;
const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

type Point = { x: number; y: number };
type Segment = { from: Point; to: Point };
type Target = { texture: WebGLTexture; buffer: WebGLFramebuffer };
type Flux = { axial: WebGLTexture; diagonal: WebGLTexture; buffer: WebGLFramebuffer };
type Programs = Record<"press" | "flux" | "settle" | "base" | "render", WebGLProgram>;
type Uniforms = Record<string, number | number[]>;

// How far up the screen the wave has run, `seconds` after it set off: fast up the beach and slowing, a moment at the
// top, then drawing back, slowly at first.
function reachAt(seconds: number) {
  if (seconds < RUSH) {
    return LOW + (HIGH - LOW) * (1 - (1 - seconds / RUSH) ** 3);
  }

  if (seconds < RUSH + HOLD) {
    return HIGH;
  }

  const back = Math.min(1, (seconds - RUSH - HOLD) / RECEDE);

  return HIGH - (HIGH - LOW) * (0.5 - 0.5 * Math.cos(Math.PI * back));
}

export class WebglSand {
  #host: HTMLElement;
  #canvas: HTMLCanvasElement | null = null;
  #cursor: HTMLElement | null = null;
  #finger: HTMLInputElement | null = null;
  #sound: HTMLButtonElement | null = null;
  #gl: WebGL2RenderingContext | null = null;
  #programs: Programs | null = null;
  #locations = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  #state: [Target, Target] | null = null;
  #flux: Flux | null = null;
  #base: Target | null = null;
  #shadow: WebGLTexture | null = null;
  #shadowBox = [0, 0, 1, 1];
  #size = { width: 0, height: 0, simWidth: 0, simHeight: 0, dpr: 1 };
  #queue: Segment[] = [];
  #radius = 12;
  #frame = 0;
  #last: number | null = null;
  #start = performance.now() / 1000;
  #wave: number | null = null;
  #wetUntil = 0;
  #settleUntil = 0;
  #travel = 0;
  #pointer: { id: number; last: Point } | null = null;
  #keys = new Set<string>();
  #key: Point | null = null;
  #drawing = false;
  #audio = new SandAudio();
  #reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  #observer: ResizeObserver | null = null;

  constructor(host: HTMLElement) {
    this.#host = host;
  }

  start() {
    this.#canvas = this.#host.querySelector<HTMLCanvasElement>("[data-sand-canvas]");
    this.#cursor = this.#host.querySelector<HTMLElement>("[data-sand-cursor]");
    this.#finger = this.#host.querySelector<HTMLInputElement>("[data-sand-finger]");
    this.#sound = this.#host.querySelector<HTMLButtonElement>("[data-sand-sound]");

    const canvas = this.#canvas;
    const gl = canvas?.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" }) ?? null;

    if (!canvas || !gl || !gl.getExtension("EXT_color_buffer_float")) {
      this.#host.toggleAttribute("data-static", true);

      return;
    }

    this.#gl = gl;

    try {
      this.#programs = {
        press: this.#program(PRESS),
        flux: this.#program(FLUX),
        settle: this.#program(SETTLE),
        base: this.#program(BASE),
        render: this.#program(RENDER),
      };
    } catch {
      this.#gl = null;
      this.#host.toggleAttribute("data-static", true);

      return;
    }

    this.#geometry();
    this.#loadShadow();
    this.#resize();
    this.#observer = new ResizeObserver(() => this.#resize());
    this.#observer.observe(canvas);
    canvas.addEventListener("pointerdown", this.#onDown);
    canvas.addEventListener("pointermove", this.#onMove);
    canvas.addEventListener("pointerup", this.#onUp);
    canvas.addEventListener("pointercancel", this.#onUp);
    canvas.addEventListener("keydown", this.#onKeyDown);
    canvas.addEventListener("keyup", this.#onKeyUp);
    canvas.addEventListener("blur", this.#onBlur);
    this.#finger?.addEventListener("input", this.#onFinger);
    this.#sound?.addEventListener("click", this.#onSound);
    this.#host.querySelector<HTMLButtonElement>("[data-sand-reset]")?.addEventListener("click", this.#onReset);
    document.addEventListener("visibilitychange", this.#onVisibility);
    this.#onFinger();
    this.#frame = requestAnimationFrame(this.#tick);
    this.#host.toggleAttribute("data-live", true);
  }

  stop() {
    const canvas = this.#canvas;

    cancelAnimationFrame(this.#frame);
    this.#observer?.disconnect();
    canvas?.removeEventListener("pointerdown", this.#onDown);
    canvas?.removeEventListener("pointermove", this.#onMove);
    canvas?.removeEventListener("pointerup", this.#onUp);
    canvas?.removeEventListener("pointercancel", this.#onUp);
    canvas?.removeEventListener("keydown", this.#onKeyDown);
    canvas?.removeEventListener("keyup", this.#onKeyUp);
    canvas?.removeEventListener("blur", this.#onBlur);
    this.#finger?.removeEventListener("input", this.#onFinger);
    this.#sound?.removeEventListener("click", this.#onSound);
    this.#host.querySelector<HTMLButtonElement>("[data-sand-reset]")?.removeEventListener("click", this.#onReset);
    document.removeEventListener("visibilitychange", this.#onVisibility);
    this.#audio.dispose();
    this.#gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }

  #program(fragment: string) {
    const gl = this.#gl as WebGL2RenderingContext;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type) as WebGLShader;

      gl.shaderSource(shader, source);
      gl.compileShader(shader);

      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader) ?? "sand shader");
      }

      return shader;
    };
    const program = gl.createProgram() as WebGLProgram;

    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.bindAttribLocation(program, 0, "aPosition");
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? "sand program");
    }

    return program;
  }

  #activate(program: WebGLProgram) {
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook.
    (this.#gl as WebGL2RenderingContext).useProgram(program);
  }

  #uniform(program: WebGLProgram, name: string) {
    let names = this.#locations.get(program);

    if (!names) {
      names = new Map();
      this.#locations.set(program, names);
    }

    if (!names.has(name)) {
      names.set(name, this.#gl?.getUniformLocation(program, name) ?? null);
    }

    return names.get(name) ?? null;
  }

  // One full-screen pass: `program` samples `textures` (one unit each, in order) and draws into `buffer`, or the screen.
  #pass(
    program: WebGLProgram,
    buffer: WebGLFramebuffer | null,
    size: [number, number],
    textures: [string, WebGLTexture | null][],
    uniforms: Uniforms
  ) {
    const gl = this.#gl as WebGL2RenderingContext;

    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.viewport(0, 0, size[0], size[1]);
    this.#activate(program);

    textures.forEach(([name, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(this.#uniform(program, name), unit);
    });

    for (const [name, value] of Object.entries(uniforms)) {
      const location = this.#uniform(program, name);

      if (typeof value === "number") {
        gl.uniform1f(location, value);
      } else if (value.length === 2) {
        gl.uniform2fv(location, value);
      } else {
        gl.uniform4fv(location, value);
      }
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // One triangle that covers the screen, for every pass.
  #geometry() {
    const gl = this.#gl as WebGL2RenderingContext;
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  #texture(width: number, height: number, format: number, filter: number) {
    const gl = this.#gl as WebGL2RenderingContext;
    const texture = gl.createTexture() as WebGLTexture;
    const layout = format === gl.R16F ? gl.RED : gl.RGBA;

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, width, height, 0, layout, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    return texture;
  }

  #target(width: number, height: number, format: number): Target {
    const gl = this.#gl as WebGL2RenderingContext;
    const texture = this.#texture(width, height, format, gl.LINEAR);
    const buffer = gl.createFramebuffer() as WebGLFramebuffer;

    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    return { texture, buffer };
  }

  // The flux goes to two textures at once, the four straight neighbours and the four diagonal ones.
  #fluxTarget(width: number, height: number): Flux {
    const gl = this.#gl as WebGL2RenderingContext;
    const axial = this.#texture(width, height, gl.RGBA16F, gl.NEAREST);
    const diagonal = this.#texture(width, height, gl.RGBA16F, gl.NEAREST);
    const buffer = gl.createFramebuffer() as WebGLFramebuffer;

    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, axial, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, diagonal, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

    return { axial, diagonal, buffer };
  }

  #free(target: Target | null) {
    if (target) {
      this.#gl?.deleteTexture(target.texture);
      this.#gl?.deleteFramebuffer(target.buffer);
    }
  }

  // The palm is drawn on a canvas once; its mipmaps soften it into a shadow.
  #loadShadow() {
    const gl = this.#gl as WebGL2RenderingContext;

    this.#shadow = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.#shadow);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, palmShadow());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // The canvas keeps the large viewport's height, so a phone's bars coming and going leave the drawing alone; a real new
  // size carries the drawing over, stretched to fit.
  #resize() {
    const gl = this.#gl;
    const canvas = this.#canvas;
    const programs = this.#programs;

    if (!gl || !canvas || !programs) {
      return;
    }

    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);

    if (width === this.#size.width && height === this.#size.height) {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    const simWidth = Math.ceil(width * SIM);
    const simHeight = Math.ceil(height * SIM);
    const previous = this.#state;
    const state: [Target, Target] = [
      this.#target(simWidth, simHeight, gl.RGBA16F),
      this.#target(simWidth, simHeight, gl.RGBA16F),
    ];

    this.#size = { width, height, simWidth, simHeight, dpr };
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    if (previous) {
      this.#pass(programs.press, state[0].buffer, [simWidth, simHeight], [["uState", previous[0].texture]], this.#still(0));
      this.#free(previous[0]);
      this.#free(previous[1]);
    }

    this.#state = state;

    if (this.#flux) {
      gl.deleteTexture(this.#flux.axial);
      gl.deleteTexture(this.#flux.diagonal);
      gl.deleteFramebuffer(this.#flux.buffer);
    }

    this.#flux = this.#fluxTarget(simWidth, simHeight);
    this.#free(this.#base);
    this.#base = this.#target(canvas.width, canvas.height, gl.R16F);
    this.#pass(programs.base, this.#base.buffer, [canvas.width, canvas.height], [], {
      uResolution: [canvas.width, canvas.height],
      uCss: 1 / dpr,
    });
    this.#placeShadow();
  }

  // The palm stands just off the top right corner; its crown's shadow reaches into the sand below and to the left.
  #placeShadow() {
    const { width, height } = this.#size;
    const side = Math.min(Math.max(0.75 * Math.max(width, height), 560), 1050);
    const left = width + 40 - 0.72 * side;
    const top = -60 - 0.28 * side;

    this.#shadowBox = [left / width, 1 - (top + side) / height, side / width, side / height];
  }

  // The press pass with no finger and no sea, which only carries the sand over as it is.
  #still(time: number): Uniforms {
    return {
      uSize: [this.#size.simWidth, this.#size.simHeight],
      uFrom: [0, 0],
      uTo: [0, 0],
      uRadius: 1,
      uDepth: 0,
      uPress: 0,
      uReach: -1,
      uTime: time,
      uDry: 0,
      uSmooth: 0,
    };
  }

  #swap() {
    const state = this.#state as [Target, Target];

    this.#state = [state[1], state[0]];
  }

  // The finger's place in the simulation, which is upside down to the page and half its size.
  #toSim(point: Point): number[] {
    return [point.x * SIM, (this.#size.height - point.y) * SIM];
  }

  #press(segment: Segment) {
    const programs = this.#programs;
    const state = this.#state;

    if (!programs || !state) {
      return;
    }

    this.#pass(programs.press, state[1].buffer, [this.#size.simWidth, this.#size.simHeight], [["uState", state[0].texture]], {
      ...this.#still(0),
      uFrom: this.#toSim(segment.from),
      uTo: this.#toSim(segment.to),
      uRadius: this.#radius * SIM,
      uDepth: this.#radius * 0.5,
      uPress: 1,
    });
    this.#swap();
  }

  // The sea over the sand where it has reached: smoothing it and wetting it; and the drying of what it has left.
  #wash(reach: number, time: number, delta: number) {
    const programs = this.#programs;
    const state = this.#state;

    if (!programs || !state) {
      return;
    }

    this.#pass(programs.press, state[1].buffer, [this.#size.simWidth, this.#size.simHeight], [["uState", state[0].texture]], {
      ...this.#still(time),
      uReach: reach,
      uDry: delta / DRY,
      uSmooth: 1 - Math.exp(-SMOOTHING * delta),
    });
    this.#swap();
  }

  // The sand slides off every slope steeper than it holds, a few small steps a frame.
  #relax() {
    const programs = this.#programs;
    const flux = this.#flux;
    const size: [number, number] = [this.#size.simWidth, this.#size.simHeight];

    if (!programs || !flux) {
      return;
    }

    for (let step = 0; step < RELAX; step++) {
      const state = this.#state as [Target, Target];

      this.#pass(programs.flux, flux.buffer, size, [["uState", state[0].texture]], { uSize: size, uRepose: REPOSE, uRate: RATE });
      this.#pass(
        programs.settle,
        state[1].buffer,
        size,
        [
          ["uState", state[0].texture],
          ["uAxial", flux.axial],
          ["uDiagonal", flux.diagonal],
        ],
        { uSize: size }
      );
      this.#swap();
    }
  }

  #render(time: number, reach: number, water: number) {
    const programs = this.#programs;
    const canvas = this.#canvas;

    if (!programs || !canvas || !this.#state || !this.#base) {
      return;
    }

    this.#pass(
      programs.render,
      null,
      [canvas.width, canvas.height],
      [
        ["uState", this.#state[0].texture],
        ["uBase", this.#base.texture],
        ["uShadow", this.#shadow],
      ],
      {
        uResolution: [canvas.width, canvas.height],
        uCss: 1 / this.#size.dpr,
        uTime: time,
        uShadowBox: this.#shadowBox,
        uShadowOn: this.#shadow ? 1 : 0,
        uReach: reach,
        uWater: water,
      }
    );
  }

  #clear() {
    const gl = this.#gl;

    if (!gl) {
      return;
    }

    for (const target of this.#state ?? []) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  #tick = (now: number) => {
    this.#frame = requestAnimationFrame(this.#tick);

    const seconds = now / 1000;
    const delta = Math.min(0.05, seconds - (this.#last ?? seconds));
    const time = this.#reduced.matches ? 0 : seconds - this.#start;
    let reach = LOW;
    let water = 0;

    this.#last = seconds;
    this.#steer(delta);

    const segments = this.#queue.splice(0);

    for (const segment of segments) {
      this.#press(segment);
    }

    if (segments.length) {
      this.#settleUntil = seconds + SETTLE_FOR;
    }

    this.#audio.scrape(delta > 0 ? this.#travel / delta : 0);
    this.#travel = 0;

    if (this.#wave !== null) {
      const elapsed = seconds - this.#wave;

      reach = reachAt(elapsed);
      water = 1;

      if (elapsed >= RUSH + HOLD + RECEDE) {
        this.#wave = null;
        water = 0;
      }
    }

    if (this.#wave !== null || seconds < this.#wetUntil) {
      this.#wash(reach, time, delta);
    }

    if (seconds < this.#settleUntil) {
      this.#relax();
    }

    this.#render(time, reach, water);
  };

  #point(event: PointerEvent): Point {
    const box = this.#canvas?.getBoundingClientRect();

    return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
  }

  #onDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }

    const point = this.#point(event);

    this.#audio.unlock();
    this.#canvas?.setPointerCapture(event.pointerId);
    this.#pointer = { id: event.pointerId, last: point };
    this.#queue.push({ from: point, to: point });
    this.#host.toggleAttribute("data-keyboard", false);
  };

  #onMove = (event: PointerEvent) => {
    const pointer = this.#pointer;

    if (!pointer || event.pointerId !== pointer.id) {
      return;
    }

    const events = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];

    for (const each of events.length ? events : [event]) {
      const point = this.#point(each);

      this.#travel += Math.hypot(point.x - pointer.last.x, point.y - pointer.last.y);
      this.#queue.push({ from: pointer.last, to: point });
      pointer.last = point;
    }
  };

  #onUp = (event: PointerEvent) => {
    if (this.#pointer?.id === event.pointerId) {
      this.#pointer = null;
    }
  };

  // The keyboard's finger: the arrows move it, Space held presses it in, [ and ] change its size, R sends the wave.
  #onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    if (ARROWS.has(event.key) || event.key === " ") {
      event.preventDefault();
      this.#audio.unlock();
      this.#key ??= { x: this.#size.width / 2, y: this.#size.height / 2 };
      this.#host.toggleAttribute("data-keyboard", true);
      this.#placeCursor();
    }

    if (ARROWS.has(event.key)) {
      this.#keys.add(event.key);
    } else if (event.key === " " && !event.repeat && this.#key) {
      this.#drawing = true;
      this.#queue.push({ from: this.#key, to: this.#key });
    } else if (event.key === "[" || event.key === "]") {
      event.preventDefault();
      this.#nudgeFinger(event.key === "]" ? 2 : -2);
    } else if (event.key === "r" || event.key === "R") {
      event.preventDefault();
      this.#onReset();
    }
  };

  #onKeyUp = (event: KeyboardEvent) => {
    this.#keys.delete(event.key);

    if (event.key === " ") {
      this.#drawing = false;
    }
  };

  #onBlur = () => {
    this.#keys.clear();
    this.#drawing = false;
    this.#host.toggleAttribute("data-keyboard", false);
  };

  #steer(delta: number) {
    const key = this.#key;

    if (!key || this.#keys.size === 0) {
      return;
    }

    const x = Number(this.#keys.has("ArrowRight")) - Number(this.#keys.has("ArrowLeft"));
    const y = Number(this.#keys.has("ArrowDown")) - Number(this.#keys.has("ArrowUp"));
    const length = Math.hypot(x, y) || 1;
    const step = KEY_SPEED * delta;
    const next = {
      x: Math.min(Math.max(key.x + (x / length) * step, 0), this.#size.width),
      y: Math.min(Math.max(key.y + (y / length) * step, 0), this.#size.height),
    };

    if (this.#drawing) {
      this.#travel += Math.hypot(next.x - key.x, next.y - key.y);
      this.#queue.push({ from: key, to: next });
    }

    this.#key = next;
    this.#placeCursor();
  }

  #placeCursor() {
    const cursor = this.#cursor;
    const key = this.#key;

    if (!cursor || !key) {
      return;
    }

    cursor.style.width = `${this.#radius * 2}px`;
    cursor.style.height = `${this.#radius * 2}px`;
    cursor.style.transform = `translate(${key.x - this.#radius}px, ${key.y - this.#radius}px)`;
  }

  #nudgeFinger(by: number) {
    const input = this.#finger;

    if (!input) {
      return;
    }

    input.value = String(Math.min(Math.max(Number(input.value) + by, Number(input.min)), Number(input.max)));
    this.#onFinger();
  }

  #onFinger = () => {
    this.#radius = Number(this.#finger?.value) || this.#radius;
    this.#placeCursor();
  };

  #onSound = () => {
    const on = this.#audio.toggle();

    if (on) {
      this.#audio.unlock();
    }

    this.#sound?.setAttribute("aria-pressed", String(on));
  };

  // A wave already on its way finishes first. Without motion the sand is simply smooth again.
  #onReset = () => {
    if (this.#wave !== null) {
      return;
    }

    if (this.#reduced.matches) {
      this.#clear();

      return;
    }

    this.#wave = performance.now() / 1000;
    this.#wetUntil = this.#wave + RUSH + HOLD + RECEDE + DRY + 0.5;
    this.#audio.unlock();
    this.#audio.wave();
  };

  #onVisibility = () => {
    cancelAnimationFrame(this.#frame);

    if (document.visibilityState === "visible") {
      this.#last = null;
      this.#audio.wake();
      this.#frame = requestAnimationFrame(this.#tick);
    } else {
      this.#audio.sleep();
    }
  };
}
