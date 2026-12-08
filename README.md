# Dee Wittwer Portfolio

A typographic portfolio on a generative background. The page ships no photography:
the backdrop is a wave simulation that stays black until the pointer drags a wake
through it. No video, no framework, no image assets.

## Stack

- Vite
- JavaScript
- CSS
- Lenis

## How the background works

`assets/js/water.js` runs the damped wave equation over a coarse grid in JS and
hands the height field to a fragment shader, which does the shading. Only the
shading needs to be per pixel; water is low frequency, so a 140-cell grid filtered
up to the viewport is indistinguishable from simulating per pixel and costs a
fraction as much. A finer grid actively looks worse, because the ripples stop
reading as swell and start reading as concentric scratches.

Still water points straight up, so the shader subtracts the flat-surface lighting
baseline. That is what keeps an undisturbed page genuinely black and makes any tilt
toward the light the only thing that produces a highlight. A high specular exponent
cannot do that job: the flat-surface score is nowhere near 1, so every realistic
ripple slope rounds to zero.

The knobs are at the top of `assets/js/water.js`:

| | |
|---|---|
| `GRID_MAX` | longest side of the simulation grid |
| `DAMPING` | how fast a ripple dies |
| `GAIN` | slope to surface angle |
| `PEAK` | brightest the surface may get, in sRGB |
| `AMBIENT_MS` / `AMBIENT_FORCE` | the idle drop, for a motionless visitor |

`PEAK` is a legibility floor, not a taste setting. All the body copy sits directly
on this surface, so the ceiling is set where white type still clears roughly 8:1.

Without WebGL2, or under `prefers-reduced-motion`, the canvas never paints and the
page keeps a flat black background, which is the same design with one fewer
dimension.

## Typography

| | |
|---|---|
| `--display` | Modak, for type meant to be seen before it is read |
| `--sans` | Archivo, for everything that is actually read |
| `--mono` | DM Mono, for labels and metadata |

Modak stands in for [Botch](https://hvnter.net) by HVNTER, which is a paid release.
To use the real face, add the file under `public/fonts/`, declare an `@font-face`
for it, and put it first in `--display` in `assets/css/main.css`.

The second line of every display heading is outlined rather than set in a second
weight. Modak has one weight and no italic, and `font-synthesis` is off, so an
`<em>` would otherwise render identically to the line above it.

## Other knobs

| | |
|---|---|
| `RING_RADIUS` / `RING_LIFT` | stack carousel depth and row spacing, in `assets/js/main.js` |
| `EASE` | how tightly the cursor ring follows, in `assets/js/cursor.js` |

The nav capsule in `assets/js/nav.js` keeps one white blob behind whichever item is
live. It follows the pointer over the nav and returns to the section you are
actually in when you leave. The current section comes from an observer whose root
is inset to a single line across the middle of the viewport, so a section is current
exactly while it crosses that line: one callback per boundary, no measurement on
every scroll frame, and no coordination with the scroll engine.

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
