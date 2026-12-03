import Lenis from "lenis";

const root = document.documentElement;
const film = document.querySelector("#scroll-film");
const menuButton = document.querySelector(".menu-toggle");
const siteNav = document.querySelector("#site-nav");
const mainContent = document.querySelector("#main-content");
const sceneNodes = [...document.querySelectorAll(".track-section, .scene")];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (start, end, amount) => start + (end - start) * amount;

let lenis = null;
let filmDuration = 15;
let targetFilmTime = 0;
let smoothFilmTime = 0;
let lastFilmWrite = 0;
let frameRequested = false;

// The playhead is intentionally unbounded. Only the value written to the video
// is wrapped, so changing scroll direction always reverses through the same film.
const FILM_PIXELS_PER_SECOND = 280;
const FILM_WRITE_INTERVAL = 24;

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

function writeFilmTime(now) {
  if (!film || reduceMotion.matches || film.readyState < 1) return;
  smoothFilmTime = lerp(smoothFilmTime, targetFilmTime, 0.22);
  if (Math.abs(smoothFilmTime - targetFilmTime) < 0.008) smoothFilmTime = targetFilmTime;

  const cycle = Math.max(0.1, filmDuration - 0.08);
  const wrappedFilmTime = ((smoothFilmTime % cycle) + cycle) % cycle;
  if (now - lastFilmWrite >= FILM_WRITE_INTERVAL && Math.abs(film.currentTime - wrappedFilmTime) > 0.016) {
    film.currentTime = wrappedFilmTime;
    lastFilmWrite = now;
  }
}

function update(now = performance.now()) {
  frameRequested = false;
  const progress = documentProgress();
  root.style.setProperty("--scroll-progress", progress.toFixed(5));
  targetFilmTime = Math.max(0, window.scrollY) / FILM_PIXELS_PER_SECOND;
  setSceneProgress();
  writeFilmTime(now);
  if (!reduceMotion.matches && Math.abs(smoothFilmTime - targetFilmTime) > 0.009) requestFrame();
}

function requestFrame() {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(update);
}

function prepareFilm() {
  if (!film) return;
  film.muted = true;
  film.pause();
  const ready = () => {
    if (Number.isFinite(film.duration) && film.duration > 0) filmDuration = film.duration;
    film.pause();
    smoothFilmTime = Math.max(0, window.scrollY) / FILM_PIXELS_PER_SECOND;
    targetFilmTime = smoothFilmTime;
    if (!reduceMotion.matches) {
      const cycle = Math.max(0.1, filmDuration - 0.08);
      film.currentTime = smoothFilmTime % cycle;
    }
    requestFrame();
  };
  if (film.readyState >= 1) ready();
  else film.addEventListener("loadedmetadata", ready, { once: true });
  film.addEventListener("play", () => film.pause());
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
    film?.pause();
    if (film?.readyState >= 1) film.currentTime = 0;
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
