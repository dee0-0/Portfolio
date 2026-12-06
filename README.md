# Dee Wittwer Portfolio

A scroll-driven portfolio. Six illustrated scenes sit in a fixed stack behind the
content; scroll position drives their zoom, drift and the dithered dissolve between
them. No video, no framework.

## Stack

- Vite
- JavaScript
- CSS
- Lenis

## How the background works

`public/media/scenes/` holds the six stills, one per section. `renderFilm()` in
`assets/js/main.js` maps scroll progress onto the stack: the current scene scales
and drifts, and in the last third of its stretch it breaks apart through an ordered
dither onto a canvas while the next scene arrives underneath.

The knobs are at the top of `assets/js/main.js`:

| | |
|---|---|
| `SCENE_ZOOM` | how far each scene pushes in |
| `SCENE_DRIFT` | sideways travel per scene |
| `CROSSFADE` | how long the handover lasts |
| `DISSOLVE_SCALE` | dither block size |
| `RING_RADIUS` / `RING_LIFT` | stack carousel depth and row spacing |

Swapping a scene is a file swap: keep the name, keep 16:9. Everything stays legible
because the scrim guarantees the backdrop, not the artwork.

## Local development

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
```

The production output is written to `dist/`.
