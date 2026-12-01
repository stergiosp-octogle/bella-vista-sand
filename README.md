# Bella Vista sand

The sand on the 404 page of [Bella Vista Antipaxos](https://bella-vista-brand.vercel.app/) (a restaurant on
Antipaxos, Greece). It is **Sandboard** by Scott Sun, <https://github.com/scottstts/Sandboard>, taken at commit
`489cb01e81b11ba575887f7c76760498eb41aaa8` and modified, published here as the GNU General Public License v3.0
asks. Like Sandboard, it is free software under the GPL-3.0 only, with no warranty (`LICENSE`).

## What is here

- `src/NotFound/sandboard/`: Sandboard's source, with a note atop each changed file and the changes listed in its
  `README.md`.
- `src/NotFound/SandElement.ts`: the page's custom element. It starts Sandboard where the browser has WebGPU and falls
  back to `webgl-sand.ts` (with `sand-shaders.ts`, `sand-audio.ts` and `sand-palm.ts`) where it has not.
- `src/NotFound/NotFound.astro`: the page's markup. It uses two components of the site (`Icon` and `TextLink`) that
  are not part of this work.
- `public/sand/`: the sounds, the palm's model and the audio worklet, served from `/sand/`.

The site is built with Astro and Vite, which bundle these files into the 404 page's scripts unchanged in substance.
The rest of the site is a separate work and does not use this code.
