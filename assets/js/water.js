/* The background.

   A black surface that behaves like still water. It shows nothing at rest and reveals itself
   as you move across it: the pointer drags a wake through it, scrolling sends a swell through
   it, and the ripples read as light catching a moving surface rather than as a picture of
   water. Nothing here is a stored asset, which is the point — the page carries no photography
   to go stale or look borrowed.

   The simulation is the standard damped wave equation on a coarse grid in JS, and only the
   shading runs on the GPU. Water is low frequency, so a 200-cell grid stretched over the
   viewport and filtered linearly is indistinguishable from simulating per pixel, and it keeps
   the whole thing off the main thread's critical path. Going finer actively looks worse: a
   ripple then spans so few pixels that the surface reads as concentric scratches rather than
   as swell.

   Without WebGL2 the canvas simply never draws and the page keeps its flat black background,
   which is the same design with one fewer dimension. */

const canvas = document.querySelector("#water");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
/* The surface exists to answer a pointer. With no pointer there is nothing to answer, and a
   wave simulation waking every few seconds to draw a swell nobody caused is a battery cost
   with no payoff, so touch devices get the flat black page instead. */
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");

/* Longest side of the simulation grid. Past roughly 240 the extra detail is invisible once
   the field is filtered up to the viewport, and the per-frame cost starts to show. */
const GRID_MAX = 140;
/* Energy lost per step. Below about .975 ripples die before they cross the screen; above .99
   the surface never settles and the whole thing turns to noise. */
const DAMPING = 0.978;
/* Ceiling on the rendered highlight, in sRGB. The type sits directly on this, so the surface
   is not allowed past the point where white copy drops under roughly 10:1. */
const PEAK = 0.3;
/* Turns the height field’s slope into a useful range of surface angles. Tuned so a pointer
   wake reaches the peak and an ambient drop stays well under it. */
const GAIN = 28;
/* A drop every few seconds so a motionless visitor still reads the surface as a surface. Far
   weaker than anything the pointer does. */
const AMBIENT_MS = 2600;
const AMBIENT_FORCE = 0.1;

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  // v is flipped so row 0 of the grid is the top of the screen.
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
uniform sampler2D uHeight;
uniform vec2 uTexel;
uniform float uPeak;
uniform float uGain;
varying vec2 vUv;

// Fixed, already normalised. z is the value a flat surface scores, and the shading below
// subtracts it.
const vec3 LIGHT = vec3(0.4823, 0.6270, 0.6125);

