# Sandboard, in the 404

The sand on the 404 page is **Sandboard** by Scott Sun, <https://github.com/scottstts/Sandboard>, taken at commit
`489cb01e81b11ba575887f7c76760498eb41aaa8` (2026-09-19). It is free software under the GNU General Public License
v3.0 only (`LICENSE` here). This folder, `../SandElement.ts`, `../webgl-sand.ts` and the sand assets in `public/sand/`
make up the 404's sand and are published, as the licence asks, at <https://github.com/stergiosp-octogle/bella-vista-sand>.

The rest of the site is a separate work: nothing outside this page imports this code.

## What changed from upstream

Each changed file says so at its top. In short:

- `ui/interface.ts` binds to the page's own markup (`NotFound.astro`) instead of writing its own, and adds the sound switch.
- `platform/boot.ts` hands a failure to the page, which falls back to its own WebGL sand, instead of showing a diagnostics panel.
- `runtime.ts` and `audio/sound.ts` add the sound switch; `audio/sound.ts` and `render/coconut-shadow.ts` load their
  assets from `/sand/`.
- `audio/sand-worklet.ts` became `public/sand/sand-worklet.js`, a file rather than a `blob:` URL, for the site's CSP.
- `start.ts` (new) is the page's way in; `main.ts`, `style.css` and the tests are not used.

The assets (`beach.mp3`, `wave.mp3`, `coconut_tree.glb`) come from the same repository, which gives no other source for them.

## Updating

Compare upstream's `src/` with this folder, carry the changes over and keep the edits listed above. Biome skips this
folder on purpose, so it stays close to upstream.
