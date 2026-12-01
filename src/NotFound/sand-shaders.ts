// The beach's shaders (SandElement), one full-screen triangle a pass. The sand is a height in CSS pixels (R) and a
// wetness (G): PRESS digs and washes it, FLUX and SETTLE slump it to its angle of repose, RENDER lights it.

export const VERTEX = `#version 300 es
in vec2 aPosition;
out vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;

// The sea's edge, as a share of the screen's height from the bottom: where it has reached, wandering on three slow
// swells. The simulation and the picture share it, so the sand gets wet exactly where the water is drawn.
const SHORE = `
float shoreAt(float x, float reach, float time) {
  return reach
    + 0.022 * sin(x * 17.0 + time * 1.3)
    + 0.013 * sin(x * 8.5 - time * 0.8 + 1.7)
    + 0.009 * sin(x * 4.3 + time * 0.55 + 0.4);
}`;

// A finger pressed along A to B: under it the sand goes down to the finger's round tip, beside it the sand it moved
// heaps up, a little more in front of the way it goes. While the sea covers the sand it smooths it and wets it, and
// out of the water it dries.
export const PRESS = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outState;

uniform sampler2D uState;
uniform vec2 uSize;
uniform vec2 uFrom;
uniform vec2 uTo;
uniform float uRadius;
uniform float uDepth;
uniform float uPress;
uniform float uReach;
uniform float uTime;
uniform float uDry;
uniform float uSmooth;
${SHORE}

void main() {
  vec4 state = texture(uState, vUv);
  float height = state.r;
  float wet = state.g;

  if (uPress > 0.0) {
    vec2 p = vUv * uSize;
    vec2 ba = uTo - uFrom;
    float along = clamp(dot(p - uFrom, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
    float d = length(p - uFrom - ba * along);

    if (d < uRadius) {
      float tip = -uDepth * sqrt(1.0 - (d / uRadius) * (d / uRadius));
      height = min(height, tip);
    } else if (d < uRadius * 1.7) {
      vec2 away = normalize(p - uTo + 1e-4);
      vec2 heading = length(ba) > 1e-3 ? normalize(ba) : vec2(0.0);
      float front = 0.65 + 0.35 * max(dot(away, heading), 0.0);
      float ring = 1.0 - smoothstep(uRadius, uRadius * 1.7, d);
      float moved = mix(0.4, 1.0, min(length(ba) / uRadius, 1.0)) * uPress;

      height = max(height, min(height + uDepth * 0.42 * ring * front * moved, uDepth * 0.55));
    }
  }

  float shore = shoreAt(vUv.x, uReach, uTime);
  float under = smoothstep(shore, shore - 0.03, vUv.y);

  height *= 1.0 - uSmooth * under;
  wet = max(wet - uDry, under);

  outState = vec4(height, wet, 0.0, 1.0);
}`;

// How much sand leaves each cell for each of its eight neighbours this step: whatever a slope holds beyond the angle
// sand rests at, shared out, a little at a time so it settles rather than jumps.
export const FLUX = `#version 300 es
precision highp float;

in vec2 vUv;
layout(location = 0) out vec4 outAxial;
layout(location = 1) out vec4 outDiagonal;

uniform sampler2D uState;
uniform vec2 uSize;
uniform float uRepose;
uniform float uRate;

float heightAt(vec2 offset) {
  return texture(uState, vUv + offset / uSize).r;
}

void main() {
  float here = heightAt(vec2(0.0));
  vec4 axial = vec4(heightAt(vec2(-1.0, 0.0)), heightAt(vec2(1.0, 0.0)), heightAt(vec2(0.0, -1.0)), heightAt(vec2(0.0, 1.0)));
  vec4 diagonal = vec4(heightAt(vec2(-1.0, -1.0)), heightAt(vec2(1.0, 1.0)), heightAt(vec2(1.0, -1.0)), heightAt(vec2(-1.0, 1.0)));
  vec4 overAxial = max(here - axial - uRepose, 0.0);
  vec4 overDiagonal = max(here - diagonal - uRepose * 1.41421356, 0.0);
  float total = dot(overAxial, vec4(1.0)) + dot(overDiagonal, vec4(1.0));
  float steepest = max(max(max(overAxial.x, overAxial.y), max(overAxial.z, overAxial.w)), max(max(overDiagonal.x, overDiagonal.y), max(overDiagonal.z, overDiagonal.w)));
  float scale = total > 0.0 ? uRate * steepest / total : 0.0;

  outAxial = overAxial * scale;
  outDiagonal = overDiagonal * scale;
}`;

// The sand moves: each cell loses what it sends and gains what its neighbours send it.
export const SETTLE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outState;

uniform sampler2D uState;
uniform sampler2D uAxial;
uniform sampler2D uDiagonal;
uniform vec2 uSize;