void main() {
  float hL = texture2D(uHeight, vUv - vec2(uTexel.x, 0.0)).r;
  float hR = texture2D(uHeight, vUv + vec2(uTexel.x, 0.0)).r;
  float hD = texture2D(uHeight, vUv - vec2(0.0, uTexel.y)).r;
  float hU = texture2D(uHeight, vUv + vec2(0.0, uTexel.y)).r;

  // Slope of the surface, which is all the normal needs to be built from. Heights run to a
  // few hundredths, so the gain is what brings a real ripple into a useful range of angles.
  vec2 g = vec2(hR - hL, hU - hD) * uGain;
  vec3 n = normalize(vec3(-g, 1.0));

  // Still water points straight up and therefore already scores LIGHT.z. Subtracting that
  // baseline is what keeps an undisturbed surface genuinely black: only a tilt toward the
  // light produces anything at all. A high specular exponent cannot do this job, because the
  // flat score is nowhere near 1 and so every realistic slope rounds to zero.
  float tilt = max(dot(n, LIGHT) - LIGHT.z, 0.0) / (1.0 - LIGHT.z);
  float spec = tilt * tilt;

  // A trace of light along every slope, not just the crests, so a ripple reads as a whole
  // ring rather than as a pair of disconnected glints.
  float slope = length(g);
  float edge = min(slope * slope, 1.0) * 0.24;

  gl_FragColor = vec4(vec3(min(spec * 0.92 + edge, 1.0) * uPeak), 1.0);
}`;

let gl = null;
let program = null;
let texture = null;
let uTexel = null;

let gw = 0;
let gh = 0;
let current = null;
let previous = null;
let upload = null;

let running = false;
let enabled = false;
let energy = 0;
let lastAmbient = 0;
let pointer = null;

function compile(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? "shader failed");
  }
  return shader;
}

function init() {
  gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return false;

  program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, "aPos");
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  uTexel = gl.getUniformLocation(program, "uTexel");
  gl.uniform1f(gl.getUniformLocation(program, "uPeak"), PEAK);
  gl.uniform1f(gl.getUniformLocation(program, "uGain"), GAIN);
  gl.uniform1i(gl.getUniformLocation(program, "uHeight"), 0);
  return true;
}

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (!w || !h) return;

  // The surface is a soft field with no edges to alias, so it renders at CSS resolution even
  // on a retina display. Shading it at 2x would double the cost for nothing visible.
  canvas.width = w;
  canvas.height = h;
  gl.viewport(0, 0, w, h);

  const scale = GRID_MAX / Math.max(w, h);
  const nw = Math.max(32, Math.round(w * scale));
  const nh = Math.max(32, Math.round(h * scale));
  if (nw === gw && nh === gh) return;

  gw = nw;
  gh = nh;
  current = new Float32Array(gw * gh);
  previous = new Float32Array(gw * gh);
  upload = new Float32Array(gw * gh);
  gl.uniform2f(uTexel, 1 / gw, 1 / gh);
}

/* One drop, with a soft falloff so the grid's own cells never show up as a square. */
function drop(x, y, force, radius = 2.4) {
  if (!current) return;
  const cx = Math.round(x);
  const cy = Math.round(y);
  const r = Math.ceil(radius);
  for (let j = -r; j <= r; j += 1) {
    const yy = cy + j;
    if (yy < 1 || yy >= gh - 1) continue;
    for (let i = -r; i <= r; i += 1) {
      const xx = cx + i;
      if (xx < 1 || xx >= gw - 1) continue;
      const d = Math.hypot(i, j) / radius;
      if (d > 1) continue;
      const falloff = Math.cos(d * Math.PI * 0.5);
      current[yy * gw + xx] -= force * falloff * falloff;
    }
  }
  energy = 1;
}

function step() {
  const w = gw;
  let total = 0;

  for (let y = 1; y < gh - 1; y += 1) {
    const row = y * w;
    for (let x = 1; x < w - 1; x += 1) {
      const i = row + x;
      const value =
        ((current[i - 1] + current[i + 1] + current[i - w] + current[i + w]) * 0.5 - previous[i]) *
        DAMPING;
      previous[i] = value;
      total += value < 0 ? -value : value;
    }
  }

  // Swap, rather than copy: `previous` now holds the new state.
  const swap = current;
  current = previous;
  previous = swap;
  energy = total / (w * gh);
}

function draw() {
  upload.set(current);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, gw, gh, 0, gl.RED, gl.FLOAT, upload);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function frame(time) {
  if (!enabled) {
    running = false;
    return;
  }

  if (time - lastAmbient > AMBIENT_MS) {
    lastAmbient = time;
    drop(1 + Math.random() * (gw - 2), 1 + Math.random() * (gh - 2), AMBIENT_FORCE, 5);
  }

  step();
  draw();

  // Idle out once the surface has gone flat; the next drop wakes it again.
  if (energy < 1e-5 && time - lastAmbient < AMBIENT_MS - 400) {
    running = false;
    return;
  }
  requestAnimationFrame(frame);
}

function wake() {
  if (running || !enabled) return;
  running = true;
  requestAnimationFrame(frame);
}

function toGrid(clientX, clientY) {
  return [(clientX / window.innerWidth) * gw, (clientY / window.innerHeight) * gh];
}

function onPointerMove(event) {
  if (!enabled || !gw) return;
  const [x, y] = toGrid(event.clientX, event.clientY);

  if (pointer) {
    // Lay drops along the path rather than only at the sample points, so a fast sweep leaves
    // a continuous wake instead of a dotted line of separate rings.
    const dx = x - pointer[0];
    const dy = y - pointer[1];
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.min(4, Math.round(distance / 2)));
    const force = Math.min(0.42, 0.06 + distance * 0.03);
    for (let i = 1; i <= steps; i += 1) {
      drop(pointer[0] + (dx * i) / steps, pointer[1] + (dy * i) / steps, force / steps, 4.2);
    }
  }

  pointer = [x, y];
  wake();
}

let lastScroll = 0;

function onScroll() {
  if (!enabled || !gw) return;
  const delta = Math.abs(window.scrollY - lastScroll);
  lastScroll = window.scrollY;
  if (delta < 2) return;
  // A broad, shallow swell from the edge the page is travelling toward.
  drop(Math.random() * gw, Math.random() * gh, Math.min(0.18, delta * 0.003), 7);
  wake();
}

function sync() {
  const next = Boolean(gl) && finePointer.matches && !reduceMotion.matches;
  if (next === enabled) return;
  enabled = next;
  canvas.classList.toggle("is-live", enabled);
  if (enabled) wake();
}

if (canvas && init()) {
  resize();
  sync();
  reduceMotion.addEventListener("change", sync);
  finePointer.addEventListener("change", sync);
  window.addEventListener("resize", () => { resize(); wake(); }, { passive: true });
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
}
