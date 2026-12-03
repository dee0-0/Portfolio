import Lenis from "lenis";

const root = document.documentElement;
const filmLayers = [...document.querySelectorAll(".film__layer")];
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
    return;
  }

  // Continuous position through the stack: 0 = first scene, N-1 = last.
  const pos = progress * (filmLayers.length - 1);
  const current = Math.min(filmLayers.length - 1, Math.floor(pos));
  const t = pos - current;

  // The handover only begins in the last third of a scene, so the incoming still never
  // sits at half opacity over the outgoing one — that dip is what makes crossfades look cheap.
  const handover = t <= 1 - CROSSFADE ? 0 : smoothstep((t - (1 - CROSSFADE)) / CROSSFADE);

  for (let i = 0; i < filmLayers.length; i += 1) {
    const layer = filmLayers[i];
    let opacity = 0;
    let travel = 0;

    if (i === current) {
      opacity = 1;
      travel = t;
    } else if (i === current + 1) {
      opacity = handover;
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