void main() {
  vec4 state = texture(uState, vUv);
  vec2 cell = 1.0 / uSize;
  vec2 p = vUv * uSize;
  // At the screen's edge the clamped texture would hand a cell its own flux back as a neighbour's.
  float left = step(1.0, p.x);
  float right = step(p.x, uSize.x - 1.0);
  float below = step(1.0, p.y);
  float above = step(p.y, uSize.y - 1.0);
  float sent = dot(texture(uAxial, vUv), vec4(1.0)) + dot(texture(uDiagonal, vUv), vec4(1.0));
  // Each neighbour's share for this cell is the channel pointing back here: the left one's «right», and so on.
  float received = texture(uAxial, vUv + vec2(-cell.x, 0.0)).y * left
    + texture(uAxial, vUv + vec2(cell.x, 0.0)).x * right
    + texture(uAxial, vUv + vec2(0.0, -cell.y)).w * below
    + texture(uAxial, vUv + vec2(0.0, cell.y)).z * above
    + texture(uDiagonal, vUv + vec2(-cell.x, -cell.y)).y * left * below
    + texture(uDiagonal, vUv + vec2(cell.x, cell.y)).x * right * above
    + texture(uDiagonal, vUv + vec2(cell.x, -cell.y)).w * right * below
    + texture(uDiagonal, vUv + vec2(-cell.x, cell.y)).z * left * above;

  outState = vec4(state.r - sent + received, state.g, 0.0, 1.0);
}`;

// The wind's ripples and the grain's relief, drawn once per size into their own texture.
export const BASE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform float uCss;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  vec2 q = vUv * uResolution * uCss;
  float wander = noise(q * 0.0035) * 7.0 + noise(q * 0.012) * 1.6;
  float ridge = sin(q.y * 0.082 + q.x * 0.014 + wander);
  float strength = 0.3 + 0.7 * noise(q * 0.0028 + 7.3);
  float grain = noise(q * 0.9) * 0.16 + noise(q * 0.35) * 0.12;

  outColor = vec4(ridge * 0.45 * strength + noise(q * 0.06) * 0.2 + grain, 0.0, 0.0, 1.0);
}`;

// The beach as seen, lit low from the top left: the sand's own slopes, the shade a groove's far wall casts into it,
// cavities a little darker, a speckle of light and dark grains, a few grains that glint, the palm's shadow; then the
// wet sand, and the sea with its foam where the wave has reached.
export const RENDER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uState;
uniform sampler2D uBase;
uniform sampler2D uShadow;
uniform vec2 uResolution;
uniform float uCss;
uniform float uTime;
uniform vec4 uShadowBox;
uniform float uShadowOn;
uniform float uReach;
uniform float uWater;
${SHORE}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float heightAt(vec2 uv) {
  return texture(uBase, uv).r + texture(uState, uv).r;
}

