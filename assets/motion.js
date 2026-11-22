/* Motion that shows work in progress or answers what the reader did:
   - a thin bar at the top while live data loads;
   - the live-spending chart grows in once, and the simulator phase bar fills, when seen.
   (Jumping to a section already flashes it: section.sec:target in api/_seo.js.)
   CSS (glass.css "APPLE LAYER") holds the styles and turns these off under Reduce Motion. */
(function () {
  'use strict';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // every scripted smooth scroll reads this, so Reduce Motion jumps instead of gliding
  window.AV_SCROLL = reduce ? 'auto' : 'smooth';
  // the top-bar menu sheet closes once focus leaves it (it covers the page while open)
  document.addEventListener('focusout', function (e) {
    var d = e.target.closest && e.target.closest('details.lnav-menu');
    if (d && d.open && !d.contains(e.relatedTarget)) d.open = false;
  });
  // grow-ins only hide their start state when they are sure to run
  if (!reduce && 'IntersectionObserver' in window) document.documentElement.classList.add('js-motion');

  // Progress bar: any fetch still running after 250ms shows it; it creeps toward 90%
  //    and completes when the last request settles. Beacons and the tiny board ping skip it.
  var bar = null, live = 0, timer = 0, creep = 0, p = 0;
  function set(v) { p = v; bar.firstChild.style.transform = 'scaleX(' + v + ')'; }
  function start() {
    if (live++ > 0) return;
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (!bar) { bar = document.createElement('div'); bar.id = 'av-progress'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>'; document.body.appendChild(bar); }
      clearInterval(creep); set(0.08); bar.classList.add('on');
      creep = setInterval(function () { set(p + (0.9 - p) * 0.08); }, 300);
    }, 250);
  }
  function done() {
    if (--live > 0) return;
    live = 0; clearTimeout(timer); clearInterval(creep);
    if (!bar || !bar.classList.contains('on')) return;
    set(1);
    setTimeout(function () { if (!live) { bar.classList.remove('on'); setTimeout(function () { if (!live) set(0); }, 320); } }, 220);
  }
  var nativeFetch = window.fetch;
  if (nativeFetch && !reduce) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if ((init && init.keepalive) || /\/api\/(a|analytics)\b|board=1/.test(url)) return nativeFetch.apply(this, arguments);
      start();
      var res;
      try { res = nativeFetch.apply(this, arguments); } catch (e) { done(); throw e; }
      res.then(done, done);
      return res;
    };
  }

  // Grow-in once seen.
  if (reduce || !('IntersectionObserver' in window)) return;
  function whenSeen(el, fn, threshold) {
    new IntersectionObserver(function (es, o) { if (es[0].isIntersecting) { o.disconnect(); fn(); } }, { threshold: threshold || 0.35 }).observe(el);
  }
  function boot() {
    var spark = document.getElementById('st-spark');
    if (spark) {
      var seen = false;
      var grow = function () {
        var bars = spark.querySelectorAll('.hi-bar');
        if (!bars.length) return;
        for (var i = 0; i < bars.length; i++) bars[i].style.setProperty('--i', i);
        spark.classList.remove('grow'); void spark.offsetWidth; spark.classList.add('grow');
      };
      whenSeen(spark, function () { seen = true; grow(); });
      new MutationObserver(function () { if (seen) grow(); }).observe(spark, { childList: true });
    }
    var ssp = document.querySelector('.tile-ssp');
    if (ssp) whenSeen(ssp, function () { ssp.classList.add('in'); }, 0.5);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
