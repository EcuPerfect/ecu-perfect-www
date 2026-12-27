/* ECU-Perfect portal messages ("Wiadomości") - shared widget for the panel and all applications.
   No supabase-js and no page CSS needed. Contract (SPEC_wiadomosci.md):
     ECUP_MSG.mount({
       el: <element where the envelope button is placed>,
       app: 'track' | 'portal',                       // records that the account uses the application
       lang: 'pl' | 'en' | function () { return 'pl'|'en'; },
       getToken: async function () { return '<user access token>' | null; },
       config: { url: '<supabase url>', key: '<publishable key>' },
       openApp: async function (app, path) { ... }   // optional (panel): open an app button with the login session, like the tile
     }) -> { refresh(), open(), destroy() }
   Button targets are resolved here, so applications never hard-code domains:
     app {app, path} -> https://<app>.ecu-perfect.pl<path>; download {slug} -> panel#download=<slug>;
     portal {path} -> https://ecu-perfect.pl<path>; url {url} -> only *.ecu-perfect.pl. */
(function () {
  var TX = {
    pl: { title: 'Wiadomości', empty: 'Brak wiadomości.', close: 'Zamknij', del: 'Usuń', delQ: 'Usunąć tę wiadomość?', unread: 'Oznacz jako nieprzeczytaną',
          from: 'Od', important: 'Ważne', err: 'Nie udało się wczytać wiadomości', admin: 'ECU-Perfect', more: 'Starsze' },
    en: { title: 'Messages', empty: 'No messages.', close: 'Close', del: 'Delete', delQ: 'Delete this message?', unread: 'Mark as unread',
          from: 'From', important: 'Important', err: 'Could not load messages', admin: 'ECU-Perfect', more: 'Older' }
  };
  var CSS = {
    btn: 'position:relative;padding:6px 12px;border-radius:10px;border:1px solid #262633;background:transparent;color:#f2f2f6;font-size:.95rem;cursor:pointer;font-family:inherit;margin:0 8px 0 0',
    badge: 'position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#e5202e;color:#fff;font-size:.72rem;font-weight:700;line-height:18px;text-align:center',
    wrap: 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;font-family:Segoe UI,system-ui,Arial,sans-serif',
    box: 'background:#15151d;color:#f2f2f6;border:1px solid #262633;border-radius:12px;padding:22px;max-width:640px;width:100%;max-height:90vh;overflow:auto;line-height:1.5',
    item: 'border:1px solid #262633;border-radius:10px;padding:12px 14px;margin:10px 0;cursor:pointer',
    unreadItem: 'border-left:3px solid #e5202e',
    meta: 'color:#9a9aab;font-size:.82rem',
    body: 'white-space:pre-wrap;margin:8px 0;font-size:.95rem',
    primary: 'padding:8px 16px;border-radius:10px;border:2px solid #e5202e;background:#e5202e;color:#fff;font-weight:700;font-size:.9rem;cursor:pointer;font-family:inherit;margin:4px 8px 0 0;text-decoration:none;display:inline-block',
    ghost: 'padding:8px 16px;border-radius:10px;border:2px solid #262633;background:transparent;color:#f2f2f6;font-weight:700;font-size:.9rem;cursor:pointer;font-family:inherit;margin:4px 8px 0 0',
    link: 'color:#ff4b57'
  };
  var URL_RE = /https:\/\/(?:[a-z0-9-]+\.)*ecu-perfect\.pl(?:\/[^\s]*)?/gi;
  function mk(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  function safePath(p) { return typeof p === 'string' && p.charAt(0) === '/' && p.charAt(1) !== '/' ? p : '/'; }
  function resolve(t) {
    if (!t || typeof t !== 'object') return null;
    if (t.type === 'app' && /^[a-z][a-z0-9_]{0,29}$/.test(t.app || '')) return 'https://' + t.app + '.ecu-perfect.pl' + safePath(t.path || '/');
    if (t.type === 'download' && /^[a-z0-9-]{1,60}$/.test(t.slug || '')) return 'https://ecu-perfect.pl/panel.html#download=' + t.slug;
    if (t.type === 'portal') return 'https://ecu-perfect.pl' + safePath(t.path);
    if (t.type === 'url' && /^https:\/\/([a-z0-9-]+\.)*ecu-perfect\.pl(\/|$)/i.test(t.url || '')) return t.url;
    return null;
  }
  function textWithLinks(parent, text) {
    var last = 0, m; URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = mk('a', CSS.link, m[0]); a.href = m[0]; a.target = '_blank'; a.rel = 'noopener'; parent.appendChild(a);
      last = m.index + m[0].length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  window.ECUP_MSG = {
    resolve: resolve,
    mount: function (o) {
      o = o || {};
      var timer = null, count = 0, alive = true;
      function L() { var l = typeof o.lang === 'function' ? o.lang() : o.lang; return TX[l === 'en' ? 'en' : 'pl']; }
      async function rpc(fn, args) {
        var tok = o.getToken ? await o.getToken() : null;
        if (!tok) throw new Error('not authenticated');
        var r = await fetch(String(o.config.url).replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
          method: 'POST', headers: { 'Content-Type': 'application/json', apikey: o.config.key, Authorization: 'Bearer ' + tok },
          body: JSON.stringify(args || {}) });
        var j = await r.json().catch(function () { return null; });
        if (!r.ok) throw new Error((j && j.message) || ('HTTP ' + r.status));
        return j;
      }
      var btn = mk('button', CSS.btn, '\u2709'); btn.type = 'button';
      var badge = mk('span', CSS.badge); badge.style.display = 'none'; btn.appendChild(badge);
      if (o.el) o.el.appendChild(btn);
      function paint() {
        btn.title = L().title;
        badge.textContent = count > 99 ? '99+' : String(count);
        badge.style.display = count > 0 ? '' : 'none';
      }
      async function refresh() {
        if (!alive) return;
        try { count = await rpc('msg_unread_count', { p_app: o.app || null }) || 0; } catch (e) { /* silent: no session or portal down */ }
        paint();
      }
      async function open() {
        var t = L();
        var wrap = mk('div', CSS.wrap), box = mk('div', CSS.box);
        wrap.appendChild(box); document.body.appendChild(wrap);
        wrap.onclick = function (ev) { if (ev.target === wrap) close(); };
        function close() { wrap.remove(); refresh(); }
        var head = mk('div', 'display:flex;justify-content:space-between;align-items:center');
        head.appendChild(mk('h2', 'margin:0;font-size:1.2rem', t.title));
        var cb = mk('button', CSS.ghost, t.close); cb.type = 'button'; cb.onclick = close; head.appendChild(cb);
        box.appendChild(head);
        var list = mk('div'); box.appendChild(list);
        var items = [];
        async function load(before) {
          var rows;
          try { rows = await rpc('my_messages', { p_limit: 30, p_before: before || null }); }
          catch (e) { list.appendChild(mk('p', 'color:#ff4b57', t.err + ': ' + e.message)); return; }
          if (!before && (!rows || !rows.length)) { list.appendChild(mk('p', CSS.meta, t.empty)); return; }
          rows.forEach(function (m) { items.push(m); list.appendChild(row(m)); });
          if (rows.length === 30) {
            var more = mk('button', CSS.ghost, t.more); more.type = 'button';
            more.onclick = function () { more.remove(); load(rows[rows.length - 1].created_at); };
            list.appendChild(more);
          }
        }
        function row(m) {
          var it = mk('div', CSS.item + (m.read ? '' : ';' + CSS.unreadItem));
          var top = mk('div', 'display:flex;justify-content:space-between;gap:10px');
          top.appendChild(mk('b', '', (m.important ? '\u2757 ' : '') + m.title));
          top.appendChild(mk('span', CSS.meta, new Date(m.created_at).toLocaleString(L() === TX.en ? 'en-GB' : 'pl-PL')));
          it.appendChild(top);
          it.appendChild(mk('div', CSS.meta, t.from + ': ' + (m.sender_kind === 'admin' ? t.admin : m.sender_name)));
          var det = mk('div'); det.style.display = 'none';
          var body = mk('div', CSS.body); textWithLinks(body, m.body || ''); det.appendChild(body);
          (m.buttons || []).forEach(function (b, i) {
            var href = resolve(b.target); if (!href) return;
            var a = mk('a', i === 0 ? CSS.primary : CSS.ghost, b.label); a.href = href; a.target = '_blank'; a.rel = 'noopener';
            a.onclick = function (ev) {
              ev.stopPropagation();
              if (o.openApp && b.target && b.target.type === 'app' && /^[a-z][a-z0-9_]{0,29}$/.test(b.target.app || '')) {
                ev.preventDefault(); o.openApp(b.target.app, safePath(b.target.path || '/'));
              }
            };
            det.appendChild(a);
          });
          var act = mk('div', 'margin-top:8px');
          var un = mk('button', CSS.ghost, t.unread); un.type = 'button';
          un.onclick = async function (ev) { ev.stopPropagation(); try { await rpc('msg_mark', { p_ids: [m.id], p_read: false }); m.read = false; it.style.cssText = CSS.item + ';' + CSS.unreadItem; } catch (e) {} };
          var del = mk('button', CSS.ghost, t.del); del.type = 'button';
          del.onclick = async function (ev) { ev.stopPropagation(); if (!confirm(t.delQ)) return; try { await rpc('msg_delete', { p_ids: [m.id] }); it.remove(); } catch (e) {} };
          act.appendChild(un); act.appendChild(del); det.appendChild(act);
          it.appendChild(det);
          it.onclick = async function () {
            var show = det.style.display === 'none'; det.style.display = show ? '' : 'none';
            if (show && !m.read) { try { await rpc('msg_mark', { p_ids: [m.id], p_read: true }); m.read = true; it.style.cssText = CSS.item; } catch (e) {} }
          };
          return it;
        }
        load(null);
      }
      btn.onclick = open;
      function onVis() { if (document.visibilityState === 'visible') refresh(); }
      document.addEventListener('visibilitychange', onVis);
      timer = setInterval(refresh, 60000);
      paint(); refresh();
      return {
        refresh: refresh, open: open,
        destroy: function () { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVis); btn.remove(); }
      };
    }
  };
})();
