/* ECU-Perfect – Mini Apps in the panel (panel.html):
     ECUP_MINI.mountCreator({ el, sb, lang, dl, file })  tab "Moje Mini Apps": publisher profile, my Mini Apps, submissions, sending a
                                                   new application / version (ZIP) or a tile change for the operator's approval;
                                                   file = ZIP already chosen (miniapp-test.html): the form opens with it once the profile is there
     ECUP_MINI.mountData({ el, sb, lang })         "Moje dane aplikacji": documents of Mini Apps per application – export (JSON), delete
   Decisions are taken by the database (publisher_profile_*, miniapp_submit_begin, miniapp_my_*); the files go to the downloads
   service (POST <dl>/api/v1/miniapp/submit), which checks the package and keeps it in quarantine until the operator approves it. */
(function () {
  'use strict';
  var MAX_ZIP = 5 * 1024 * 1024, MAX_ICON = 300 * 1024, ICON_PX = 256;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn) { var b = el('button', cls || '', text); b.type = 'button'; b.onclick = fn; return b; }
  function field(box, label, input) { var l = el('label', '', label); box.appendChild(l); box.appendChild(input); return input; }
  function inp(max, ph) { var i = el('input'); i.type = 'text'; i.maxLength = max; if (ph) i.placeholder = ph; i.style.cssText = 'width:100%;padding:9px 11px;border-radius:8px;border:1px solid var(--line);background:#0f0f16;color:var(--txt);font:inherit'; return i; }
  function area(max) { var t = el('textarea'); t.maxLength = max; t.rows = 3; t.style.cssText = 'width:100%;padding:9px 11px;border-radius:8px;border:1px solid var(--line);background:#0f0f16;color:var(--txt);font:inherit'; return t; }
  function fmtDate(x) { try { return new Date(x).toLocaleString(); } catch (e) { return ''; } }
  function errMsg(e) { var m = String((e && e.message) || e || ''); var i = m.indexOf(':'); return /^[A-Z_]{3,40}:/.test(m) ? m.slice(i + 1).trim() : m; }
  function fileB64(blob) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1] || ''); }; r.onerror = rej; r.readAsDataURL(blob); });
  }
  // tile image: centre crop to a square, scaled to 256 px, saved as PNG (smaller images are scaled up)
  function squarePng(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var s = Math.min(im.naturalWidth, im.naturalHeight), c = document.createElement('canvas'); c.width = c.height = ICON_PX;
        c.getContext('2d').drawImage(im, (im.naturalWidth - s) / 2, (im.naturalHeight - s) / 2, s, s, 0, 0, ICON_PX, ICON_PX);
        URL.revokeObjectURL(url); c.toBlob(function (b) { b ? res(b) : rej(new Error('PNG')); }, 'image/png');
      };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('image')); };
      im.src = url;
    });
  }

  function mountCreator(o) {
    var sb = o.sb, root = o.el, dl = (o.dl || 'https://downloads.ecu-perfect.pl').replace(/\/$/, '');
    function tr(pl, en) { return (o.lang ? o.lang() : 'pl') === 'en' ? en : pl; }
    var state = null, subs = [], fileUsed = false;
    async function token() { var s = (await sb.auth.getSession()).data.session; return s ? s.access_token : null; }
    function msg(box, text, cls) { box.textContent = text || ''; box.className = 'msg' + (cls ? ' ' + cls : ''); }

    async function load() {
      root.innerHTML = ''; root.appendChild(el('div', 'small', tr('Wczytywanie…', 'Loading…')));
      var a = await sb.rpc('publisher_profile_get'), b = await sb.rpc('miniapp_my_submissions');
      if (a.error) { root.innerHTML = ''; root.appendChild(el('div', 'msg err', errMsg(a.error))); return; }
      state = a.data; subs = b.error ? [] : b.data || [];
      render();
    }
    function render() {
      root.innerHTML = '';
      var intro = el('div', 'card');
      intro.appendChild(el('h2', '', tr('Moje Mini Apps', 'My Mini Apps')));
      intro.appendChild(el('div', 'small', tr('Mini App to prosta aplikacja (HTML + JavaScript, np. zrobiona z pomocą AI), która działa w portalu w bezpiecznej ramce. Wyślij paczkę ZIP – administrator ją sprawdzi i zatwierdzi. Po zatwierdzeniu aplikacja pojawi się w Panelu → Aplikacje społeczności, w folderze z Twoją nazwą wydawcy.',
        'A Mini App is a simple application (HTML + JavaScript, e.g. made with AI help) that runs in the portal in a secure frame. Send a ZIP package – the administrator checks and approves it. After approval it appears in Panel → Community applications, in a folder with your publisher name.')));
      if (!o.file) {   // in the panel: link to the test page (on the test page itself the ZIP is already chosen)
        var tb = btn(tr('Testuj ZIP przed wysłaniem', 'Test a ZIP before sending'), 'ghost sm', function () { location.href = 'miniapp-test.html'; });
        tb.style.marginTop = '10px'; intro.appendChild(tb);
      }
      root.appendChild(intro);
      if (!state.submit_allowed) { intro.appendChild(el('div', 'notice', tr('Wysyłanie Mini Apps jest wyłączone dla Twojego konta.', 'Submitting Mini Apps is switched off for your account.'))); return; }
      if (!state.submissions_open) intro.appendChild(el('div', 'notice', tr('Przyjmowanie nowych zgłoszeń jest chwilowo wstrzymane. Opublikowane aplikacje działają normalnie.', 'New submissions are paused for a while. Published applications work as usual.')));
      renderProfile();
      if (!state.profile) return;
      renderApps();
      renderSubs();
      // ZIP handed over by the test page: open the submission form with it (new application or new version of my own)
      if (o.file && !fileUsed && state.submissions_open && !subs.some(function (x) { return x.status === 'pending'; })) {
        fileUsed = true;
        (async function () {
          var id = null;
          try { var z = await JSZip.loadAsync(o.file), names = Object.keys(z.files), mf = z.file('manifest.json') || (names.filter(function (n) { return /^[^/]+\/manifest\.json$/.test(n); }).length === 1 ? z.file(names.filter(function (n) { return /^[^/]+\/manifest\.json$/.test(n); })[0]) : null);
                id = mf ? JSON.parse(await mf.async('string')).id : null; } catch (e) { }
          submitForm('release', state.apps.find(function (a) { return a.app === id; }) || null, o.file);
        })();
      }
    }

    // ---- publisher profile (mandatory before the first submission)
    function renderProfile(edit) {
      var c = el('div', 'card'), p = state.profile; root.appendChild(c);
      c.appendChild(el('h2', '', tr('Profil wydawcy', 'Publisher profile')));
      if (p && !edit) {
        c.appendChild(el('div', '', p.name + (p.name_pending ? ' ' + tr('(nazwa czeka na zatwierdzenie – na kafelkach widać: ', '(name waiting for approval – tiles show: ') + (p.approved_name || '–') + ')' : '')));
        c.appendChild(el('div', 'small', tr('Kontakt: ', 'Contact: ') + p.contact + (p.website ? ' · ' + p.website : '')));
        if (p.description) c.appendChild(el('div', 'small', p.description));
        c.appendChild(btn(tr('Zmień profil', 'Edit profile'), 'ghost sm', function () { c.remove(); renderProfileForm(); }));
        c.lastChild.style.marginTop = '10px';
        return;
      }
      c.remove(); renderProfileForm();
    }
    function renderProfileForm() {
      var c = el('div', 'card'), p = state.profile || {};
      root.insertBefore(c, root.children[1] || null);   // right after the intro card
      c.appendChild(el('h2', '', tr('Profil wydawcy', 'Publisher profile')));
      if (!state.profile) c.appendChild(el('div', 'notice', tr('Aby publikować Mini Apps, uzupełnij profil wydawcy. Nazwa wydawcy będzie widoczna na kafelku i folderze aplikacji (zatwierdza ją administrator razem z pierwszą aplikacją).',
        'To publish Mini Apps, fill in the publisher profile. The publisher name is shown on the tile and the application folder (the administrator approves it with the first application).')));
      var name = field(c, tr('Nazwa wydawcy (2–60 znaków) *', 'Publisher name (2–60 characters) *'), inp(60)); name.value = p.name || '';
      var contact = field(c, tr('Kontakt dla użytkowników: e-mail albo telefon *', 'Contact for users: e-mail or phone *'), inp(120)); contact.value = p.contact || '';
      var www = field(c, tr('Strona www (opcjonalnie)', 'Website (optional)'), inp(200, 'https://')); www.value = p.website || '';
      var desc = field(c, tr('Opis (opcjonalnie, do 500 znaków)', 'Description (optional, up to 500 characters)'), area(500)); desc.value = p.description || '';
      if (state.profile) c.appendChild(el('div', 'small', tr('Zmiana nazwy wymaga zatwierdzenia administratora (razem z najbliższym zgłoszeniem) – do tego czasu kafelki pokazują nazwę zatwierdzoną.',
        'A name change needs the administrator\'s approval (with your next submission) – until then tiles show the approved name.')));
      var m = el('div', 'msg'), row = el('div', 'row');
      var save = btn(tr('Zapisz profil', 'Save profile'), '', async function () {
        save.disabled = true;
        var r = await sb.rpc('publisher_profile_save', { p: { name: name.value, contact: contact.value, website: www.value, description: desc.value } });
        save.disabled = false;
        if (r.error) { msg(m, errMsg(r.error), 'err'); return; }
        load();
      });
      function upd() { save.disabled = name.value.trim().length < 2 || contact.value.trim().length < 5; }
      name.oninput = contact.oninput = upd; upd();
      row.appendChild(save); if (state.profile) row.appendChild(btn(tr('Anuluj', 'Cancel'), 'ghost', render));
      c.appendChild(row); c.appendChild(m);
    }

    // ---- my applications
    function renderApps() {
      var c = el('div', 'card'); root.appendChild(c);
      var head = el('div', 'row'); head.style.justifyContent = 'space-between';
      head.appendChild(el('h2', '', tr('Moje aplikacje', 'My applications'))); head.lastChild.style.margin = '0';
      var pending = subs.some(function (s) { return s.status === 'pending'; }), blocked = pending || !state.submissions_open;
      var nb = btn(tr('Wyślij nową aplikację', 'Send a new application'), 'sm', function () { submitForm('release', null); });
      nb.disabled = blocked; head.appendChild(nb); c.appendChild(head);
      if (pending) c.appendChild(el('div', 'small', tr('Masz zgłoszenie czekające na decyzję – kolejne wyślesz po decyzji albo po wycofaniu tamtego.', 'You have a submission waiting for a decision – send the next one after the decision or after withdrawing it.')));
      if (!state.apps.length) { c.appendChild(el('div', 'small', tr('Nie masz jeszcze opublikowanych aplikacji.', 'You have no published applications yet.'))); return; }
      state.apps.forEach(function (a) {
        var r = el('div', 'row'); r.style.cssText = 'justify-content:space-between;border-top:1px solid var(--line);padding:8px 0';
        r.appendChild(el('div', '', tr(a.title_pl, a.title_en || a.title_pl) + ' (' + a.app + ') · v' + (a.version || '–')));
        var bx = el('div', 'row');
        var o1 = btn(tr('Otwórz', 'Open'), 'ghost sm', function () { location.href = 'run.html#app=' + a.app; });
        var o2 = btn(tr('Nowa wersja', 'New version'), 'sm', function () { submitForm('release', a); }); o2.disabled = blocked;
        var o3 = btn(tr('Zmień opis kafelka', 'Change the tile'), 'ghost sm', function () { submitForm('tile', a); }); o3.disabled = blocked;
        var o4 = btn(tr('Usuń', 'Delete'), 'ghost sm', function () { deleteApp(sb, dl, a.app, tr, load); });
        bx.appendChild(o1); bx.appendChild(o2); bx.appendChild(o3); bx.appendChild(o4); r.appendChild(bx); c.appendChild(r);
      });
    }

    // ---- submissions
    var ST = { pending: ['czeka na decyzję', 'waiting for a decision'], approved: ['zatwierdzone', 'approved'], rejected: ['odrzucone', 'rejected'],
               withdrawn: ['wycofane', 'withdrawn'], failed: ['nieudane wysłanie', 'upload failed'] };
    function renderSubs() {
      var c = el('div', 'card'); root.appendChild(c);
      c.appendChild(el('h2', '', tr('Moje zgłoszenia', 'My submissions')));
      if (!subs.length) { c.appendChild(el('div', 'small', tr('Brak zgłoszeń.', 'No submissions.'))); return; }
      subs.forEach(function (s) {
        var r = el('div'); r.style.cssText = 'border-top:1px solid var(--line);padding:8px 0';
        var st = ST[s.status] || [s.status, s.status];
        r.appendChild(el('div', '', s.app + ' ' + (s.kind === 'tile' ? tr('(zmiana kafelka)', '(tile change)') : s.version) + ' – ' + tr(st[0], st[1])));
        r.appendChild(el('div', 'small', fmtDate(s.created_at) + (s.request_public ? ' · ' + tr('prośba o kafelek publiczny', 'public tile requested') : '')));
        if (s.review_comment) { var rc = el('div', 'notice', tr('Uwagi administratora: ', 'Administrator\'s remarks: ') + s.review_comment); r.appendChild(rc); }
        var bx = el('div', 'row'); bx.style.marginTop = '6px';
        if (s.kind === 'release' && s.status !== 'approved') bx.appendChild(btn(tr('Podgląd', 'Preview'), 'ghost sm', function () { window.open('run.html#preview=' + s.id, '_blank', 'noopener'); }));
        if (s.status === 'pending') bx.appendChild(btn(tr('Wycofaj', 'Withdraw'), 'ghost sm', async function () {
          if (!confirm(tr('Wycofać zgłoszenie? Administrator go nie rozpatrzy.', 'Withdraw the submission? The administrator will not review it.'))) return;
          var x = await sb.rpc('miniapp_submission_withdraw', { p_id: s.id }); if (x.error) alert(errMsg(x.error)); load();
        }));
        if (bx.children.length) r.appendChild(bx);
        c.appendChild(r);
      });
    }

    // ---- form: new application / new version (ZIP) or tile change
    function submitForm(kind, app, preset) {
      root.innerHTML = '';
      var c = el('div', 'card'); root.appendChild(c);
      c.appendChild(el('h2', '', kind === 'tile' ? tr('Zmiana kafelka: ', 'Tile change: ') + app.app : app ? tr('Nowa wersja: ', 'New version: ') + app.app : tr('Nowa aplikacja', 'New application')));
      var data = { zip: null, manifest: null, icon: null };
      var zipInfo = el('div', 'small');
      if (kind === 'release') {
        c.appendChild(el('div', 'small', tr('Paczka ZIP (max 5 MB): manifest.json i index.html w głównym folderze, SDK z https://apps.ecu-perfect.pl/sdk/v1/ecup.js. Aplikacja to jedna strona – nie może przechodzić pod inne adresy. ',
          'ZIP package (max 5 MB): manifest.json and index.html in the main folder, SDK from https://apps.ecu-perfect.pl/sdk/v1/ecup.js. The application is one page – it must not go to other addresses. ') +
          (app ? tr('Podnieś "version" w manifest.json (teraz: ', 'Raise "version" in manifest.json (now: ') + (app.version || '–') + ').' : '')));
        var zf = el('input'); zf.type = 'file'; zf.accept = '.zip,application/zip';
        field(c, tr('Paczka ZIP *', 'ZIP package *'), zf); c.appendChild(zipInfo);
        zf.onchange = function () { handleZip(zf.files[0]); };
        if (preset) setTimeout(function () { handleZip(preset); }, 0);
        var handleZip = async function (f) {
          data.zip = null; data.manifest = null; zipInfo.className = 'small'; zipInfo.textContent = '';
          if (!f) return upd();
          if (f.size > MAX_ZIP) { zipInfo.className = 'msg err'; zipInfo.textContent = tr('Paczka ma ', 'The package has ') + (f.size / 1048576).toFixed(1) + ' MB, limit 5 MB.'; return upd(); }
          try {
            if (!window.JSZip) throw new Error(tr('brak biblioteki ZIP – odśwież stronę', 'ZIP library missing – reload the page'));
            var z = await JSZip.loadAsync(f), mf = z.file('manifest.json');
            if (!mf) { var cand = Object.keys(z.files).filter(function (n) { return /^[^/]+\/manifest\.json$/.test(n); }); mf = cand.length === 1 ? z.file(cand[0]) : null; }
            if (!mf) throw new Error(tr('brak manifest.json w głównym folderze paczki', 'no manifest.json in the main folder of the package'));
            var m = JSON.parse(await mf.async('string'));
            if (app && m.id !== app.app) throw new Error(tr('id w manifest.json to "', 'id in manifest.json is "') + m.id + tr('", a ta aplikacja to "', '", this application is "') + app.app + '"');
            data.zip = f; data.manifest = m;
            zipInfo.textContent = (f === preset ? tr('Plik: ', 'File: ') + f.name + ' · ' : '') + 'id: ' + m.id + ' · version: ' + m.version + ' · ' + tr('uprawnienia: ', 'permissions: ') + ((m.permissions || []).join(', ') || tr('brak', 'none')) +
              (m.vehicle && m.vehicle.fields ? ' · ' + tr('pola pojazdu: ', 'vehicle fields: ') + m.vehicle.fields.join(', ') : '');
          } catch (e) { zipInfo.className = 'msg err'; zipInfo.textContent = tr('Błąd paczki: ', 'Package error: ') + (e.message || e); }
          upd();
        };
      }
      var needTitle = kind === 'release' && !app;
      c.appendChild(el('div', 'small', kind === 'tile' || app ? tr('Wypełnij tylko pola, które chcesz zmienić.', 'Fill in only the fields you want to change.') : tr('Opis kafelka w Panelu (PL i EN):', 'Tile description in the Panel (PL and EN):')));
      var t = {};
      [['title_pl', tr('Tytuł PL', 'Title PL') + (needTitle ? ' *' : ''), 60], ['title_en', tr('Tytuł EN', 'Title EN') + (needTitle ? ' *' : ''), 60],
       ['sub_pl', tr('Podtytuł PL', 'Subtitle PL'), 80], ['sub_en', tr('Podtytuł EN', 'Subtitle EN'), 80],
       ['desc_pl', tr('Opis PL (do 300 znaków)', 'Description PL (up to 300 characters)'), 300], ['desc_en', tr('Opis EN (do 300 znaków)', 'Description EN (up to 300 characters)'), 300]].forEach(function (x) {
        t[x[0]] = field(c, x[1], x[2] > 100 ? area(x[2]) : inp(x[2]));
        t[x[0]].oninput = function () { preview(); upd(); };
      });
      var icf = el('input'); icf.type = 'file'; icf.accept = 'image/png,image/jpeg';
      field(c, tr('Obrazek kafelka (PNG/JPG, przycięty do kwadratu, max 300 KB)', 'Tile image (PNG/JPG, cropped to a square, max 300 KB)'), icf);
      var icInfo = el('div', 'small'); c.appendChild(icInfo);
      icf.onchange = async function () {
        data.icon = null; icInfo.className = 'small'; icInfo.textContent = '';
        var f = icf.files[0]; if (!f) { preview(); return upd(); }
        try {
          var b = await squarePng(f);
          if (b.size > MAX_ICON) throw new Error(tr('obrazek po przycięciu ma ', 'after cropping the image has ') + Math.round(b.size / 1024) + ' KB, limit 300 KB');
          data.icon = b;
        } catch (e) { icInfo.className = 'msg err'; icInfo.textContent = tr('Błąd obrazka: ', 'Image error: ') + (e.message || e); }
        preview(); upd();
      };
      c.appendChild(el('label', '', tr('Podgląd kafelka', 'Tile preview')));
      var pv = el('div', 'tiles'); c.appendChild(pv);
      var iconUrl = null;
      function preview() {
        pv.innerHTML = '';
        var tile = el('div', 'tile'), head = el('div'); head.style.cssText = 'display:flex;gap:10px;align-items:center';
        if (iconUrl) URL.revokeObjectURL(iconUrl); iconUrl = data.icon ? URL.createObjectURL(data.icon) : null;
        if (iconUrl) { var im = el('img'); im.src = iconUrl; im.alt = ''; im.style.cssText = 'width:40px;height:40px;border-radius:8px;object-fit:cover'; head.appendChild(im); }
        var ttl = tr(t.title_pl.value, t.title_en.value || t.title_pl.value) || (app ? tr(app.title_pl, app.title_en || app.title_pl) : tr('Tytuł', 'Title'));
        head.appendChild(el('h3', '', ttl)); tile.appendChild(head);
        var sub = tr(t.sub_pl.value, t.sub_en.value || t.sub_pl.value); if (sub) { var sd = el('div', 'small', sub); sd.style.margin = '-4px 0 8px'; tile.appendChild(sd); }
        tile.appendChild(el('p', '', tr(t.desc_pl.value, t.desc_en.value || t.desc_pl.value)));
        tile.appendChild(el('div', 'small', tr('Aplikacja społeczności · wydawca: ', 'Community application · publisher: ') + (state.profile.approved_name || state.profile.name)));
        var ob = btn(tr('Otwórz', 'Open'), '', null); ob.disabled = true; tile.appendChild(ob);
        pv.appendChild(tile);
      }
      var notes = field(c, tr('Opis zmian dla administratora (opcjonalnie)', 'Notes for the administrator (optional)'), area(2000));
      var pubRow = el('label', 'chk'), pub = el('input'); pub.type = 'checkbox';
      pubRow.appendChild(pub); pubRow.appendChild(el('span', '', tr('Proszę o kafelek publiczny (aplikacja dostępna także bez logowania, na stronie głównej) – decyduje administrator.', 'I ask for a public tile (the application also available without login, on the home page) – the administrator decides.')));
      if (kind === 'release') c.appendChild(pubRow);
      var m = el('div', 'msg'), row = el('div', 'row');
      var send = btn(tr('Wyślij do zatwierdzenia', 'Send for approval'), '', doSend);
      row.appendChild(send); row.appendChild(btn(tr('Anuluj', 'Cancel'), 'ghost', load));
      c.appendChild(row); c.appendChild(m);
      function tileVals() { var o = {}; Object.keys(t).forEach(function (k) { if (t[k].value.trim()) o[k] = t[k].value.trim(); }); return o; }
      function upd() {
        var tv = tileVals();
        send.disabled = kind === 'release' ? (!data.zip || (needTitle && (!tv.title_pl || !tv.title_en))) : (!Object.keys(tv).length && !data.icon);
      }
      async function doSend() {
        send.disabled = true; msg(m, tr('Wysyłanie…', 'Sending…'));
        try {
          var body = { kind: kind, app: app ? app.app : null, tile: tileVals(), notes: notes.value, request_public: kind === 'release' && pub.checked };
          if (data.zip) body.zip_b64 = await fileB64(data.zip);
          if (data.icon) body.icon_b64 = await fileB64(data.icon);
          var tok = await token(); if (!tok) throw new Error(tr('zaloguj się ponownie', 'log in again'));
          var res = await fetch(dl + '/api/v1/miniapp/submit', { method: 'POST', headers: { 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json', 'X-Client': 'panel' }, body: JSON.stringify(body) });
          var j = await res.json().catch(function () { return {}; });
          if (!res.ok || !j.ok) {
            var txt = j.errors ? j.errors.join('\n') : (j.messages && j.messages[0] && j.messages[0].pl) || ('HTTP ' + res.status);
            msg(m, tr('Nie wysłano: ', 'Not sent: ') + txt, 'err'); m.style.whiteSpace = 'pre-line'; send.disabled = false; return;
          }
          var w = j.data.warnings || [];
          alert(tr('Wysłano do zatwierdzenia. Administrator dostał zgłoszenie; decyzję zobaczysz w „Moje zgłoszenia” i w Panelu → Zgłoszenia.', 'Sent for approval. The administrator got a ticket; you will see the decision in "My submissions" and in Panel → Tickets.') +
                (w.length ? '\n\n' + tr('Uwagi automatycznej kontroli:\n', 'Automatic check remarks:\n') + w.join('\n') : ''));
          load();
        } catch (e) { msg(m, tr('Brak połączenia z serwerem: ', 'No connection to the server: ') + (e.message || e), 'err'); send.disabled = false; }
      }
      preview(); upd();
    }
    load();
    return { refresh: load };
  }

  // delete a Mini App for good (publisher or administrator): the database removes the app and every user's data in it,
  // the downloads service removes its files; nothing can be restored – the app comes back only as a new submission
  async function deleteApp(sb, dl, app, tr, done) {
    var i = await sb.rpc('miniapp_delete_info', { p_app: app });
    if (i.error) { alert(errMsg(i.error)); return; }
    var d = i.data, name = tr(d.title_pl, d.title_en || d.title_pl) || app;
    if (!confirm(tr('Usunąć aplikację „' + name + '” (' + app + ')?\n\nZnikną: kafelek, wszystkie wersje i dane zapisane przez użytkowników (' + d.users + ' użytkowników, ' + d.documents + ' dokumentów).\nTego nie da się cofnąć. Id „' + app + '” będzie wolne dla każdego.',
                    'Delete the application "' + name + '" (' + app + ')?\n\nGone: the tile, all versions and data saved by users (' + d.users + ' users, ' + d.documents + ' documents).\nThis cannot be undone. The id "' + app + '" becomes free for anyone.'))) return;
    var s = (await sb.auth.getSession()).data.session; if (!s) { alert(tr('Zaloguj się ponownie.', 'Log in again.')); return; }
    try {
      var res = await fetch((dl || 'https://downloads.ecu-perfect.pl').replace(/\/$/, '') + '/api/v1/miniapp/delete', { method: 'POST', headers: { 'Authorization': 'Bearer ' + s.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ app: app }) });
      var j = await res.json().catch(function () { return {}; });
      if (!res.ok || !j.ok) alert((j.messages && j.messages[0] && j.messages[0].pl) || ('HTTP ' + res.status));
      else alert(tr('Usunięto aplikację ' + app + ' (dokumentów: ' + j.data.documents + ').', 'Deleted the application ' + app + ' (documents: ' + j.data.documents + ').'));
    } catch (e) { alert(tr('Brak połączenia z serwerem: ', 'No connection to the server: ') + (e.message || e)); }
    if (done) done();
  }

  function mountData(o) {
    var sb = o.sb, root = o.el;
    function tr(pl, en) { return (o.lang ? o.lang() : 'pl') === 'en' ? en : pl; }
    async function load() {
      root.innerHTML = '';
      var c = el('div', 'card'); root.appendChild(c);
      c.appendChild(el('h2', '', tr('Moje dane aplikacji', 'My application data')));
      c.appendChild(el('div', 'small', tr('Wyniki zapisane w Mini Apps. Możesz je pobrać (JSON) albo usunąć – także gdy aplikacja jest wyłączona. Usunięcie cofa też zgodę i dostęp do pojazdów.',
        'Results saved in Mini Apps. You can download (JSON) or delete them – also when the application is switched off. Deleting also withdraws consent and vehicle access.')));
      var r = await sb.rpc('miniapp_my_data');
      if (r.error) { c.appendChild(el('div', 'msg err', errMsg(r.error))); return; }
      if (!r.data.length) { c.appendChild(el('div', 'small', tr('Brak danych.', 'No data.'))); return; }
      r.data.forEach(function (a) {
        var row = el('div', 'row'); row.style.cssText = 'justify-content:space-between;border-top:1px solid var(--line);padding:8px 0';
        row.appendChild(el('div', '', tr(a.title_pl, a.title_en || a.title_pl) + ' – ' + tr('dokumentów: ', 'documents: ') + a.documents + (a.consent ? '' : ' · ' + tr('bez zgody', 'no consent')) + (a.active ? '' : ' · ' + tr('aplikacja wyłączona', 'application switched off'))));
        var bx = el('div', 'row');
        var ex = btn(tr('Pobierz JSON', 'Download JSON'), 'ghost sm', async function () {
          var x = await sb.rpc('miniapp_my_export', { p_app: a.app }); if (x.error) { alert(errMsg(x.error)); return; }
          var blob = new Blob([JSON.stringify(x.data, null, 2)], { type: 'application/json' }), u = URL.createObjectURL(blob), link = el('a');
          link.href = u; link.download = a.app + '-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(link); link.click(); link.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000);
        });
        ex.disabled = !a.documents;
        var del = btn(tr('Usuń dane', 'Delete data'), 'ghost sm', async function () {
          if (!confirm(tr('Usunąć wszystkie Twoje dokumenty aplikacji „', 'Delete all your documents of the application "') + tr(a.title_pl, a.title_en || a.title_pl) + tr('” (' + a.documents + ') i cofnąć zgodę? Tego nie da się cofnąć.', '" (' + a.documents + ') and withdraw consent? This cannot be undone.'))) return;
          var x = await sb.rpc('miniapp_my_delete', { p_app: a.app }); if (x.error) alert(errMsg(x.error)); load();
        });
        bx.appendChild(ex); bx.appendChild(del); row.appendChild(bx); c.appendChild(row);
      });
    }
    load();
    return { refresh: load };
  }

  window.ECUP_MINI = { mountCreator: mountCreator, mountData: mountData, deleteApp: deleteApp };
})();
