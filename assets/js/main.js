import Lenis from "lenis";
import "./cursor.js";

const root = document.documentElement;
const filmLayers = [...document.querySelectorAll(".film__layer")];
const dissolveCanvas = document.querySelector("#film-dissolve");
const linesCanvas = document.querySelector("#film-lines");
const menuButton = document.querySelector(".menu-toggle");
const siteNav = document.querySelector("#site-nav");
const mainContent = document.querySelector("#main-content");
const sceneNodes = [...document.querySelectorAll(".track-section, .scene")];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

let lenis = null;
let frameRequested = false;

// How far each scene pushes in across its own stretch of scroll. The source stills are 1376px
// wide, so past roughly 1.6x they start to soften — the drama comes from the crossfades and the
// drift instead of from zoom depth.
const SCENE_ZOOM = 0.58;
// Sideways/vertical travel per scene, alternating direction so the camera never feels railed.
const SCENE_DRIFT = 3.2;
// Fraction of a scene spent handing over to the next one.
const CROSSFADE = 0.34;

const smoothstep = (t) => t * t * (3 - 2 * t);

// 8x8 ordered-dither matrix. Each cell is the brightness at which that pixel flips on, so
// sweeping one threshold across the whole grid makes the picture break into chunks rather
// than fade evenly. The mask is built at a fraction of screen size and scaled up without
// smoothing, which is what keeps the dots coarse instead of turning into grain.
const BAYER = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];
const DISSOLVE_SCALE = 10; // mask resolution divisor; larger means coarser dots

const maskCanvas = document.createElement("canvas");
const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });

function buildDissolveMask(w, h, amount) {
  const mw = Math.max(1, Math.ceil(w / DISSOLVE_SCALE));
  const mh = Math.max(1, Math.ceil(h / DISSOLVE_SCALE));
  if (maskCanvas.width !== mw || maskCanvas.height !== mh) {
    maskCanvas.width = mw;
    maskCanvas.height = mh;
  }
  const image = maskCtx.createImageData(mw, mh);
  const data = image.data;
  for (let y = 0; y < mh; y += 1) {
    for (let x = 0; x < mw; x += 1) {
      // Bias the threshold diagonally so the scene comes apart from one corner
      // instead of everywhere at once.
      const sweep = (x / mw) * 0.45 + (1 - y / mh) * 0.55;
      const threshold = BAYER[(y % 8) * 8 + (x % 8)] / 64;
      const keep = amount * 1.6 - 0.3 < threshold * 0.85 + sweep * 0.5;
      const i = (y * mw + x) * 4;
      data[i + 3] = keep ? 255 : 0;
    }
  }
  maskCtx.putImageData(image, 0, 0);
  return maskCanvas;
}

// Where an object-fit:cover image lands once the layer's own transform is applied.
// This has to match the CSS exactly or the picture jumps the moment the canvas takes over:
// transforms resolve right to left, so the drift happens first and the zoom scales the
// already-drifted box about the element's centre. The drift percentages are relative to the
// element box (the viewport), not to the oversized cover rect.
function coverRect(img, w, h, scale, dxPercent, dyPercent) {
  const ratio = (img.naturalWidth || 16) / (img.naturalHeight || 9);
  let cw = w;
  let ch = w / ratio;
  if (ch < h) {
    ch = h;
    cw = h * ratio;
  }
  const x = (w - cw) / 2 + (dxPercent / 100) * w;
  const y = (h - ch) / 2 + (dyPercent / 100) * h;
  return {
    x: w / 2 + (x - w / 2) * scale,
    y: h / 2 + (y - h / 2) * scale,
    w: cw * scale,
    h: ch * scale,
  };
}

function createLenis() {
  if (reduceMotion.matches || lenis) return;
  lenis = new Lenis({
    duration: 1.05,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    syncTouch: false,
    wheelMultiplier: 0.9,
  });
  const lenisFrame = (time) => {
    lenis?.raf(time);
    requestAnimationFrame(lenisFrame);
  };
  requestAnimationFrame(lenisFrame);
  lenis.on("scroll", requestFrame);
}

function destroyLenis() {
  lenis?.destroy();
  lenis = null;
}

function documentProgress() {
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  return clamp(window.scrollY / max);
}

function sceneProgress(node) {
  const rect = node.getBoundingClientRect();
  const range = Math.max(1, rect.height - window.innerHeight);
  return clamp(-rect.top / range);
}

function setSceneProgress() {
  // Read every rect before writing any. Interleaving the two forced a synchronous layout
  // per scene, so a four-scene page paid for four layouts on every scroll frame.
  const progress = sceneNodes.map(sceneProgress);
  for (let i = 0; i < sceneNodes.length; i += 1) {
    sceneNodes[i].style.setProperty("--p", progress[i].toFixed(4));
  }
}

