# WOW Week in Alkmaar: landing page prototype

Static landing page for Dutch Seating Company's WOW Week, built from the design brief.
Open `index.html` through any static server (for example `python3 -m http.server` in this folder).

Stack: plain HTML/CSS/JS, GSAP 3.12.5 + ScrollTrigger and Lenis 1.1.13 (vendored in `assets/js`, no build step). The fabric configurator is the one exception: `assets/js/configurator.min.js` is a Three.js bundle built from `../configurator-src` (see below).
Font: Google Sans Flex (Google Fonts, variable: weight, width, optical size and slant axes).

## Scroll journey
1. Loader: WOW letter reveal, curtain lifts into the hero
2. Hero: headline, theme line, dates, hours, location and both CTAs above the fold
3. Theme: "In real life, everything is more beautiful" lights up word by word, fabric swatches drift in parallax
4. The week (01): pinned editorial sequence; the active image sits large, the previous one shrinks to a thumbnail, the next waits beside the caption
5. Style makers (02): Chris Kulhan & Walter Wuis
6. Programme (03): nine experiences in a pinned horizontal gallery (vertical stack on mobile)
7. Casablanca Kelim spotlight: image window grows to full bleed
8. Fabric deck: nine named DSCO swatches appear as a stack, fan out into a 3D row (a hand of cards on phones), then gather again
8b. Fabric configurator: "Jouw stof, op de bank". The nine deck fabrics upholstered on four 3D pieces in real time (curved sofa, two-seater, armchair, chair; pick one in the bar at the bottom of the view). Pick a fabric (or click a card in the deck above) and it sweeps across the piece; drag to turn it, click the fabric (or "Bekijk van dichtbij") to zoom in on the texture
9. Art exhibition (04): a pinned walk-through gallery; scrolling moves you forward through the exhibition title and past six paintings set at depth (caption and counter follow the painting in view), ending by walking into the last painting; then Walter's quote and the paintings switching on the wall above a Casablanca sofa
10. Visit (05): "Visit the WOW Week" in giant type with DSCO furniture cutouts floating around it; eight date numerals fill in one by one; a day timeline (10:00 doors open, all day advice and delicacies, 4:00 PM happy hour, 5:00 PM close) draws as you scroll; the invitation card with details, directions, contact and map rises in 3D; share pills
11. Footer: a trail of DSCO fabrics, paintings and furniture follows the pointer (plays by itself on phones), the theme line, a giant WOW sign-off rising from the bottom, Plan your visit and back to top
Sticky "Plan your visit" in the header (desktop) and a bottom dock (mobile). Reduced-motion and no-JS visitors get static layouts of every chapter.

## Languages (NL primary, EN)
- Dutch is written directly in `index.html`, so it is what search engines and no-JS visitors get.
- English lives in `assets/js/i18n-en.js` (keys match the `data-i18n` and `data-i18n-attr` attributes) and is applied by `assets/js/i18n.js` before the animations start.
- Switch with NL / EN in the header, or link straight to English with `?lang=en`; the choice is remembered. `hreflang` links point search engines to both versions.
- The Dutch copy is a translation of the client's English brief and should be checked by Dutch Seating Company before launch.

## Image sources
- dsco.nl: all furniture, fabric, rug, showroom, owner and workshop imagery, the swatch cards and the furniture cutouts (backgrounds removed for the Visit opener)
- Yura Harutyunyan's own site: the six paintings (titles and years as listed there)
- Unsplash: `taste.webp` and `wine.webp` are stand-ins; dsco.nl has no food or wine photography

## To confirm with the client
- Weekday/date mismatch in the brief: 27 December and 3 January cannot be a Friday and a Sunday in the same season. The page uses the brief's wording exactly
- Final target of the primary CTA (currently: scroll to Visit section; the Visit CTA opens Google Maps directions to Luttik Oudorp 90)
- Sign-up form in the invitation card: validates and shows a thank-you message, but is not yet connected to anything. Hook it up to the client's form handler, email or CRM before launch
- Real photos of Anje Ubbens' rugs (current image is a DSCO tufted rug detail), food and wine, and the paintings hung in the showroom
- Approved paintings and caption details for the exhibition

## Fabric configurator (prototype)
- Source: `../configurator-src/configurator.js`, bundled with Three.js 0.187 into `assets/js/configurator.min.js` (`cd configurator-src && npm install && npm run build`). It loads only when the section comes near the viewport and renders only while it is on screen.
- Furniture: four stand-in models, switched from the bar at the bottom of the view.
  - Curved sofa: GlamVelvetSofa (Wayfair via the Khronos Group, CC BY 4.0; credit shown under the fabric list).
  - Two-seater (`sofa_02`), armchair (`modern_arm_chair_01`) and chair (`dining_chair_02`): Poly Haven, CC0.
  - Each is prepared with `configurator-src/tools/prep-model.mjs <in.gltf> <out.glb> <glam|sofa02|armchair|dining>`. The rule picks which triangles are upholstery; the tool then builds a second UV set (TEXCOORD_1) laid out in metres per UV island, turned so patterns stand upright on backs and run front to back on seats, keeps the model's own normal map for seams and buttons, and compresses textures to WebP. On the two-seater, wood and leather share triangles, so the tool also writes a per-pixel wood mask into the fabric material's base colour alpha.
  - For production, replace them with 3D models of the client's own furniture, with the upholstery as separate materials.
