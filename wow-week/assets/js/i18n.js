/* Language handling for the WOW Week page.
   Dutch (nl) is the primary language and is written directly in index.html.
   English (en) is applied from assets/js/i18n-en.js when chosen via the NL / EN switch,
   ?lang=en in the address, or a remembered earlier choice. Runs before main.js so that
   animations split the text in the chosen language. */
(function () {
  'use strict';
  var q = null, stored = null;
  try { q = new URLSearchParams(window.location.search).get('lang'); } catch (e) {}
  try { stored = window.localStorage.getItem('wow-lang'); } catch (e) {}
  var lang = (q === 'en' || q === 'nl') ? q : (stored === 'en' ? 'en' : 'nl');
  if (q === 'en' || q === 'nl') { try { window.localStorage.setItem('wow-lang', q); } catch (e) {} }

  window.WOW_LANG = lang;
  document.documentElement.lang = lang;

  // texts used by scripts
  window.WOW_STR = {
    nl: { copied: 'Link gekopieerd', copy: 'Kopieer link', share: 'De WOW Week in Alkmaar · Dutch Seating Company · 27 december – 3 januari',
          formOk: 'Bedankt! We hebben je aanmelding ontvangen en bevestigen per e-mail.', formErr: 'Vul je naam, een geldig e-mailadres en een dag in.' },
    en: { copied: 'Link copied', copy: 'Copy link', share: 'The WOW Week in Alkmaar · Dutch Seating Company · 27 December – 3 January',
          formOk: 'Thank you! We have received your sign-up and will confirm by email.', formErr: 'Please fill in your name, a valid email address and a day.' }
  }[lang];

  if (lang === 'en' && window.WOW_EN) {
    var D = window.WOW_EN;
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var v = D[el.getAttribute('data-i18n')];
      if (v == null) return;
      if (el.tagName === 'TITLE') document.title = v; else el.innerHTML = v;
    });
    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.getAttribute('data-i18n-attr').split('|').forEach(function (pair) {
        var p = pair.split(':'), v = D[p[1]];
        if (v != null) el.setAttribute(p[0], v);
      });
    });
  }

  document.querySelectorAll('[data-lang]').forEach(function (a) {
    var on = a.getAttribute('data-lang') === lang;
    a.classList.toggle('is-on', on);
    if (on) a.setAttribute('aria-current', 'true');
    a.addEventListener('click', function (e) {
      e.preventDefault();
      var to = a.getAttribute('data-lang');
      if (to === lang) return;
      try { window.localStorage.setItem('wow-lang', to); window.sessionStorage.setItem('wow-skip-entry', '1'); } catch (err) {}
      var u = new URL(window.location.href);
      if (to === 'en') u.searchParams.set('lang', 'en'); else u.searchParams.delete('lang');
      u.hash = '';
      window.location.href = u.toString();
    });
  });
})();
