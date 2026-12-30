// Mini App host on full screen (run.html) - shared by the ECU-Perfect Launcher APK (copied into host.html by
// 02_APPS\launcher\android\prepare_www.mjs) and the portal installed as an app on a computer (PWA, display-mode standalone).
// In an ordinary browser tab it does nothing. Platform bar hidden: its actions (Permissions, Contact, Report, Close) go to a small
// overlay button "⋮", platform messages to an overlay, car / GPS state bars to the bottom. Leaving while a car or GPS is connected
// asks "Close the application?" (Launcher: system back; computer: the browser asks before closing the window).
// Journal lines (Launcher "☰ → Journal") when diag.js is loaded.
(function () {
  'use strict';
  var P = (window.Capacitor && window.Capacitor.Plugins) || {}, LAUNCHER = !!window.LAUNCHER_APP;
  var PWA = !LAUNCHER && window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches);
  if (!LAUNCHER && !PWA) return;   // ordinary browser tab: the normal bar of run.html stays
  function lang() { return window.I18N ? I18N.lang() : ((navigator.language || 'pl').toLowerCase().indexOf('pl') === 0 ? 'pl' : 'en'); }
  function tr(pl, en) { return lang() === 'en' ? en : pl; }
  function $(id) { return document.getElementById(id); }
  var css = document.createElement('style');
  css.textContent = 'body.launcher #bar{display:none!important}'
    + 'body.launcher{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);box-sizing:border-box}'
    + 'body.launcher #vdaBar,body.launcher #gpsBar{position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom));z-index:9;border-radius:10px;opacity:.94;border:0}'
    + 'body.launcher #gpsBar{bottom:calc(52px + env(safe-area-inset-bottom))}'
    + '#lhBtn{position:fixed;top:calc(6px + env(safe-area-inset-top));right:6px;z-index:11;background:rgba(21,21,29,.85);color:#f2f2f6;border:1px solid #262633;border-radius:18px;padding:4px 10px;font-size:1.1rem}'
    + '#lhToast{position:fixed;left:50%;transform:translateX(-50%);top:calc(48px + env(safe-area-inset-top));z-index:11;background:rgba(21,21,29,.95);color:#f2f2f6;border:1px solid #262633;border-radius:10px;padding:8px 12px;font-size:.88rem;max-width:86vw}';
  document.head.appendChild(css);
  document.body.classList.add('launcher');
  // overlay button: platform actions of the hidden bar
  var b = document.createElement('button'); b.id = 'lhBtn'; b.type = 'button'; b.textContent = '⋮'; document.body.appendChild(b);
  b.onclick = function () {
    var d = document.createElement('div'); d.className = 'dlg'; var box = document.createElement('div'); box.className = 'box'; d.appendChild(box);
    var t = document.createElement('b'); t.textContent = ($('title') && $('title').textContent) || ''; box.appendChild(t);
    var v = document.createElement('div'); v.className = 'muted'; v.textContent = [($('org') && $('org').textContent) || '', ($('ver') && $('ver').textContent) || ''].join(' ').trim(); box.appendChild(v);
    ['perm', 'contact', 'report'].forEach(function (id) {
      var src = $(id); if (!src || src.classList.contains('hidden') || !src.textContent) return;
      var x = document.createElement('button'); x.type = 'button'; x.className = 'ghost'; x.style.cssText = 'display:block;width:100%;margin-top:10px'; x.textContent = src.textContent;
      x.onclick = function () { d.remove(); src.click(); }; box.appendChild(x);
    });
    var c = document.createElement('button'); c.type = 'button'; c.style.cssText = 'display:block;width:100%;margin-top:10px'; c.textContent = tr('Zamknij aplikację', 'Close the application');
    c.onclick = function () { d.remove(); leave(); }; box.appendChild(c);
    var k = document.createElement('button'); k.type = 'button'; k.className = 'ghost'; k.style.cssText = 'display:block;width:100%;margin-top:10px'; k.textContent = tr('Wróć do aplikacji', 'Back to the application');
    k.onclick = function () { d.remove(); }; box.appendChild(k);
    d.onclick = function (e) { if (e.target === d) d.remove(); };
    document.body.appendChild(d);
  };
  // platform messages (toast of the hidden bar) as an overlay for 6 s
  var toast = $('toast'), ov = document.createElement('div'); ov.id = 'lhToast'; ov.className = 'hidden'; document.body.appendChild(ov);
  if (toast) new MutationObserver(function () {
    var t = toast.textContent.trim(); ov.textContent = t; ov.classList.toggle('hidden', !t); if (t && window.LDIAG) LDIAG.add('toast', t);
    clearTimeout(ov._t); ov._t = setTimeout(function () { ov.classList.add('hidden'); }, 6000);
  }).observe(toast, { childList: true, characterData: true, subtree: true });
  // journal: state of the car / GPS bars (connected, lost, demo …) – one line per change
  ['vdaBar', 'gpsBar'].forEach(function (id) {
    var e = $(id), last = ''; if (!e || !window.MutationObserver) return;
    new MutationObserver(function () {
      var st = e.classList.contains('hidden') ? 'hidden' : (e.className + ' ' + (e.textContent || '').trim().split('·')[0]).trim().slice(0, 80);
      if (st !== last) { last = st; if (window.LDIAG) LDIAG.add(id, st); }
    }).observe(e, { attributes: true, attributeFilter: ['class'], childList: true });
  });
  // "back": open platform dialog first, then a question when a car / GPS is connected
  function busy() { return ['vdaBar', 'gpsBar'].some(function (id) { var e = $(id); return e && !e.classList.contains('hidden') && e.textContent.trim(); }); }
  var leaving = false;
  function leave() { leaving = true; try { if (P.KeepAwake) P.KeepAwake.allowSleep(); } catch (e) { } location.href = LAUNCHER ? 'index.html' : 'panel.html'; }
  // computer: closing the window / going back while a car or GPS is connected -> the browser asks first
  window.addEventListener('beforeunload', function (e) { if (!LAUNCHER && !leaving && busy()) { e.preventDefault(); e.returnValue = ''; } });
  function ask() {
    var d = document.createElement('div'); d.className = 'dlg'; var box = document.createElement('div'); box.className = 'box'; d.appendChild(box);
    var q = document.createElement('div'); q.textContent = tr('Zamknąć aplikację? Połączenie z autem / GPS zostanie przerwane, a niezapisany pomiar przepadnie.', 'Close the application? The car / GPS connection stops and an unsaved measurement is lost.'); box.appendChild(q);
    var r = document.createElement('div'); r.className = 'row';
    var y = document.createElement('button'); y.type = 'button'; y.textContent = tr('Zamknij', 'Close'); y.onclick = function () { d.remove(); leave(); };
    var n = document.createElement('button'); n.type = 'button'; n.className = 'ghost'; n.textContent = tr('Zostań', 'Stay'); n.onclick = function () { d.remove(); };
    r.appendChild(y); r.appendChild(n); box.appendChild(r); document.body.appendChild(d);
  }
  if (P.App) P.App.addListener('backButton', function () {
    var dl = document.querySelectorAll('.dlg');
    if (dl.length) {   // a platform dialog is open: press its own cancel/close button (the dialog may be awaited by the platform)
      var bs = dl[dl.length - 1].querySelectorAll('button'), hit = null;
      bs.forEach(function (x) { if (/^(Anuluj|Cancel|Zamknij|Close|Nie|No|Zostań|Stay|Wróć do aplikacji|Back to the application)$/i.test(x.textContent.trim())) hit = x; });
      if (hit) hit.click();
      return;
    }
    if (busy()) ask(); else leave();
  });
  // Launcher: a home screen shortcut tapped while this Mini App is open -> back to the tile screen, which opens the chosen app
  if (P.LauncherShortcuts) P.LauncherShortcuts.addListener('open', function () { if (busy()) ask(); else leave(); });
  // keep the screen on while the Mini App is open (Launcher setting, default yes)
  if (LAUNCHER) { var eff = {}; try { eff = JSON.parse(localStorage.getItem('launcher.effective') || '{}'); } catch (e) { }
    if (eff.keep_awake !== '0' && P.KeepAwake) P.KeepAwake.keepAwake().catch(function () { }); }
})();
