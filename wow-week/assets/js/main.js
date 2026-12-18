/* WOW Week in Alkmaar · interaction & motion
   GSAP 3 + ScrollTrigger + Lenis (vendored in /assets/js) */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  /* ---------- Share links (works without motion) ---------- */
  (function shareLinks() {
    var url = encodeURIComponent(location.href.split('#')[0]);
    var S = window.WOW_STR || { copied: 'Link copied', copy: 'Copy link', share: 'The WOW Week in Alkmaar · Dutch Seating Company' };
    var text = encodeURIComponent(S.share);
    var map = {
      facebook: 'https://www.facebook.com/sharer/sharer.php?u=' + url,
      whatsapp: 'https://wa.me/?text=' + text + '%20' + url,
      pinterest: 'https://pinterest.com/pin/create/button/?url=' + url + '&description=' + text,
      linkedin: 'https://www.linkedin.com/sharing/share-offsite/?url=' + url
    };
    $$('[data-share]').forEach(function (a) { a.href = map[a.getAttribute('data-share')]; });
    // Sign-up form in the invitation card (prototype: validates and confirms on the page;
    // connect it to the client's form handler or CRM before launch)
    var form = $('[data-form]');
    if (form) {
      var msg = $('.invite__msg', form);
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var bad = $$('[required]', form).filter(function (f) { return !f.checkValidity(); });
        $$('.field', form).forEach(function (l) { l.classList.toggle('is-bad', bad.indexOf($('input, select', l)) > -1); });
        if (bad.length) { msg.textContent = S.formErr || ''; msg.className = 'invite__msg is-err'; bad[0].focus(); return; }
        msg.textContent = S.formOk || ''; msg.className = 'invite__msg is-ok';
        form.classList.add('is-sent');
        $$('input, select, button', form).forEach(function (f) { f.disabled = true; });
      });
      form.addEventListener('input', function (e) {
        var l = e.target.closest('.field');
        if (l && e.target.checkValidity()) l.classList.toggle('is-bad', false);
      });
    }
    var copy = $('[data-copy]');
    if (copy) copy.addEventListener('click', function () {
      var done = function () { copy.textContent = S.copied; setTimeout(function () { copy.textContent = S.copy; }, 2200); };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href.split('#')[0]).then(done, done); else done();
    });
  })();

  if (typeof gsap === 'undefined') { var l = $('.entry'); if (l) l.remove(); return; }
  gsap.registerPlugin(ScrollTrigger);

  /* ---------- Text splitting (keeps <em> etc.) ---------- */
  function splitWords(el, masked) {
    var out = document.createDocumentFragment();
    function walk(node, parent) {
      node.childNodes.forEach(function (child) {
        if (child.nodeType === 3) {
          child.textContent.split(/(\s+)/).forEach(function (part) {
            if (!part) return;
            if (/^\s+$/.test(part)) { parent.appendChild(document.createTextNode(' ')); return; }
            var w = document.createElement('span');
            w.className = 'word';
            w.textContent = part;
            if (masked) {
              var m = document.createElement('span');
              m.className = 'line';
              m.style.display = 'inline-block';
              m.style.verticalAlign = 'top';
              m.appendChild(w);
              parent.appendChild(m);
            } else parent.appendChild(w);
          });
        } else if (child.nodeType === 1) {
          var clone = child.cloneNode(false);
          parent.appendChild(clone);
          walk(child, clone);
        }
      });
    }
    walk(el, out);
    el.innerHTML = '';
    el.appendChild(out);
    return $$('.word', el);
  }

  /* ---------- Reduced motion: show everything, no smooth scroll ---------- */
  if (reduce) {
    document.documentElement.classList.add('rm');
    var en0 = $('.entry'); if (en0) en0.remove();
    headerAndDock(null);
    roomInterval();
    return;
  }

  /* ---------- Smooth scroll ---------- */
  var lenis = new Lenis({ duration: 1.15, easing: function (t) { return Math.min(1, 1.001 - Math.pow(2, -10 * t)); }, smoothWheel: true });
  window.WOW_LENIS = lenis;
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
  gsap.ticker.lagSmoothing(0);
  lenis.stop();

  $$('[data-scroll]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var id = a.getAttribute('href');
      var t = id && id.length > 1 ? $(id) : null;
      if (!t) return;
      e.preventDefault();
      if (id === '#aanmelden') {
        // measure the layout position (ignores the card's scroll animation transforms)
        var y = 0; for (var el = t; el; el = el.offsetParent) y += el.offsetTop;
        lenis.scrollTo(y - Math.max(96, window.innerHeight * 0.14), { duration: 1.8 });
        return;
      }
      lenis.scrollTo(t, { offset: id === '#visit' ? -40 : 0, duration: 1.8 });
    });
  });

  /* ---------- Prepare split text ---------- */
  $$('[data-split]').forEach(function (el) { splitWords(el, true); gsap.set($$('.word', el), { yPercent: 110 }); });
  var scrubSets = $$('[data-scrub-words]').map(function (el) { return { el: el, words: splitWords(el, false) }; });

  /* ---------- Entry: through the letters of WOW into the furniture stage ---------- */
  gsap.set('[data-hero]', { y: 30, opacity: 0 });
  gsap.set('.hero__fact', { y: 20, opacity: 0 });
  gsap.set('.hero__title .line-inner', { yPercent: 110 });
  var heroWords = splitWords($('[data-hero-words]'), true); // each word in its own mask, for a clean rise
  var hfs = $$('.hf');
  // visible but soft from the start, so colour shows through the letters of WOW
  gsap.set(hfs, { opacity: 0.85, scale: 1.9, filter: 'blur(14px)' });

  function layoutEntry() {
    var W = window.innerWidth, H = window.innerHeight;
    var letters = $$('#entryWord text'), fs = Math.min(W * 0.3, H * 0.52);
    letters.forEach(function (t) { t.setAttribute('font-size', fs); t.setAttribute('x', 0); t.setAttribute('y', H / 2); });
    var widths = letters.map(function (t) { return t.getComputedTextLength(); });
    var gap = fs * 0.02, total = widths.reduce(function (a, b) { return a + b; }, 0) + gap * 2, x = W / 2 - total / 2;
    letters.forEach(function (t, i) { t.setAttribute('x', x + widths[i] / 2); x += widths[i] + gap; });
    var o = letters[1];
    return { x: +o.getAttribute('x'), y: H / 2 };
  }

  function playEntry() {
    var o = layoutEntry();
    var tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    // after a language switch, play the entrance quickly instead of in full
    var quick = false;
    try { quick = window.sessionStorage.getItem('wow-skip-entry') === '1'; window.sessionStorage.removeItem('wow-skip-entry'); } catch (e) {}
    if (quick) tl.timeScale(3.2);
    tl.to('#entryWord text', { attr: { 'fill-opacity': 1 }, duration: 1, stagger: 0.14, ease: 'power2.out' }, 0.1)
      .to('.entry__meta', { opacity: 1, duration: 0.8 }, 0.4)
      .to('.entry__meta', { opacity: 0, duration: 0.35 }, 1.45)
      // fly through the O
      .to('#entryWord', { scale: 16, svgOrigin: o.x + ' ' + o.y, duration: 1.45, ease: 'expo.in' }, 1.45)
      .to('.entry__veil', { attr: { 'fill-opacity': 0 }, duration: 0.6, ease: 'power2.in' }, 2.3)
      // the furniture lands into place, the headline rises
      .to(hfs, { opacity: 1, scale: 1, filter: 'blur(0px)', duration: 1.7, stagger: { each: 0.07, from: 'random' } }, 2.25)
      .to('.hero__title .line-inner', { yPercent: 0, duration: 1.3, stagger: 0.12 }, 2.5)
      .to('[data-hero]', { y: 0, opacity: 1, duration: 1.1, stagger: 0.08 }, 2.7)
      .to('.hero__fact', { y: 0, opacity: 1, duration: 1, stagger: 0.08 }, 2.9)
      .add(function () {
        var en = $('.entry'); if (en) en.remove();
        gsap.set(hfs, { clearProps: 'filter' }); // hand back to the CSS depth-of-field
        lenis.start();
        ScrollTrigger.refresh();
      }, 3.6);
  }
  var entryStarted = false;
  function goEntry() { if (entryStarted) return; entryStarted = true; playEntry(); }
  if (document.fonts && document.fonts.load) {
    document.fonts.load('400 100px "Google Sans Flex"').then(goEntry, goEntry);
  } else { goEntry(); }
  setTimeout(goEntry, 1800);

  /* ---------- Generic reveals ---------- */
  $$('[data-reveal]').forEach(function (el) {
    gsap.from(el, { y: 36, opacity: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 88%' } });
  });
  $$('[data-split]').forEach(function (el) {
    gsap.to($$('.word', el), { yPercent: 0, duration: 1.3, stagger: 0.06, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 85%' } });
  });
  $$('[data-img-reveal]').forEach(function (fr) {
    var img = $('img', fr);
    var inner = img && img.hasAttribute('data-inner-parallax');
    var tl = gsap.timeline({ scrollTrigger: { trigger: fr, start: 'top 88%' } });
    tl.fromTo(fr, { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.5, ease: 'expo.inOut' });
    if (img && !inner) tl.fromTo(img, { scale: 1.3 }, { scale: 1, duration: 1.8, ease: 'expo.out' }, 0.15);
  });
  $$('[data-inner-parallax]').forEach(function (img) {
    gsap.set(img, { scale: 1.18 });
    gsap.fromTo(img, { yPercent: -7 }, { yPercent: 7, ease: 'none', scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  });
  $$('[data-speed]').forEach(function (el) {
    var s = parseFloat(el.getAttribute('data-speed')) || 0;
    gsap.fromTo(el, { y: function () { return s * window.innerHeight * 0.5; } }, {
      y: function () { return -s * window.innerHeight * 0.5; }, ease: 'none',
      scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true }
    });
  });

  /* ---------- Word-by-word scrub (manifesto + quote) ---------- */
  scrubSets.forEach(function (set) {
    var isManifesto = set.el.classList.contains('manifesto__text');
    gsap.to(set.words, {
      opacity: 1, stagger: 0.1, ease: 'none',
      scrollTrigger: {
        trigger: isManifesto ? '.manifesto' : set.el,
        start: isManifesto ? 'top 60%' : 'top 80%',
        end: isManifesto ? 'bottom 75%' : 'bottom 45%',
        scrub: true
      }
    });
  });

  /* ---------- Responsive, pinned chapters ---------- */
  var mm = gsap.matchMedia();

  mm.add('(min-width: 861px)', function () { return buildHero(false); });
  mm.add('(max-width: 860px)', function () { return buildHero(true); });

  // the pinned image sequence needs room: wide and tall enough, otherwise the stacked layout
  mm.add('(min-width: 1200px) and (min-height: 540px)', function () { buildMoments(); });
  mm.add('(max-width: 1199px), (max-height: 539px)', function () {
    $$('.moment').forEach(function (m) {
      gsap.fromTo($('.moment__img', m), { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.4, ease: 'expo.inOut', scrollTrigger: { trigger: m, start: 'top 88%' } });
      gsap.from($('.moment__cap', m), { y: 30, opacity: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: m, start: 'top 75%' } });
    });
  });

  mm.add('(min-width: 861px)', function () {

    /* Programme: horizontal gallery */
    var track = $('.programme__track');
    var pin = $('.programme__pin');
    var bar = $('.programme__bar i');
    var count = $('.programme__count');
    var cards = $$('.card', track);
    var dist = function () { return Math.max(0, track.scrollWidth - window.innerWidth); };

    var horiz = gsap.to(track, {
      x: function () { return -dist(); }, ease: 'none',
      scrollTrigger: {
        trigger: pin, start: 'top top', end: function () { return '+=' + dist(); },
        pin: true, scrub: 1, invalidateOnRefresh: true, anticipatePin: 1,
        onUpdate: function (self) {
          gsap.set(bar, { scaleX: self.progress });
          var i = Math.min(cards.length, Math.floor(self.progress * cards.length) + 1);
          count.textContent = (i < 10 ? '0' + i : i) + ' / ' + (cards.length < 10 ? '0' + cards.length : cards.length);
        }
      }
    });
    cards.forEach(function (card) {
      var img = $('.card__media:not(.card__media--product) img', card);
      if (img) gsap.fromTo(img, { xPercent: -3 }, { xPercent: 3, ease: 'none', scrollTrigger: { trigger: card, containerAnimation: horiz, start: 'left right', end: 'right left', scrub: true } });
      gsap.from($('.card__body', card), { y: 30, opacity: 0, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: card, containerAnimation: horiz, start: 'left 85%' } });
    });

    /* Spotlight: the window grows continuously from the moment it enters view,
       then opens to full bleed while pinned. Linear easing + scrub smoothing keeps
       the motion evenly spread over the scroll instead of bunching up. */
    ScrollTrigger.create({ trigger: '.spotlight', start: 'top top', end: '+=180%', pin: true, anticipatePin: 1 });
    gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: '.spotlight', start: 'top bottom',
        end: function () { return '+=' + window.innerHeight * 2.8; },
        scrub: 1.2, invalidateOnRefresh: true
      }
    })
      // approach: section scrolls into view, window already widening
      .fromTo('.spotlight__media', { clipPath: 'inset(16% 32% 26% 32%)' }, { clipPath: 'inset(8% 20% 16% 20%)', duration: 1 }, 0)
      .fromTo('.spotlight__media img', { scale: 1.3 }, { scale: 1.14, duration: 1 }, 0)
      // pinned: open to full bleed
      // explicit from-values: browsers shorten inset() to 3 values, which GSAP would read as left = 0 (a sideways jump)
      .fromTo('.spotlight__media', { clipPath: 'inset(8% 20% 16% 20%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'sine.inOut', immediateRender: false }, 1)
      .fromTo('.spotlight__media img', { scale: 1.14 }, { scale: 1, duration: 1.3, immediateRender: false }, 1)
      .fromTo('.spotlight__label', { opacity: 1, y: 0 }, { opacity: 0, y: 24, duration: 0.35, immediateRender: false }, 0.5)
      .fromTo('.spotlight__shade', { opacity: 0 }, { opacity: 1, duration: 0.5, immediateRender: false }, 1.7)
      .fromTo('.spotlight__content', { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power1.out' }, 1.9)
      .to({}, { duration: 0.4 }, 2.4);

    buildDeck();
    var stopTunnel = buildTunnel(true);

    /* Room: paintings change on the wall as you scroll */
    var pieces = $$('.room__art .piece');
    var title = $('[data-room-title]'), meta = $('[data-room-meta]'), dots = $$('.room__dots i');
    var current = 0;
    function show(i) {
      if (i === current) return;
      // paintings on a wall don't slide: a calm crossfade only
      gsap.to(pieces[current], { opacity: 0, duration: 0.9, ease: 'power1.inOut' });
      gsap.to(pieces[i], { opacity: 1, duration: 0.9, ease: 'power1.inOut' });
      title.textContent = pieces[i].getAttribute('data-title');
      meta.textContent = pieces[i].getAttribute('data-meta');
      dots.forEach(function (d, k) { d.classList.toggle('is-on', k === i); });
      current = i;
    }
    gsap.set(pieces, { opacity: 0 }); gsap.set(pieces[0], { opacity: 1 });
    gsap.fromTo('.room__scene', { scale: 1.06 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.room', start: 'top bottom', end: 'top top', scrub: true } });
    ScrollTrigger.create({
      trigger: '.room', start: 'top top', end: '+=180%', pin: true,
      onUpdate: function (self) { show(Math.min(pieces.length - 1, Math.floor(self.progress * pieces.length))); }
    });

    var stopFloat = buildFloat(true);
    buildVisit(false);
    var stopFooter = buildFooter(false);

    return function () { current = 0; stopFloat(); stopTunnel(); stopFooter(); };
  });

  mm.add('(max-width: 860px)', function () {
    $$('.card').forEach(function (card) {
      gsap.from(card, { y: 50, opacity: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: card, start: 'top 90%' } });
    });
    gsap.fromTo('.spotlight__media img', { scale: 1.2 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.spotlight', start: 'top bottom', end: 'bottom top', scrub: true } });
    buildDeck();
    var stopTunnel = buildTunnel(false);
    var stop = roomInterval();
    var stopFloat = buildFloat(false);
    buildVisit(true);
    var stopFooter = buildFooter(true);
    return function () { stop(); stopFloat(); stopTunnel(); stopFooter(); };
  });

  /* ---------- Header + dock ---------- */
  headerAndDock(lenis);

  window.addEventListener('load', function () { ScrollTrigger.refresh(); });



  /* ===== Hero: the headline gives way to the theme while the furniture frames both ===== */
  function buildHero(mobile) {
    var H = function () { return window.innerHeight; };
    // The theme line is a timed reveal (not scrubbed): once the headline has lifted away the words
    // rise one after another from behind a clean edge; scrolling back reverses it.
    gsap.set(heroWords, { yPercent: 115, opacity: 0 });
    gsap.set('.hero__kicker', { y: 16, opacity: 0 });
    var reveal = gsap.timeline({ paused: true })
      .to('.hero__kicker', { y: 0, opacity: 1, duration: 0.8, ease: 'power3.out' }, 0)
      .to(heroWords, { yPercent: 0, opacity: 1, duration: 1.15, stagger: 0.07, ease: 'expo.out' }, 0.08);
    var shown = false;
    var tl = gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: {
        trigger: '.hero', start: 'top top', end: mobile ? '+=110%' : '+=150%', pin: true, scrub: 1, anticipatePin: 1, invalidateOnRefresh: true,
        onUpdate: function (self) {
          if (!shown && self.progress > 0.42) { shown = true; reveal.timeScale(1).play(); }
          else if (shown && self.progress < 0.34) { shown = false; reveal.timeScale(1.6).reverse(); }
        }
      }
    });
    hfs.forEach(function (el, i) {
      var d = parseFloat(el.getAttribute('data-depth')) || 1, s = el.classList.contains('hf--r') ? 1 : -1;
      tl.fromTo(el, { y: 0, x: 0, rotation: 0 },
        { y: function () { return -d * H() * (mobile ? 0.04 : 0.14); }, x: function () { return mobile ? 0 : s * d * window.innerWidth * 0.022; },
          rotation: s * d * 4, duration: 1, immediateRender: false }, 0);
      gsap.to(el, { yPercent: (i % 2 ? 1 : -1) * (mobile ? 2 : 4), duration: 2.8 + i * 0.3, repeat: -1, yoyo: true, ease: 'sine.inOut' });
    });
    tl.fromTo('.hero__content', { y: 0, opacity: 1 }, { y: -50, opacity: 0, duration: 0.36, immediateRender: false }, 0.02)
      .fromTo('.hero__facts', { y: 0, opacity: 1 }, { y: 20, opacity: 0, duration: 0.28, immediateRender: false }, 0.02)
      .to({}, { duration: 0.45 }, 0.5);
    if (mobile) return function () {};
    var movers = hfs.map(function (el) {
      return { d: parseFloat(el.getAttribute('data-depth')) || 1, q: gsap.quickTo(el, 'xPercent', { duration: 1.2, ease: 'power3.out' }) };
    });
    function onMove(e) {
      if (window.scrollY > window.innerHeight * 2) return;
      var mx = e.clientX / window.innerWidth - 0.5;
      movers.forEach(function (m) { m.q(mx * m.d * -9); });
    }
    window.addEventListener('mousemove', onMove);
    return function () { window.removeEventListener('mousemove', onMove); };
  }

  /* ===== Moments: editorial image sequence (desktop) =====
     The active image sits large in the centre; the previous one shrinks to a
     thumbnail on its left, the next one waits small beside the caption. */
  function buildMoments() {
    var imgs = $$('.moment__img'), caps = $$('.moment__cap'), n = imgs.length;
    var numEl = $('[data-moment-num]'), bar = $('.moments__count b');
    // Caption and the waiting "next" image share the right-hand column. On shorter laptop
    // screens the caption moves up and the next image shrinks so the two never touch.
    var capH = 0;
    function measureCaps() {
      capH = 0;
      caps.forEach(function (c) { capH = Math.max(capH, c.offsetHeight); });
    }
    function capTop() {
      var H = window.innerHeight, nx = G().next;
      return Math.max(0.15 * H, Math.min(0.38 * H, nx.top - capH - 0.05 * H));
    }
    function G() {
      var W = window.innerWidth, H = window.innerHeight;
      var main = { left: 0.38 * W, top: 0.15 * H, width: 0.29 * W, height: 0.75 * H };
      var bottom = main.top + main.height;
      // room left under the caption (caption starts no higher than the main image)
      var nh = Math.max(0.07 * W, Math.min(0.125 * W, bottom - (main.top + capH + 0.05 * H)));
      return {
        main: main,
        thumb: { left: main.left - 0.088 * W, top: main.top, width: 0.068 * W, height: 0.085 * W },
        next: { left: main.left + main.width + 0.035 * W, top: bottom - nh, width: nh * 0.8, height: nh },
        enter: { left: main.left + main.width / 2 - 0.08 * W, top: H - 0.07 * W, width: 0.16 * W, height: 0.2 * W }
      };
    }
    function box(k, extra) {
      var o = {
        left: function () { return G()[k].left; }, top: function () { return G()[k].top; },
        width: function () { return G()[k].width; }, height: function () { return G()[k].height; }
      };
      for (var p in extra) o[p] = extra[p];
      return o;
    }
    function placeCaps() { measureCaps(); gsap.set(caps, { top: capTop() }); }
    placeCaps();
    ScrollTrigger.addEventListener('refreshInit', placeCaps);
    var T0 = 1.3, STEP = 1.2;
    var tl = gsap.timeline({
      defaults: { ease: 'power2.inOut', duration: 1, immediateRender: false },
      scrollTrigger: {
        trigger: '.moments', start: 'top top', end: function () { return '+=' + window.innerHeight * 3.6; },
        pin: true, scrub: 1, invalidateOnRefresh: true, anticipatePin: 1,
        onUpdate: function (self) {
          var t = self.progress * tl.duration(), idx = 0;
          for (var i = 0; i < n - 1; i++) if (t > T0 + i * STEP + 0.5) idx = i + 1;
          numEl.textContent = '0' + (idx + 1);
          gsap.set(bar, { scaleX: (idx + 1) / n });
        }
      }
    });
    // Explicit resting state for every element before the timeline runs, so nothing
    // ever falls back to its natural image size (e.g. after a reload mid-page).
    imgs.forEach(function (im, i) {
      gsap.set(im, i === 0 ? box('enter', { opacity: 1, y: 0, scale: 1 }) : box('next', { opacity: 0, y: 40, scale: 1 }));
    });
    gsap.set(caps, { opacity: 0, y: 24 });

    var vis = { opacity: 1, y: 0, scale: 1 };
    imgs.forEach(function (im, i) {
      // appear
      if (i === 0) tl.fromTo(im, box('enter', vis), box('main', vis), 0);
      else tl.fromTo(im, box('next', { opacity: 0, y: 40, scale: 1 }), box('next', vis), i === 1 ? 0.6 : T0 + (i - 2) * STEP + 0.6)
             .fromTo(im, box('next', vis), box('main', vis), T0 + (i - 1) * STEP);
      // shrink to thumbnail
      if (i <= n - 2) tl.fromTo(im, box('main', vis), box('thumb', vis), T0 + i * STEP);
      // leave
      if (i <= n - 3) tl.fromTo(im, box('thumb', vis), box('thumb', { opacity: 0, y: 0, scale: 0.85 }), T0 + (i + 1) * STEP);
    });
    caps.forEach(function (cp, i) {
      tl.fromTo(cp, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }, i === 0 ? 0.55 : T0 + (i - 1) * STEP + 0.55);
      if (i < n - 1) tl.fromTo(cp, { opacity: 1, y: 0 }, { opacity: 0, y: -20, duration: 0.4, ease: 'power1.in' }, T0 + i * STEP);
    });
    tl.to({}, { duration: 0.5 }, T0 + (n - 2) * STEP + 1);
  }

  /* ===== Fabric deck: a stack of swatch cards fans out into a 3D row ===== */
  function buildDeck() {
    var cards = $$('.swatch'), n = cards.length;
    function spacing() {
      var cw = cards[0].offsetWidth, W = window.innerWidth, gut = W < 861 ? 16 : 0.05 * W;
      return Math.min(cw * 0.5, (W - 2 * gut - cw) / (n - 1));
    }
    var tilt = function (i) { return (i % 2 ? 1 : -1) * (2 + (i % 3)); };
    gsap.from('.deck__head > *', { y: 30, opacity: 0, duration: 1.2, stagger: 0.1, ease: 'expo.out', scrollTrigger: { trigger: '.deck', start: 'top 65%' } });
    var tl = gsap.timeline({
      scrollTrigger: { trigger: '.deck', start: 'top top', end: '+=260%', pin: true, scrub: 1, invalidateOnRefresh: true, anticipatePin: 1 }
    });
    var mobile = window.innerWidth < 861;
    cards.forEach(function (c, i) {
      var k = i - (n - 1) / 2;
      if (mobile) {
        // phones: fan the cards like a hand of cards around a pivot below the deck
        gsap.set(c, { transformOrigin: '50% 190%' });
        tl.fromTo(c, { rotationZ: tilt(i) * 0.6, y: -i * 2, scale: 0.15, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.6, ease: 'power2.out' }, (n - 1 - i) * 0.025)
          .fromTo(c, { rotationZ: tilt(i) * 0.6, y: -i * 2 }, { rotationZ: k * 6.5, y: 0, duration: 1, ease: 'power3.inOut', immediateRender: false }, 0.85)
          .fromTo(c, { rotationZ: k * 6.5 }, { rotationZ: k * 4.5, duration: 1.3, ease: 'sine.inOut', immediateRender: false }, 2)
          .fromTo(c, { rotationZ: k * 4.5, y: 0 }, { rotationZ: tilt(i) * 0.6, y: -i * 2, duration: 0.9, ease: 'power3.inOut', immediateRender: false }, 3.45);
        return;
      }
      tl.fromTo(c, { x: 0, y: -i * 2, z: -i * 3, rotationZ: tilt(i), rotationY: 0, scale: 0.15, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.6, ease: 'power2.out' }, (n - 1 - i) * 0.025)
        .fromTo(c, { x: 0, y: -i * 2, z: -i * 3, rotationZ: tilt(i), rotationY: 0 },
          { x: function () { return k * spacing(); }, y: 0, z: -Math.abs(k) * 40, rotationZ: 0, rotationY: -42, duration: 1, ease: 'power3.inOut', immediateRender: false }, 0.85)
        .fromTo(c, { x: function () { return k * spacing(); }, rotationY: -42 },
          { x: function () { return k * spacing() * 0.94; }, rotationY: 42, duration: 1.3, ease: 'sine.inOut', immediateRender: false }, 2)
        .fromTo(c, { x: function () { return k * spacing() * 0.94; }, y: 0, z: -Math.abs(k) * 40, rotationY: 42, rotationZ: 0 },
          { x: 0, y: -i * 2, z: -i * 3, rotationY: 0, rotationZ: tilt(i), duration: 0.9, ease: 'power3.inOut', immediateRender: false }, 3.45);
    });
    tl.fromTo('.deck__foot', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5 }, 1.2)
      .to({}, { duration: 0.3 });
  }

  /* ===== Visit opener: furniture floats in front of and behind big type ===== */
  function buildFloat(pinned) {
    var objs = $$('.obj'), H = function () { return window.innerHeight; };
    if (pinned) ScrollTrigger.create({ trigger: '.float', start: 'top top', end: '+=110%', pin: true, anticipatePin: 1 });
    var st = pinned
      ? { trigger: '.float', start: 'top bottom', end: function () { return '+=' + window.innerHeight * 2.1; }, scrub: 1, invalidateOnRefresh: true }
      : { trigger: '.float', start: 'top bottom', end: 'bottom top', scrub: 1 };
    var tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: st });
    objs.forEach(function (o, i) {
      var d = parseFloat(o.getAttribute('data-depth')) || 1, s = i % 2 ? 1 : -1;
      // y = 0 lands around the middle of the pinned phase, so the pieces frame the type there
      // desktop: pieces travel vertically inside their side column; phones: a gentle drift within their band
      var amp = pinned ? 1 : 0.02;
      tl.fromTo(o, { y: function () { return d * H() * 0.5 * amp; }, rotation: -6 * s * (pinned ? 1 : 0.5), scale: 0.94 },
        { y: function () { return -d * H() * 0.2 * amp; }, rotation: 4 * s * (pinned ? 1 : 0.5), scale: 1.02, duration: 1 }, 0);
      gsap.to(o, { yPercent: s * (pinned ? 5 : 2), duration: 2.8 + i * 0.35, repeat: -1, yoyo: true, ease: 'sine.inOut' });
    });
    var lines = $$('.float__type .ft-line');
    tl.fromTo('.float__type', { scale: 1.12 }, { scale: 1, duration: 0.55, ease: 'power2.out' }, 0)
      .fromTo(lines[0], { xPercent: -5 }, { xPercent: 0, duration: 0.55, ease: 'power2.out' }, 0)
      .fromTo(lines[2], { xPercent: 5 }, { xPercent: 0, duration: 0.55, ease: 'power2.out' }, 0)
      .fromTo('.float__tag', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.2 }, 0.45);
    if (!pinned) return function () {};
    var movers = objs.map(function (o) {
      return { d: parseFloat(o.getAttribute('data-depth')) || 1, qx: gsap.quickTo(o, 'x', { duration: 1.2, ease: 'power3.out' }) };
    });
    function onMove(e) {
      var mx = e.clientX / window.innerWidth - 0.5;
      movers.forEach(function (m) { m.qx(mx * m.d * 18); });
    }
    window.addEventListener('mousemove', onMove);
    return function () { window.removeEventListener('mousemove', onMove); };
  }


  /* ===== Walk-through gallery: the camera moves forward through the exhibition =====
     Layers sit at increasing depth; scroll drives one "camera z" value and every
     layer is placed relative to it, so paintings glide in from the dark, sharpen
     as you reach them and pass beside you. The last one is centred and you walk into it. */
  function buildTunnel(desktop) {
    var pin = $('.tunnel__pin');
    var layers = $$('.tunnel__layer');
    var paintings = layers.slice(1), n = paintings.length;
    var hud = $('.tunnel__hud'), tEl = $('[data-tunnel-title]'), mEl = $('[data-tunnel-meta]');
    var numEl = $('[data-tunnel-num]'), bar = $('.tunnel__count b'), hint = $('.tunnel__hint');
    var GAP = desktop ? 1500 : 1200;
    var spec = layers.map(function (el, i) {
      if (i === 0) return { el: el, z: 0, x: 0, y: 0, ry: 0 };
      var last = i === n, side = i % 2 ? -1 : 1;
      return { el: el, z: -i * GAP, x: last ? 0 : side, y: (i % 3 - 1) * 0.02, ry: last ? 0 : -side * 12 };
    });
    var END = n * GAP + 1050;           // walk into the final painting: it fills the screen, then fades to dark before release
    var state = { cam: 0 }, active = -1, tiltX = 0, tiltY = 0;

    // Camera easing: between two paintings the camera glides, and it slows right down as each
    // one reaches the focus plane, so every work gets a calm moment (monotonic, so scrubbing stays exact).
    function easeCam(raw) {
      if (raw <= 0 || raw >= n * GAP) return raw;
      var k = Math.floor(raw / GAP), f = raw / GAP - k;
      return (k + f - 0.68 * Math.sin(2 * Math.PI * f) / (2 * Math.PI)) * GAP;
    }
    // Size each painting by its own proportions so the one in focus is as large as the screen allows
    function sizePaintings() {
      var W = window.innerWidth, H = window.innerHeight;
      paintings.forEach(function (el) {
        var im = el.querySelector('img'), ar = (+im.getAttribute('width') || 4) / (+im.getAttribute('height') || 3);
        var w = desktop ? Math.min(W * 0.5, H * 0.56 * ar) : Math.min(W * 0.82, H * 0.42 * ar);
        el.style.width = Math.round(w) + 'px';
      });
    }
    function smooth(t) { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }
    function render() {
      var W = window.innerWidth, H = window.innerHeight, C = easeCam(state.cam);
      var spread = desktop ? W * 0.17 : W * 0.1;
      spec.forEach(function (s, i) {
        var d = s.z + C;                                // depth relative to the camera (0 = focus plane)
        var far = smooth((d + GAP * 3.4) / (GAP * 1.4)); // fade in from the dark
        var passLimit = i === n ? 950 : (i === 0 ? 420 : 320);
        var near = 1 - smooth((d - passLimit * 0.3) / (passLimit * 0.7)); // fade as it passes
        // paintings stay dim behind the title until the walk begins
        var intro = i === 0 ? 1 : smooth((C - 400) / (GAP * 0.5));
        // never let a painting reach the caption bar: fade by its projected bottom edge on screen
        var guard = 1;
        if (i > 0 && i < n && d > -GAP) {
          var persp = desktop ? 900 : 700, sc = persp / Math.max(60, persp - d), oy = H * 0.46;
          var cy = H * 0.47 + s.y * H, bottom = oy + (cy + s.el.offsetHeight / 2 - oy) * sc;
          var top = oy + (cy - s.el.offsetHeight / 2 - oy) * sc;
          var hudTop = hud.getBoundingClientRect().top - pin.getBoundingClientRect().top - 12;
          guard = smooth((hudTop - bottom) / 70) * smooth((top - 70) / 70);
        }
        var o = far * near * intro * guard;
        s.el.style.zIndex = String(Math.round(5000 + d));
        s.el.style.opacity = o.toFixed(3);
        s.el.style.visibility = o < 0.01 ? 'hidden' : 'visible';
        s.el.style.transform = 'translate(-50%, -50%) translate3d(' + (s.x * spread) + 'px,' +
          (s.y * H - H * 0.03) + 'px,' + d + 'px) rotateY(' + s.ry + 'deg)';
      });
      pin.style.perspectiveOrigin = (50 + tiltX) + '% ' + (46 + tiltY) + '%';
      // which painting is the visitor looking at?
      var best = -1, bestD = -Infinity;
      for (var k = 1; k <= n; k++) {
        var dk = spec[k].z + C;
        if (dk < 350 && dk > -GAP * 0.75 && dk > bestD) { bestD = dk; best = k; }
      }
      if (best !== active) {
        active = best;
        if (best > 0) {
          var p = spec[best].el;
          tEl.textContent = p.getAttribute('data-title');
          mEl.textContent = p.getAttribute('data-meta');
          numEl.textContent = '0' + best;
          gsap.fromTo([tEl, mEl], { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.6, stagger: 0.05, ease: 'power2.out', overwrite: true });
        }
      }
      var lastD = spec[n].z + C;
      var hudOn = C > GAP * 0.55 && lastD < 60;
      hint.style.opacity = Math.max(0, 1 - C / 220).toFixed(2);
      hud.style.opacity = hudOn ? 1 : 0;
      hud.style.transition = 'opacity .5s ease';
      gsap.set(bar, { scaleX: Math.max(0, Math.min(1, C / (n * GAP))) });
    }

    var tween = gsap.to(state, {
      cam: END, ease: 'none',
      scrollTrigger: {
        trigger: '.tunnel', start: 'top top', end: function () { return '+=' + window.innerHeight * (n + 1.6); },
        pin: true, scrub: 1.6, anticipatePin: 1, invalidateOnRefresh: true, onRefresh: function () { sizePaintings(); render(); }
      },
      onUpdate: render
    });
    sizePaintings();
    render();

    if (!desktop) return function () {};
    var tilt = { x: 0, y: 0 };
    var tx = gsap.quickTo(tilt, 'x', { duration: 1.2, ease: 'power3.out', onUpdate: function () { tiltX = tilt.x; tiltY = tilt.y; render(); } });
    var ty = gsap.quickTo(tilt, 'y', { duration: 1.2, ease: 'power3.out' });
    function onMove(e) {
      var r = pin.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      tx((e.clientX / window.innerWidth - 0.5) * -8);
      ty((e.clientY / window.innerHeight - 0.5) * -6);
    }
    window.addEventListener('mousemove', onMove);
    return function () { window.removeEventListener('mousemove', onMove); };
  }


  /* ===== Visit: eight days fill in, the day timeline draws, the invitation rises ===== */
  function buildVisit(mobile) {
    var days = $$('.day b');
    gsap.to(days, {
      backgroundSize: '100% 100%', stagger: 0.12, ease: 'none',
      scrollTrigger: { trigger: '.days__row', start: 'top 92%', end: 'bottom 62%', scrub: 0.6 }
    });
    gsap.from('.day', { y: 40, opacity: 0, stagger: 0.05, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '.days__row', start: 'top 90%' } });
    var stops = $$('.dayline__stops li');
    var line = gsap.timeline({ scrollTrigger: {
      trigger: '.dayline', start: 'top 90%', end: mobile ? 'bottom 62%' : 'top 52%', scrub: 0.6,
      onUpdate: function (self) {
        stops.forEach(function (s, i) { s.classList.toggle('is-on', self.progress >= i / (stops.length - 1) - 0.02); });
      }
    } });
    line.fromTo('.dayline__track i', mobile ? { scaleY: 0 } : { scaleX: 0 }, mobile ? { scaleY: 1, ease: 'none', duration: 1 } : { scaleX: 1, ease: 'none', duration: 1 }, 0);
    stops.forEach(function (s, i) {
      line.fromTo(s, { opacity: 0.25, y: 16 }, { opacity: 1, y: 0, duration: 0.25, ease: 'power2.out' }, i / (stops.length - 1) * 0.85);
    });
    gsap.fromTo('.invite', { rotationX: mobile ? 18 : 32, y: mobile ? 60 : 140, scale: 0.94, opacity: 0.4 },
      { rotationX: 0, y: 0, scale: 1, opacity: 1, ease: 'none', scrollTrigger: { trigger: '.invite-wrap', start: 'top 98%', end: 'top 45%', scrub: 0.8 } });
    gsap.from('.share > *', { y: 20, opacity: 0, stagger: 0.05, duration: 0.8, ease: 'expo.out', scrollTrigger: { trigger: '.share', start: 'top 92%' } });
  }

  /* ===== Footer: a trail of fabrics, paintings and furniture follows the pointer ===== */
  function buildFooter(mobile) {
    var footer = $('.footer'), trail = $('.footer__trail');
    var srcs = ['sw-cycas', 'art-garden', 'cut-rooker', 'sw-orient', 'kelim-texture', 'art-feeling', 'cut-dyker-chair', 'sw-raku',
      'curtain-cycas', 'art-composition-red', 'cut-pouf', 'sw-mira', 'rug-detail', 'art-testimony', 'cut-hiphop', 'sw-spice'];
    // One ready-made <img> per picture (small pre-sized copies, shadows baked in), decoded
    // ahead of time and reused, so nothing is loaded, decoded or laid out while the pointer moves.
    var pool = srcs.map(function (s) {
      var im = new Image(); im.alt = ''; im.decoding = 'async';
      im.src = (window.WOW_IMG && window.WOW_IMG[s]) || ('assets/img/trail/' + s + '.webp');
      if (s.indexOf('cut-') === 0) im.className = 'is-cut';
      im.setAttribute('aria-hidden', 'true');
      gsap.set(im, { autoAlpha: 0, x: -9999, y: 0, force3D: true });
      trail.appendChild(im);
      if (im.decode) im.decode().catch(function () {});
      return { el: im, busy: false, ready: false };
    });
    pool.forEach(function (o) {
      if (o.el.complete && o.el.naturalWidth) o.ready = true;
      else o.el.addEventListener('load', function () { o.ready = true; }, { once: true });
    });
    var idx = 0, last = { x: -999, y: -999 }, live = 0;
    var keepOut = $$('.footer__top, .footer__line, .footer__hint, .footer__bottom');
    // Keep-out zones are measured relative to the footer, so they only change on resize.
    var zones = [];
    function measure() {
      var f = footer.getBoundingClientRect(), pad = 16;
      zones = keepOut.map(function (el) {
        var r = el.getBoundingClientRect();
        if (el.classList.contains('footer__line')) { var rr = document.createRange(); rr.selectNodeContents(el); r = rr.getBoundingClientRect(); }
        return { L: r.left - f.left - pad, T: r.top - f.top - pad, R: r.right - f.left + pad, B: r.bottom - f.top + pad };
      });
      pool.forEach(function (o) { o.w = o.el.offsetWidth || 160; o.h = (o.el.naturalHeight / o.el.naturalWidth || 1) * o.w; });
    }
    function clashes(x, y, w, h) {
      return zones.some(function (z) { return x - w / 2 < z.R && x + w / 2 > z.L && y - h / 2 < z.B && y + h / 2 > z.T; });
    }
    function spawn(x, y) {
      if (live > 12) return false;
      var o = null;
      for (var k = 0; k < pool.length && !o; k++) { var c = pool[idx++ % pool.length]; if (!c.busy && c.ready) o = c; }
      if (!o) return false;
      if (!o.w) measure();
      if (clashes(x, y, o.w * 0.8, o.h * 0.8)) { idx--; return false; }
      o.busy = true; live++;
      var im = o.el;
      gsap.killTweensOf(im);
      gsap.set(im, { x: x - o.w / 2, y: y - o.h / 2, rotation: gsap.utils.random(-9, 9), scale: 0.55, autoAlpha: 0, zIndex: ++zTop });
      gsap.timeline({ onComplete: function () { o.busy = false; live--; gsap.set(im, { autoAlpha: 0, x: -9999 }); } })
        .to(im, { scale: 1, autoAlpha: 1, duration: 0.5, ease: 'expo.out' })
        .to(im, { y: '+=26', scale: 0.88, autoAlpha: 0, rotation: '+=' + gsap.utils.random(-6, 6), duration: 0.85, ease: 'power2.in' }, 0.7);
      return true;
    }
    var zTop = 1;
    measure();
    window.addEventListener('resize', function () { measure(); });
    footer.addEventListener('mouseenter', measure);
    function onMove(e) {
      var r = footer.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (Math.hypot(x - last.x, y - last.y) < 80) return;
      last = { x: x, y: y }; spawn(x, y);
    }
    var autoId = null, t = 0;
    function auto() {
      var r = footer.getBoundingClientRect();
      if (r.top > window.innerHeight || r.bottom < 0) return;
      for (var k = 0; k < 10; k++) {
        t += 1;
        if (spawn(r.width * (0.5 + 0.36 * Math.sin(t * 0.9)), r.height * (0.5 + 0.35 * Math.sin(t * 1.7)))) break;
      }
    }
    if (mobile) autoId = setInterval(auto, 700);
    else footer.addEventListener('mousemove', onMove);

    gsap.fromTo('.footer__word span', { yPercent: 105 }, {
      yPercent: 0, stagger: 0.08, ease: 'none',
      scrollTrigger: { trigger: '.footer', start: 'top 70%', end: 'bottom bottom', scrub: 0.8 }
    });
    gsap.from('.footer__top > *', { y: 24, opacity: 0, stagger: 0.08, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '.footer', start: 'top 75%' } });
    return function () { footer.removeEventListener('mousemove', onMove); if (autoId) clearInterval(autoId); };
  }

  /* ===== helpers ===== */
  function headerAndDock() {
    var header = $('.header'), dock = $('.dock');
    var hero = $('.hero'), visit = $('#visit');
    function update() {
      var y = window.scrollY || document.documentElement.scrollTop;
      var heroEnd = hero.offsetHeight - 90;
      header.classList.toggle('is-solid', y > heroEnd);
      var vt = visit.getBoundingClientRect().top;
      dock.classList.toggle('is-on', y > heroEnd * 0.7 && vt > window.innerHeight * 0.6);
    }
    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  function roomInterval() {
    var pieces = $$('.room__art .piece');
    var title = $('[data-room-title]'), meta = $('[data-room-meta]'), dots = $$('.room__dots i');
    if (!pieces.length) return function () {};
    pieces.forEach(function (p, k) { p.style.opacity = k === 0 ? 1 : 0; p.style.transition = 'opacity .9s ease'; });
    var i = 0;
    var id = setInterval(function () {
      pieces[i].style.opacity = 0;
      i = (i + 1) % pieces.length;
      pieces[i].style.opacity = 1;
      title.textContent = pieces[i].getAttribute('data-title');
      meta.textContent = pieces[i].getAttribute('data-meta');
      dots.forEach(function (d, k) { d.classList.toggle('is-on', k === i); });
    }, 3200);
    return function () { clearInterval(id); pieces.forEach(function (p) { p.style.transition = ''; p.style.opacity = ''; }); };
  }
})();
