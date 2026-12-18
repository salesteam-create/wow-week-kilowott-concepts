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
8b. Fabric configurator: "Jouw stof, op de bank". The nine deck fabrics upholstered on a 3D sofa in real time. Pick a fabric (or click a card in the deck above) and it sweeps across the sofa; drag to turn the sofa, click the fabric (or "Bekijk van dichtbij") to zoom in on the texture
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
- Sofa: a stand-in, the GlamVelvetSofa glTF sample (Wayfair via the Khronos Group, CC BY 4.0; credit shown under the fabric list). Trimmed to `assets/models/sofa.glb` with `configurator-src/tools/optimise-model.mjs`. Replace it with a 3D model of the client's own sofa for production: the fabric panels need a UV layout at one uniform scale, and `UV_PER_M` in the source must match it.
- Fabrics: `assets/fabrics/<id>.webp` (colour) and `<id>_n.webp` (weave and pile relief), made seamless from the swatch photos by `configurator-src/tools/make_textures.py`; Terra (corduroy) is generated. Tile sizes are estimates. For production, ask the mills for their digital texture files and true repeat sizes.
- Look: physically based velvet (sheen that follows the cushion form), baked ambient occlusion from the model, key-light self-shadowing, soft contact shadows, studio environment lighting, neutral tone mapping for true colours.
- Phones: horizontal drag turns the sofa, vertical swipes still scroll the page. No WebGL or no JavaScript: a short message shows instead of the 3D view.
