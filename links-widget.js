/* ECU-Perfect "Related" panel (document links) - shared widget for all applications. No supabase-js and no page CSS needed.
   Contract (SPEC_powiazania_dokumentow.md):
     ECUP_LINKS.mount({
       el: <container element>,
       app: 'logperfect', type: 'log', id: '<document id>',        // the document shown on the page (always the caller's own)
       lang: 'pl' | 'en' | function () { return 'pl'|'en'; },
       getToken: async function () { return '<user access token>' | null; },
       getSession: async function () { return {access_token, refresh_token} | null; },   // optional: "Open" goes straight to the app
       config: { url: '<supabase url>', key: '<publishable key>' },
       onChange: function (count) {},                                // optional: number of linked documents after each refresh
       children: true                                                // optional: also links of the document's parts (id "<id>/...", e.g. DynoPerfect phases)
     }) -> { refresh(), destroy() }
   Descriptions come live from the owning application: GET <apps.doc_url>?items=<type>:<id>,... with the user token
   -> [{type, id, status: active|deleted|missing|forbidden, title, subtitle, at}]. A spare copy is kept in the portal. */
(function () {
  var TX = {
    pl: { title: 'Powiązane', none: 'Brak powiązanych dokumentów.', open: 'Otwórz', unlink: 'Odłącz', unlinkQ: 'Odłączyć ten dokument? Powiązanie zniknie także w drugiej aplikacji.',
          view: 'Link podglądu', viewInfo: 'Kto ma ten link, widzi ten dokument bez logowania, tylko do odczytu. Wklejony w innej aplikacji w pole „Połącz” tworzy powiązanie.',
          copy: 'Kopiuj', copied: 'Skopiowano', newLink: 'Nowy link', newQ: 'Utworzyć nowy link? Stary przestanie działać – także w powiązaniach innych osób.',
          off: 'Wyłącz link', offQ: 'Wyłączyć link podglądu? Przestanie działać – także w powiązaniach innych osób.', offDone: 'Link wyłączony.',
          connect: 'Połącz', paste: 'Połącz – wklej link podglądu z innej aplikacji', unavailable: 'dane niedostępne', deleted: 'w koszu',
          noAnswer: 'aplikacja nie odpowiada', suspended: 'aplikacja chwilowo wyłączona', foreign: 'cudzy dokument (link podglądu)', close: 'Zamknij', part: 'dotyczy',
          err: 'Błąd', badLink: 'To nie jest link podglądu ECU-Perfect (oczekiwano https://ecu-perfect.pl/v.html#…).' },
    en: { title: 'Related', none: 'No related documents.', open: 'Open', unlink: 'Unlink', unlinkQ: 'Unlink this document? The link disappears in the other application too.',
          view: 'View link', viewInfo: 'Anyone with this link can see this document without logging in, read-only. Pasted in another application in the "Connect" field it creates a link.',
          copy: 'Copy', copied: 'Copied', newLink: 'New link', newQ: 'Create a new link? The old one stops working – also in other people\'s links.',
          off: 'Turn link off', offQ: 'Turn the view link off? It stops working – also in other people\'s links.', offDone: 'Link turned off.',
          connect: 'Connect', paste: 'Connect – paste a view link from another application', unavailable: 'data not available', deleted: 'in trash',
          noAnswer: 'application does not answer', suspended: 'application temporarily turned off', foreign: 'someone else\'s document (view link)', close: 'Close', part: 'for',
          err: 'Error', badLink: 'This is not an ECU-Perfect view link (expected https://ecu-perfect.pl/v.html#…).' }
  };
  var ERR = {
    VIEW_LINK_INVALID: ['Link podglądu jest nieważny albo wyłączony przez właściciela.', 'The view link is invalid or turned off by its owner.'],
    LINK_SELF: ['Nie można połączyć dokumentu z nim samym.', 'A document cannot be linked with itself.'],
    LINK_NODE_FULL: ['Za dużo dokumentów w jednym powiązaniu (max 50).', 'Too many documents in one link (max 50).'],
    LINK_DOC_INVALID: ['Nieobsługiwany rodzaj dokumentu.', 'Unsupported document type.']
  };
  var C = {
    box: 'border:1px solid #262633;border-radius:12px;padding:16px;margin:14px 0;background:#15151d;color:#f2f2f6;font-family:Segoe UI,system-ui,Arial,sans-serif;line-height:1.5',
    h: 'margin:0 0 10px;font-size:1rem;font-weight:700;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap',
    item: 'display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #262633;flex-wrap:wrap',
    meta: 'color:#f2f2f6;font-size:.88rem',
    a: 'color:#ff4b57;text-decoration:underline;text-underline-offset:2px;font-weight:600;cursor:pointer',
    btn: 'padding:6px 12px;border-radius:10px;border:2px solid #262633;background:transparent;color:#f2f2f6;font-weight:700;font-size:.85rem;cursor:pointer;font-family:inherit',
    pri: 'padding:6px 12px;border-radius:10px;border:2px solid #e5202e;background:#e5202e;color:#fff;font-weight:700;font-size:.85rem;cursor:pointer;font-family:inherit',
    inp: 'flex:1;min-width:200px;padding:8px 10px;border-radius:8px;border:1px solid #262633;background:#0f0f16;color:#f2f2f6;font-family:inherit',
    msg: 'font-size:.85rem;margin-top:6px'
  };
  function mk(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  // QR code of the view link: qrcode-generator (MIT, Kazuhiko Arase) loaded from the portal; drawn in the browser (the address holds a token)
  var qrLoading = null;
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (!qrLoading) qrLoading = new Promise(function (ok, bad) {
      var sc = document.createElement('script'); sc.src = 'https://ecu-perfect.pl/vendor/qrcode.js';
      sc.onload = function () { window.qrcode ? ok(window.qrcode) : bad(new Error('qrcode')); }; sc.onerror = function () { qrLoading = null; bad(new Error('qrcode')); };
      document.head.appendChild(sc);
    });
    return qrLoading;
  }
  var TOKEN_RE = /^https:\/\/(?:www\.)?ecu-perfect\.pl\/v\.html#([A-Za-z0-9_-]{22,64})$/;

  function mount(o) {
    if (!o || !o.el || !o.app || !o.type || !o.id || !o.config) throw new Error('ECUP_LINKS.mount: el, app, type, id, config required');
    var dead = false;
    function L() { var l = typeof o.lang === 'function' ? o.lang() : o.lang; return l === 'en' ? 'en' : 'pl'; }
    function t(k) { return TX[L()][k]; }
    function errText(m) { for (var k in ERR) if (String(m).indexOf(k) >= 0) return ERR[k][L() === 'en' ? 1 : 0]; return t('err') + ': ' + m; }
    async function rpc(fn, args) {
      var tok = await o.getToken(); if (!tok) throw new Error('not authenticated');
      var r = await fetch(String(o.config.url).replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: o.config.key, Authorization: 'Bearer ' + tok }, body: JSON.stringify(args || {}) });
      var j = null; try { j = await r.json(); } catch (e) { }
      if (!r.ok) throw new Error((j && (j.message || j.hint)) || ('HTTP ' + r.status));
      return j;
    }
    // descriptions from the owning applications, in parallel, ~3 s limit each
    function isSelf(m) { return m.app === o.app && m.type === o.type && m.id === o.id; }
    function isAnchor(m) { return m.app === o.app && (isSelf(m) || (o.children && m.id.indexOf(o.id + '/') === 0)); }
    async function describe(data) {
      var byApp = {}, out = {}, foreign = [];
      data.nodes.forEach(function (n) { n.members.forEach(function (m) {
        if (isSelf(m)) return;
        if (m.foreign) { if (m.view_token) foreign.push(m); return; }   // someone else's document: described through its view link
        (byApp[m.app] = byApp[m.app] || []).push(m.type + ':' + m.id);
      }); });
      var tok = await o.getToken();
      await Promise.all(foreign.map(async function (m) {
        var a = data.apps[m.app]; if (!a || !a.doc_url || !a.active || !ownUrl(a.doc_url)) return;
        var ctl = new AbortController(); var tm = setTimeout(function () { ctl.abort(); }, 3000);
        try {
          var r = await fetch(a.doc_url + (a.doc_url.indexOf('?') >= 0 ? '&' : '?') + 'view=' + m.view_token + '&lang=' + L(), { signal: ctl.signal });
          if (r.ok) (await r.json()).forEach(function (d) { out[m.app + '/' + d.type + '/' + d.id] = d; });
        } catch (e) { } finally { clearTimeout(tm); }
      }));
      await Promise.all(Object.keys(byApp).map(async function (app) {
        var a = data.apps[app]; if (!a || !a.doc_url || !a.active || !ownUrl(a.doc_url)) return;
        var ctl = new AbortController(); var tm = setTimeout(function () { ctl.abort(); }, 3000);
        try {
          var r = await fetch(a.doc_url + (a.doc_url.indexOf('?') >= 0 ? '&' : '?') + 'items=' + byApp[app].map(encodeURIComponent).join(',') + '&lang=' + L(),
                              { headers: { Authorization: 'Bearer ' + tok }, signal: ctl.signal });
          if (r.ok) (await r.json()).forEach(function (d) { out[app + '/' + d.type + '/' + d.id] = d; });
          else out['!' + app] = true;
        } catch (e) { out['!' + app] = true; } finally { clearTimeout(tm); }
      }));
      var cache = Object.keys(out).filter(function (k) { return k.charAt(0) !== '!' && out[k].status === 'active'; }).map(function (k) {
        var p = k.split('/'), d = out[k]; return { app: p[0], type: d.type, id: d.id, title: d.title || '', at: d.at || null };
      });
      if (cache.length) rpc('link_cache', { p_items: cache }).catch(function () { });
      return out;
    }
    // the user token / session goes only to own application addresses (ZASADY §Q)
    function ownUrl(u) { return /^https:\/\/([a-z0-9-]+\.)*ecu-perfect\.pl(\/|$|\?|#)/i.test(u || ''); }
    async function openMember(m, a) {
      if (m.foreign) { if (m.view_token) window.open('https://ecu-perfect.pl/v.html#' + m.view_token, '_blank', 'noopener'); return; }
      var s = o.getSession ? await o.getSession() : null;
      if (s && s.access_token && a && a.url && ownUrl(a.url)) {
        var base = a.url + (/\/$/.test(a.url) ? '' : '/');
        window.open(base + 'open#type=' + encodeURIComponent(m.type) + '&id=' + encodeURIComponent(m.id) + '&access_token=' + encodeURIComponent(s.access_token) +
                    '&refresh_token=' + encodeURIComponent(s.refresh_token || ''), '_blank', 'noopener');
      } else window.open('https://ecu-perfect.pl/open.html#app=' + m.app + '&type=' + m.type + '&id=' + encodeURIComponent(m.id), '_blank', 'noopener');
    }
    function viewDialog() {
      var wrap = mk('div', 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px');
      var box = mk('div', C.box + ';max-width:560px;width:100%');
      box.appendChild(mk('div', C.h, t('view')));
      box.appendChild(mk('div', C.meta, t('viewInfo')));
      var inp = mk('input', C.inp + ';width:100%;margin:12px 0 4px'); inp.readOnly = true; box.appendChild(inp);
      var msg = mk('div', C.msg); var row = mk('div', 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px');
      var bCopy = mk('button', C.pri, t('copy')), bNew = mk('button', C.btn, t('newLink')), bOff = mk('button', C.btn, t('off')), bClose = mk('button', C.btn, t('close'));
      [bCopy, bNew, bOff, bClose].forEach(function (b) { b.type = 'button'; row.appendChild(b); });
      var qrBox = mk('div', 'text-align:center;margin-top:14px'); var qrImg = mk('img', 'width:220px;height:220px;background:#fff;border-radius:6px;display:none'); qrImg.alt = 'QR';
      qrBox.appendChild(qrImg);
      box.appendChild(row); box.appendChild(qrBox); box.appendChild(msg); wrap.appendChild(box); document.body.appendChild(wrap);
      function drawQr(url) {
        if (!url) { qrImg.style.display = 'none'; return; }
        loadQr().then(function (qrcode) {
          var q = qrcode(0, 'M'); q.addData(url); q.make();
          var n = q.getModuleCount(), cell = Math.max(2, Math.floor(220 / (n + 8)));
          qrImg.src = q.createDataURL(cell, cell * 4); qrImg.style.display = 'inline-block';
        }).catch(function () { qrImg.style.display = 'none'; });
      }
      async function load(fresh) {
        try { var r = await rpc('view_link_get', { p_app: o.app, p_type: o.type, p_id: o.id, p_new: !!fresh }); inp.value = r.url; bCopy.disabled = false; bOff.disabled = false; msg.textContent = ''; drawQr(r.url); }
        catch (e) { msg.textContent = errText(e.message); }
      }
      bCopy.onclick = function () { inp.select(); (navigator.clipboard ? navigator.clipboard.writeText(inp.value) : Promise.reject()).catch(function () { document.execCommand('copy'); }); msg.textContent = t('copied'); };
      bNew.onclick = function () { if (confirm(t('newQ'))) load(true); };
      bOff.onclick = async function () {
        if (!confirm(t('offQ'))) return;
        try { await rpc('view_link_revoke', { p_app: o.app, p_type: o.type, p_id: o.id }); inp.value = ''; bCopy.disabled = true; bOff.disabled = true; msg.textContent = t('offDone'); drawQr(null); }
        catch (e) { msg.textContent = errText(e.message); }
      };
      bClose.onclick = function () { wrap.remove(); };
      wrap.onclick = function (ev) { if (ev.target === wrap) wrap.remove(); };
      load(false);
    }
    async function refresh() {
      if (dead) return;
      var box = mk('div', C.box), head = mk('div', C.h);
      head.appendChild(mk('span', null, t('title')));
      var bView = mk('button', C.btn, t('view')); bView.type = 'button'; bView.onclick = viewDialog; head.appendChild(bView);
      box.appendChild(head);
      var list = mk('div'); box.appendChild(list);
      var row = mk('div', 'display:flex;gap:8px;margin-top:12px;flex-wrap:wrap');
      var inp = mk('input', C.inp); inp.placeholder = t('paste');
      var bCon = mk('button', C.pri, t('connect')); bCon.type = 'button'; bCon.disabled = true; bCon.style.opacity = '.5';
      inp.oninput = function () { var ok = inp.value.trim() !== ''; bCon.disabled = !ok; bCon.style.opacity = ok ? '1' : '.5'; };
      row.appendChild(inp); row.appendChild(bCon); box.appendChild(row);
      var msg = mk('div', C.msg); box.appendChild(msg);
      o.el.innerHTML = ''; o.el.appendChild(box);
      bCon.onclick = async function () {
        var m = TOKEN_RE.exec(inp.value.trim());
        if (!m) { msg.textContent = t('badLink'); return; }
        try { await rpc('link_connect', { p_token: m[1], p_app: o.app, p_type: o.type, p_id: o.id, p_relation: 'related' }); refresh(); }
        catch (e) { msg.textContent = errText(e.message); }
      };
      var data;
      try { data = await rpc('link_list', { p_app: o.app, p_type: o.type, p_id: o.id, p_children: !!o.children }); }
      catch (e) { list.appendChild(mk('div', C.meta, errText(e.message))); return; }
      var desc = await describe(data), count = 0;
      data.nodes.forEach(function (n) {
        var anchor = n.members.filter(isAnchor)[0];                  // the part of this document the node hangs on (itself or e.g. one phase)
        var part = anchor && !isSelf(anchor) ? anchor : null, partD = part ? desc[part.app + '/' + part.type + '/' + part.id] : null;
        var partName = part ? ((partD && partD.title) || part.title || (data.types[part.app + '/' + part.type] || {})[L()] || part.id) : null;
        n.members.forEach(function (m) {
        if (isAnchor(m)) return;
        count++;
        var a = data.apps[m.app] || {}, d = desc[m.app + '/' + m.type + '/' + m.id], tn = data.types[m.app + '/' + m.type];
        var it = mk('div', C.item), left = mk('div', 'min-width:0;flex:1');
        var appName = (L() === 'en' ? a.title_en : a.title_pl) || m.app, typeName = tn ? tn[L()] : m.type;
        var title = d && d.status === 'active' ? d.title : m.title;
        var state = !a.active ? t('suspended') : m.state === 'deleted' ? t('deleted') : !m.available ? t('unavailable')
                  : d && d.status !== 'active' ? t('unavailable') : !d && desc['!' + m.app] ? t('noAnswer') : '';
        var top = mk('div');
        var ln = mk('a', C.a, appName + ' · ' + (title || typeName));
        if (state === '' || state === t('noAnswer')) ln.onclick = function () { openMember(m, a); }; else ln.style.cssText = 'color:#f2f2f6;font-weight:600;text-decoration:none;cursor:default';
        top.appendChild(ln); left.appendChild(top);
        var sub = [typeName];
        if (d && d.subtitle) sub.push(d.subtitle);
        var at = (d && d.at) || m.at; if (at) sub.push(new Date(at).toLocaleString(L() === 'en' ? 'en-GB' : 'pl-PL'));
        if (part) sub.push(t('part') + ': ' + partName);
        if (m.foreign) sub.push(t('foreign'));
        if (state) sub.push(state);
        left.appendChild(mk('div', C.meta, sub.join(' · ')));
        var bU = mk('button', C.btn, t('unlink')); bU.type = 'button';
        bU.onclick = async function () {
          if (!confirm(t('unlinkQ'))) return;
          try { await rpc('link_remove', { p_node: n.node, p_app: m.app, p_type: m.type, p_id: m.id }); refresh(); } catch (e) { msg.textContent = errText(e.message); }
        };
        it.appendChild(left); it.appendChild(bU); list.appendChild(it);
        });
      });
      if (!count) list.appendChild(mk('div', C.meta, t('none')));
      if (o.onChange) try { o.onChange(count); } catch (e) { }
    }
    refresh();
    return { refresh: refresh, destroy: function () { dead = true; o.el.innerHTML = ''; } };
  }
  window.ECUP_LINKS = { mount: mount };
})();