void main() {
  vec2 texel = 1.0 / uResolution;
  vec2 q = vUv * uResolution * uCss;
  vec3 sun = normalize(vec3(-0.62, 0.55, 0.56));

  // The sea first: where it lies, how deep, and the bent view of the sand through it.
  float shore = shoreAt(vUv.x, uReach, uTime);
  float depth = clamp((shore - vUv.y) / 0.35, 0.0, 1.0) * uWater;
  vec2 ripple = vec2(noise(q * 0.02 + uTime * 0.6), noise(q * 0.02 - uTime * 0.5 + 3.7)) - 0.5;
  vec2 uv = vUv + ripple * 0.006 * depth;

  float h = heightAt(uv);
  float dx = (heightAt(uv + vec2(texel.x, 0.0)) - heightAt(uv - vec2(texel.x, 0.0))) / (2.0 * uCss);
  float dy = (heightAt(uv + vec2(0.0, texel.y)) - heightAt(uv - vec2(0.0, texel.y))) / (2.0 * uCss);
  vec3 normal = normalize(vec3(-dx, -dy, 1.0));
  float diffuse = max(dot(normal, sun), 0.0);

  // Shade: walk towards the sun over the sand; any ridge higher than the ray hides it.
  float lit = 1.0;
  vec2 toward = normalize(sun.xy) * texel / uCss;

  for (int i = 1; i <= 12; i++) {
    float run = float(i) * 2.2;
    float rise = run * sun.z / length(sun.xy);
    float over = heightAt(uv + toward * run) - (h + rise);

    lit = min(lit, 1.0 - smoothstep(0.0, 1.2, over));
  }

  // Cavities: lower than the sand around them.
  vec2 reach = 6.0 * texel / uCss;
  float around = (heightAt(uv + vec2(reach.x, 0.0)) + heightAt(uv - vec2(reach.x, 0.0)) + heightAt(uv + vec2(0.0, reach.y))
    + heightAt(uv - vec2(0.0, reach.y))) * 0.25;
  float cavity = clamp((around - h) * 0.12, 0.0, 0.35);

  vec3 pale = vec3(0.93, 0.86, 0.72);
  vec3 deep = vec3(0.83, 0.74, 0.58);
  vec3 sand = mix(pale, deep, 0.5 * noise(q * 0.01) + 0.25 * noise(q * 0.045));
  float grain = hash(floor(q * 1.4));

  if (grain > 0.965) {
    sand *= 0.8 + 0.12 * hash(floor(q * 1.4) + 3.1);
  } else if (grain < 0.03) {
    sand = mix(sand, vec3(1.0, 0.98, 0.94), 0.45);
  }

  // Flat sand sits at its own colour; slopes to the sun brighten it, slopes away and shade darken it.
  float shade = 0.6 + 0.4 * diffuse / sun.z * mix(0.5, 1.0, lit);
  vec3 color = sand * shade * (1.0 - cavity);

  if (uShadowOn > 0.5) {
    vec2 sway = vec2(sin(uTime * 0.33) * 0.005, cos(uTime * 0.27) * 0.004);
    vec2 suv = (vUv - uShadowBox.xy) / uShadowBox.zw + sway;
    vec2 edge = smoothstep(vec2(0.0), vec2(0.06), suv) * smoothstep(vec2(1.0), vec2(0.94), suv);
    float leaves = textureLod(uShadow, clamp(suv, 0.0, 1.0), 2.2).a * edge.x * edge.y;

    // Shade under an open sky is cooler than the sunlit sand around it.
    color *= mix(vec3(1.0), vec3(0.66, 0.68, 0.76), leaves * 0.85);
  }

  // A few grains catch the sun at their own tilt, coming and going as the light breathes.
  vec2 cell = floor(q * 0.5);
  float pick = hash(cell + 17.3);

  if (pick > 0.9965) {
    vec3 tilt = normalize(normal + (vec3(hash(cell + 1.1), hash(cell + 2.2), 1.0) - vec3(0.5, 0.5, 0.0)) * 0.9);
    vec3 halfway = normalize(sun + vec3(0.0, 0.0, 1.0) + vec3(sin(uTime * 0.7) * 0.06, cos(uTime * 0.5) * 0.06, 0.0));
    float glint = pow(max(dot(tilt, halfway), 0.0), 180.0);
    float inGrain = 1.0 - smoothstep(0.15, 0.5, length(fract(q * 0.5) - 0.5));

    color += vec3(1.0, 0.97, 0.88) * glint * inGrain * lit * 1.6;
  }

  // Wet sand: darker, cooler and a little glossy, drying as it goes.
  float wet = texture(uState, uv).g;
  color = mix(color, color * vec3(0.66, 0.64, 0.62), wet * 0.85);
  color += vec3(0.9, 0.92, 0.95) * pow(max(dot(reflect(-sun, normal), vec3(0.0, 0.0, 1.0)), 0.0), 40.0) * wet * 0.25;

  // The wash: a thin sheet of clear water, the sand plain through it, tinted aqua and a little more so further in,
  // with the sky's sheen, light netted on the sand below, and a ragged lip of foam.
  if (uWater > 0.0) {
    float toEdge = shore - vUv.y;
    float inside = smoothstep(0.0, 0.005, toEdge) * uWater;
    vec3 tint = mix(vec3(0.80, 0.93, 0.91), vec3(0.42, 0.70, 0.73), depth);

    color = mix(color, color * tint * 1.06, inside);

    float swell = noise(q * vec2(0.004, 0.011) + vec2(0.0, -uTime * 0.35));

    color += vec3(0.9, 0.97, 1.0) * inside * (0.04 + 0.07 * swell);

    float netA = noise(q * 0.03 + vec2(uTime * 0.42, uTime * 0.25));
    float netB = noise(q * 0.051 - vec2(uTime * 0.31, -uTime * 0.22) + 4.1);
    float caustic = pow(max(1.0 - abs(netA - netB) * 3.0, 0.0), 6.0);

    color += vec3(1.0, 0.98, 0.9) * caustic * 0.14 * inside * (1.0 - 0.6 * depth);

    float lace = noise(q * 0.06 + vec2(0.0, uTime * 0.6)) * 0.6 + noise(q * 0.18 - uTime * 0.4) * 0.4;
    float lip = exp(-pow((toEdge - 0.004) / 0.007, 2.0)) * smoothstep(-0.002, 0.002, toEdge);
    float trail = smoothstep(0.006, 0.02, toEdge) * (1.0 - smoothstep(0.03, 0.09, toEdge)) * smoothstep(0.64, 0.8, lace);
    float foam = clamp(lip * (0.5 + 0.5 * lace) + trail * 0.3, 0.0, 1.0) * uWater;

    color = mix(color, vec3(0.97, 0.97, 0.95), foam * 0.92);
  }

  outColor = vec4(pow(color, vec3(0.96)), 1.0);
}`;