function renderFilm(progress) {
  if (!filmLayers.length) return;

  if (reduceMotion.matches) {
    // No travel: show whichever scene belongs to this part of the page, flat.
    const index = Math.min(filmLayers.length - 1, Math.floor(progress * filmLayers.length));
    filmLayers.forEach((layer, i) => {
      layer.style.opacity = i === index ? "1" : "0";
      layer.style.setProperty("--s", "1");
      layer.style.setProperty("--dx", "0px");
      layer.style.setProperty("--dy", "0px");
    });
    clearDissolve();
    return;
  }

  // Continuous position through the stack: 0 = first scene, N-1 = last.
  const pos = progress * (filmLayers.length - 1);
  const current = Math.min(filmLayers.length - 1, Math.floor(pos));
  const t = pos - current;

  // The handover only begins in the last third of a scene, so the incoming still never
  // sits at half opacity over the outgoing one — that dip is what makes crossfades look cheap.
  const handover = t <= 1 - CROSSFADE ? 0 : smoothstep((t - (1 - CROSSFADE)) / CROSSFADE);
  const dissolving = handover > 0 && current + 1 < filmLayers.length;

  for (let i = 0; i < filmLayers.length; i += 1) {
    const layer = filmLayers[i];
    let opacity = 0;
    let travel = 0;

    if (i === current) {
      // Once the handover starts the outgoing scene is drawn on the dissolve canvas
      // instead, so it can break apart on top of the one arriving underneath.
      opacity = dissolving ? 0 : 1;
      travel = t;
    } else if (i === current + 1) {
      opacity = dissolving ? 1 : 0;
      // The arriving scene is already moving when it appears, so the eye reads one
      // continuous push rather than a new picture being laid on top.
      travel = handover * 0.18;
    }

    if (opacity === 0 && layer.style.opacity === "0") continue;

    const eased = smoothstep(Math.min(1, travel));
    const direction = i % 2 === 0 ? 1 : -1;
    layer.style.opacity = opacity.toFixed(3);
    layer.style.setProperty("--s", (1 + eased * SCENE_ZOOM).toFixed(4));
    layer.style.setProperty("--dx", `${(eased - 0.5) * SCENE_DRIFT * direction}%`);
    layer.style.setProperty("--dy", `${(eased - 0.5) * SCENE_DRIFT * 0.45 * -direction}%`);
  }

  if (dissolving) {
    const eased = smoothstep(Math.min(1, t));
    const direction = current % 2 === 0 ? 1 : -1;
    drawDissolve(
      filmLayers[current],
      1 + eased * SCENE_ZOOM,
      (eased - 0.5) * SCENE_DRIFT * direction,
      (eased - 0.5) * SCENE_DRIFT * 0.45 * -direction,
      handover,
    );
  } else {
    clearDissolve();
  }
}

function sizeCanvas(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  return { ctx: canvas.getContext("2d"), dpr, w, h };
}

let dissolveDirty = false;

function clearDissolve() {
  if (!dissolveCanvas || !dissolveDirty) return;
  const { ctx, dpr, w, h } = sizeCanvas(dissolveCanvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  dissolveDirty = false;
}

function drawDissolve(img, scale, dx, dy, amount) {
  if (!dissolveCanvas || !img.complete || !img.naturalWidth) return;
  const { ctx, dpr, w, h } = sizeCanvas(dissolveCanvas);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, w, h);

  const rect = coverRect(img, w, h, scale, dx, dy);
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);

  // Punch the dither through the scene we just drew. Nearest-neighbour on the upscale is
  // what keeps the holes as blocks rather than softening them into noise.
  const mask = buildDissolveMask(w, h, amount);
  ctx.globalCompositeOperation = "destination-in";
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(mask, 0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = "source-over";
  dissolveDirty = true;
}

// Depth carousel for the stack list, modelled on the way pear.no stages its FAQ: the items
// sit on a ring in perspective and focus is carried by depth of field rather than by fading
// things out. Measured from that page, their three depth bands run blur 0 / 1.5 / 4px with
// z-index 100 / 65 / 10. The blur here is gentler because these are skills a reader may want
// to scan, not questions they click one at a time.
const stackList = document.querySelector(".stack-list");
const stackItems = stackList ? [...stackList.children] : [];
const RING_RADIUS = 300;
const RING_LIFT = 66; // vertical gap between rows, fixed by index

