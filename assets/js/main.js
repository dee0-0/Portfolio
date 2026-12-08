import Lenis from "lenis";
import "./cursor.js";
import "./nav.js";
import "./water.js";

const root = document.documentElement;
const menuButton = document.querySelector(".menu-toggle");
const siteNav = document.querySelector("#site-nav");
const mainContent = document.querySelector("#main-content");
const sceneNodes = [...document.querySelectorAll(".track-section, .scene")];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

let lenis = null;
let frameRequested = false;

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

function update() {
  frameRequested = false;
  root.style.setProperty("--scroll-progress", documentProgress().toFixed(5));
  setSceneProgress();
  renderStack();
}

function requestFrame() {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(update);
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
  if (reduceMotion.matches) destroyLenis();
  else createLenis();
  requestFrame();
});

window.addEventListener("scroll", requestFrame, { passive: true });
window.addEventListener("resize", requestFrame, { passive: true });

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
