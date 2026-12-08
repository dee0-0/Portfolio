/* Pointer.

   A hairline ring that eases toward the pointer with a dot pinned to the exact position. The
   dot is what you aim with, so it never lags; the ring is the only thing carrying momentum,
   which is what keeps this from feeling like the laggy blob every template ships. The ring
   also reports what is under it: it opens over anything clickable, carries a word over the
   project rows, and collapses to a caret over body copy so the text affordance is not lost
   when the native cursor is hidden.

   It is a separate module from main.js because the legal pages load it without the scroll
   engine. */

const root = document.documentElement;
const cursor = document.querySelector("#cursor");
const label = cursor?.querySelector(".cursor__label");

const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const INTERACTIVE = 'a[href], button, [role="button"], summary, label, input, select, textarea';
const TEXTUAL = "p, h1, h2, h3, h4, li, dt, dd, time, blockquote, figcaption, code";
const STATES = ["is-link", "is-label", "is-text"];

/* How much of the remaining gap the ring closes each frame. Higher is tighter: below about
   .15 the ring reads as broken rather than weighted. */
const EASE = 0.22;

let pointerX = -200;
let pointerY = -200;
let ringX = -200;
let ringY = -200;
let enabled = false;
let running = false;
let visible = false;
let lastTarget = null;
let state = "";
let labelSource = null;

function frame() {
  ringX += (pointerX - ringX) * EASE;
  ringY += (pointerY - ringY) * EASE;

  // Snap and stop once the gap is under a pixel, so an idle pointer costs nothing.
  if (Math.abs(pointerX - ringX) < 0.1 && Math.abs(pointerY - ringY) < 0.1) {
    ringX = pointerX;
    ringY = pointerY;
    running = false;
  }

  cursor.style.setProperty("--px", `${pointerX.toFixed(1)}px`);
  cursor.style.setProperty("--py", `${pointerY.toFixed(1)}px`);
  cursor.style.setProperty("--tx", `${ringX.toFixed(2)}px`);
  cursor.style.setProperty("--ty", `${ringY.toFixed(2)}px`);

  if (running) requestAnimationFrame(frame);
}

function run() {
  if (running) return;
  running = true;
  requestAnimationFrame(frame);
}

function setState(node) {
  const interactive = node?.closest?.(INTERACTIVE) ?? null;
  const labelled = interactive?.closest?.("[data-cursor-label]") ?? null;

  let next = "";
  if (labelled) next = "is-label";
  else if (interactive) next = "is-link";
  else if (node?.closest?.(TEXTUAL)) next = "is-text";

  if (next !== state) {
    cursor.classList.remove(...STATES);
    if (next) cursor.classList.add(next);
    state = next;
  }

  // Tracked separately from the state: moving from one labelled target to another leaves the
  // state identical, and bailing out on that alone left the previous word in place. The text is
  // deliberately not cleared on the way out, so it does not blank mid-fade.
  if (labelled !== labelSource) {
    if (labelled && label) label.textContent = labelled.dataset.cursorLabel;
    labelSource = labelled;
  }
}

function onPointerMove(event) {
  if (event.pointerType && event.pointerType !== "mouse") return;
  pointerX = event.clientX;
  pointerY = event.clientY;
  if (!enabled) return;

  if (!visible) {
    // Place the ring where the pointer already is, or it flies in from the corner on load.
    ringX = pointerX;
    ringY = pointerY;
    visible = true;
    cursor.classList.add("is-on");
  }

  if (event.target !== lastTarget) {
    lastTarget = event.target;
    setState(event.target);
  }

  run();
}

/* Scrolling moves the page out from under a stationary pointer, so the state has to be
   re-tested from the pointer's position rather than waiting for the next pointermove. The
   hit test forces layout, so it runs at most once a frame. */
let recheckQueued = false;

function recheck() {
  if (!enabled || !visible || recheckQueued) return;
  recheckQueued = true;
  requestAnimationFrame(() => {
    recheckQueued = false;
    const node = document.elementFromPoint(pointerX, pointerY);
    lastTarget = node;
    setState(node);
  });
}

function hide() {
  visible = false;
  lastTarget = null;
  state = "";
  labelSource = null;
  cursor?.classList.remove("is-on", "is-down", ...STATES);
}

function sync() {
  enabled = Boolean(cursor) && finePointer.matches && !reduceMotion.matches;
  root.classList.toggle("has-cursor", enabled);
  if (!enabled) hide();
}

if (cursor) {
  sync();
  finePointer.addEventListener("change", sync);
  reduceMotion.addEventListener("change", sync);

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  window.addEventListener("pointerdown", () => enabled && cursor.classList.add("is-down"), { passive: true });
  window.addEventListener("pointerup", () => cursor.classList.remove("is-down"), { passive: true });
  window.addEventListener("blur", hide);
  document.addEventListener("pointerleave", hide);

  window.addEventListener("scroll", recheck, { passive: true });
}
