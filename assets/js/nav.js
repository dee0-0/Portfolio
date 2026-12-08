/* The nav blob.

   A single white capsule that sits behind whichever nav item is live. It follows the pointer
   while you are over the nav and returns to the section you are actually in when you leave,
   so the nav always answers "where am I" even when nothing is being hovered.

   The current section comes from an observer with the root inset to a single line across the
   middle of the viewport: a section is current exactly while it is crossing that line. That
   is one callback per boundary rather than a measurement every scroll frame, and it needs no
   coordination with the scroll engine. */

const nav = document.querySelector("#site-nav");
const blob = nav?.querySelector(".site-nav__blob");
const links = nav ? [...nav.querySelectorAll("a[href^='#']")] : [];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let current = links[0] ?? null;
let placed = false;

function moveTo(link) {
  if (!link || !blob) return;

  // The capsule is laid out in the nav's own coordinates, so offsetLeft is already the right
  // number: no getBoundingClientRect, and nothing to recompute when the page scrolls.
  blob.style.setProperty("--bx", `${link.offsetLeft}px`);
  blob.style.setProperty("--bw", `${link.offsetWidth}px`);

  for (const other of links) other.classList.toggle("is-lit", other === link);
  nav.classList.add("has-blob");

  if (!placed) {
    placed = true;
    // Let the first placement land without sliding in from the left edge.
    requestAnimationFrame(() => nav.classList.remove("is-placing"));
  }
}

function setCurrent(link) {
  current = link;
  if (!nav.matches(":hover")) moveTo(current);
}

if (nav && blob && links.length) {
  nav.classList.add("is-placing");

  for (const link of links) {
    link.addEventListener("pointerenter", () => moveTo(link));
    // Keyboard users move the blob the same way the pointer does.
    link.addEventListener("focus", () => moveTo(link));
  }
  nav.addEventListener("pointerleave", () => moveTo(current));
  nav.addEventListener("focusout", (event) => {
    if (!nav.contains(event.relatedTarget)) moveTo(current);
  });

  const byId = new Map();
  for (const link of links) {
    const section = document.querySelector(link.getAttribute("href"));
    if (section) byId.set(section, link);
  }

  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) setCurrent(byId.get(entry.target));
      }
    },
    // A one-pixel band across the middle of the viewport.
    { rootMargin: "-50% 0px -50% 0px", threshold: 0 },
  );
  for (const section of byId.keys()) spy.observe(section);

  // Width changes move every item, and the blob is positioned, not laid out.
  window.addEventListener("resize", () => {
    moveTo(links.find((link) => link.classList.contains("is-lit")) ?? current);
  }, { passive: true });

  const ready = document.fonts?.ready ?? Promise.resolve();
  // Measuring before the webfont lands would size the capsule to the fallback's metrics.
  ready.then(() => requestAnimationFrame(() => moveTo(current)));

  if (reduceMotion.matches) blob.style.transition = "opacity .3s ease";
}