function renderStack() {
  if (!stackList || stackItems.length < 2) return;
  const wide = window.innerWidth >= 1000 && !reduceMotion.matches;
  stackList.classList.toggle("is-ring", wide);
  if (!wide) {
    for (const item of stackItems) item.style.cssText = item.style.cssText.replace(/--r[xyzsbo]:[^;]*;?/g, "");
    return;
  }

  const section = stackList.closest(".scene");
  const p = section ? parseFloat(getComputedStyle(section).getPropertyValue("--p")) || 0 : 0;
  const n = stackItems.length;
  // Turn far enough that every item takes a spell at the front, and no further.
  const turn = p * ((n - 1) / n) * Math.PI * 2;

  for (let i = 0; i < n; i += 1) {
    const angle = (i / n) * Math.PI * 2 - turn;
    const z = Math.cos(angle);
    const item = stackItems[i];
    // Vertical order is fixed by index, not by the ring. Two items at the same depth would
    // otherwise land on the same line and overlap, and a skills list has to stay readable
    // top to bottom — only depth rotates.
    item.style.setProperty("--rx", `${Math.sin(angle) * 46}px`);
    item.style.setProperty("--ry", `${(i - (n - 1) / 2) * RING_LIFT}px`);
    item.style.setProperty("--rz", `${z * RING_RADIUS}px`);
    item.style.setProperty("--rs", (0.92 + z * 0.08).toFixed(3));
    item.style.setProperty("--rb", `${((1 - z) * 0.85).toFixed(2)}px`);
    item.style.setProperty("--ro", (0.55 + ((z + 1) / 2) * 0.45).toFixed(3));
    item.style.zIndex = String(Math.round((z + 1) * 50));
  }
}

function renderLines(progress) {
  if (!linesCanvas || reduceMotion.matches) return;
  const ctx = linesCanvas.getContext("2d");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = linesCanvas.clientWidth;
  const h = linesCanvas.clientHeight;
  if (linesCanvas.width !== w * dpr || linesCanvas.height !== h * dpr) {
    linesCanvas.width = w * dpr;
    linesCanvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Concentric arcs sweeping out from the centre of the frame, opening up as you travel.
  // Cheap to draw, and it gives the stills a sense of motion they cannot have on their own.
  const cx = w * 0.5;
  const cy = h * 0.52;
  const spread = Math.hypot(w, h) * 0.5;
  ctx.lineWidth = 1;
  for (let i = 0; i < 7; i += 1) {
    const phase = (progress * 1.6 + i / 7) % 1;
    const radius = spread * (0.18 + phase * 0.95);
    const fade = Math.sin(phase * Math.PI);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -0.95, 0.95);
    ctx.strokeStyle = `rgba(255, 150, 70, ${(fade * 0.13).toFixed(3)})`;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI - 0.95, Math.PI + 0.95);
    ctx.strokeStyle = `rgba(255, 255, 255, ${(fade * 0.07).toFixed(3)})`;
    ctx.stroke();
  }
}

function update() {
  frameRequested = false;
  const progress = documentProgress();
  root.style.setProperty("--scroll-progress", progress.toFixed(5));
  setSceneProgress();
  renderFilm(progress);
  renderStack();
  renderLines(progress);
}

function requestFrame() {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(update);
}

function prepareFilm() {
  // Repaint once each still lands, so a slow connection never leaves a gap mid-crossfade.
  for (const layer of filmLayers) {
    if (!layer.complete) layer.addEventListener("load", requestFrame, { once: true });
  }
}

function setMenu(open) {
  menuButton?.setAttribute("aria-expanded", String(open));
  menuButton?.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  siteNav?.classList.toggle("is-open", open);
  document.body.classList.toggle("menu-open", open);
  // opacity:0 + pointer-events:none hides main from sight and mouse but not from Tab, so
  // focus used to walk straight out of the open menu into invisible links.
  if (mainContent) mainContent.inert = open;
}

menuButton?.addEventListener("click", () => setMenu(menuButton.getAttribute("aria-expanded") !== "true"));

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || menuButton?.getAttribute("aria-expanded") !== "true") return;
  setMenu(false);
  menuButton?.focus();
});

for (const anchor of document.querySelectorAll('a[href^="#"]')) {
  anchor.addEventListener("click", (event) => {
    const selector = anchor.getAttribute("href");
    if (!selector || selector === "#") return;
    const target = document.querySelector(selector);
    if (!target) return;
    event.preventDefault();
    setMenu(false);
    if (lenis) lenis.scrollTo(target, { offset: 0, duration: 1.15 });
    else target.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth" });
  });
}

const revealObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("is-visible");
      revealObserver.unobserve(entry.target);
    }
  },
  { threshold: 0.22, rootMargin: "0px 0px -8% 0px" },
);

for (const node of document.querySelectorAll(".reveal")) revealObserver.observe(node);

function updateBernTime() {
  const value = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Zurich",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
  for (const node of document.querySelectorAll("[data-local-time]")) node.textContent = value;
}

updateBernTime();
setInterval(updateBernTime, 30_000);

reduceMotion.addEventListener("change", () => {
  if (reduceMotion.matches) {
    destroyLenis();
    requestFrame();
  } else {
    createLenis();
    requestFrame();
  }
});

window.addEventListener("scroll", requestFrame, { passive: true });
window.addEventListener("resize", requestFrame, { passive: true });

prepareFilm();
createLenis();
setMenu(false);

const ready = document.fonts?.ready ?? Promise.resolve();
Promise.race([ready, new Promise((resolve) => setTimeout(resolve, 700))]).then(() => {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    root.classList.add("is-ready");
    setTimeout(() => root.classList.remove("js", "is-ready"), 1900);
  }));
});

requestFrame();