- Fabrics: `assets/fabrics/<id>.webp` (colour) and `<id>_n.webp` (weave and pile relief), made seamless from the swatch photos by `configurator-src/tools/make_textures.py`; Terra (corduroy) is generated. Tile sizes are estimates. For production, ask the mills for their digital texture files and true repeat sizes.
- Look: physically based velvet (sheen that follows the cushion form), baked ambient occlusion from the model, key-light self-shadowing, soft contact shadows, studio environment lighting, neutral tone mapping for true colours.
- Phones: horizontal drag turns the piece, vertical swipes still scroll the page. No WebGL or no JavaScript: a short message shows instead of the 3D view.
- In your room (desktop and phones without AR): the "Studio / In jouw kamer" toggle at the top left. The visitor takes or picks a photo of their room (or one of two sample rooms) and the piece appears in it. All moving is direct: drag the piece to move it (it follows the pointer and keeps its size on screen), drag beside it to turn it (sideways) and tilt it to the floor (up and down), twist two fingers to straighten a slant, tap the floor to send it there. Size is the only control on buttons (Grootte - / +). Studio switches back.
  - The photo never leaves the device. Depth comes from Depth Anything V2 Small (Apache 2.0, `assets/models/depth/`, 27 MB) running on ONNX Runtime Web 1.31 (MIT, WebAssembly, `assets/vendor/ort/`, 15 MB), both served from this site and only downloaded the first time someone uploads a photo (about 26 MB over the wire). Inference runs in a worker and takes a few seconds on a phone.
  - `configurator-src/room-math.js` turns the depth into a room: it fits the floor in the lower part of the photo, picks the camera tilt that makes walls and cupboards stand upright, and assumes the photo was taken from 1.35 m (the size buttons, and dragging, change that). The lens comes from the photo's EXIF focal length when present, otherwise a typical phone lens.
  - In 3D the camera takes the photo's lens and tilt, the photo shows behind a transparent canvas, an invisible depth mesh of the room hides the piece where something stands in front of it and catches its shadow, and an invisible floor plane catches the rest. A blurred copy of the photo lights the piece, with a key light from the brightest part of the photo.
  - Default placement tries spots on the visible floor and picks one where the whole piece is in view, nothing in the room blocks it and it stays clear of the furniture bar.
  - Sample rooms (`assets/rooms/`, Poly Haven backplates, CC0) ship with a pre-computed depth map so they open instantly: `node configurator-src/tools/prep-room.mjs <photo.jpg> <name> <model.onnx>`.
  - Limits: one photo gives one viewpoint, so the piece cannot be orbited in the room; rooms with almost no visible floor fall back to a level camera (drag beside the piece to tilt); very glossy or very dark floors can confuse the depth estimate.
- Live AR on phones (`configurator-src/ar.js`): on a phone that supports it, the toggle reads "Live AR" and opens the camera instead of the photo picker. On a computer, "AR op je telefoon" shows a QR code; it opens the page on the phone with the same piece and fabric (`?ar=1&m=<model>&f=<fabric>#configurator`) and a "Tik om de camera te openen" button (browsers only open the camera after a tap).
  - Android (Chrome with Google Play Services for AR): WebXR immersive-ar with hit testing. The phone finds the floor; once it holds steady the piece is set down upright, facing you, at true size. Drag it to move it over the real floor, drag beside it or twist two fingers to turn it, - / + for size (tap the percentage for true size), "Opnieuw plaatsen" to set it down elsewhere. Walls seen by hit tests or plane detection pull the back of the piece flush when it is pushed against them. Furniture and fabric chips on screen switch live. Light estimation is used where the phone offers it.
  - iPhone (Safari has no WebXR): the current piece in the current fabric is exported to USDZ on the device (three.js USDZExporter, 6 to 10 MB, nothing uploaded) and opened in Apple AR Quick Look, which does floor detection, moving, turning and pinch scaling. To change the fabric, close Quick Look, pick another, and open it again.
  - Phones without either fall back to the photo picker with a short note.
  - Tested in a browser with a simulated AR session and USDZ export; it still needs a check on a real Android phone and iPhone.
- Floating CTA: while the configurator is on screen a pill shows the chosen fabric with "Plan je bezoek". It scrolls to the sign-up form and fills a hidden `interest` field (for example "Terra · Fauteuil"), shown at the top of the form. On phones it takes the place of the sticky dock.

## Performance

- The configurator code is split (`assets/js/cfg/`, esbuild `--splitting`): a small entry, the three.js chunk, and AR, iPhone export and QR code as separate chunks fetched only when used. The page loads it when the visitor scrolls within about two screens of the configurator (or right away from an AR link).
- Photos have phone and desktop sizes (`name-<width>.webp`) with `srcset`/`sizes` measured from the rendered layout; images below the fold are lazy and decode off the main thread; the logo is a 300 px WebP.
- The web font no longer blocks the first paint; the hero cut-out that is the largest paint loads with high priority.
- On phones the 3D view renders at 1.5x pixel ratio with a 1024 px shadow map.
