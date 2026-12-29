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
  var INSTR_URL = 'https://apps.ecu-perfect.pl/sdk/v1/MINIAPP_INSTRUKCJA_v1.txt', TEST_URL = 'https://ecu-perfect.pl/miniapp-test.html';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn) { var b = el('button', cls || '', text); b.type = 'button'; b.onclick = fn; return b; }
  function field(box, label, input) { var l = el('label', '', label); box.appendChild(l); box.appendChild(input); return input; }
  function inp(max, ph) { var i = el('input'); i.type = 'text'; i.maxLength = max; if (ph) i.placeholder = ph; i.style.cssText = 'width:100%;padding:9px 11px;border-radius:8px;border:1px solid var(--line);background:#0f0f16;color:var(--txt);font:inherit'; return i; }
  function area(max) { var t = el('textarea'); t.maxLength = max; t.rows = 3; t.style.cssText = 'width:100%;padding:9px 11px;border-radius:8px;border:1px solid var(--line);background:#0f0f16;color:var(--txt);font:inherit'; return t; }
  function fmtDate(x) { try { return new Date(x).toLocaleString(); } catch (e) { return ''; } }
  // server errors: "CODE: text" -> text; a raw check-constraint error (should not happen any more) -> a readable sentence
  var CHECKS = { publisher_profiles_website_check: ['Strona www musi zaczynać się od https:// (np. https://mojastrona.pl), bez spacji.', 'The website must start with https:// (e.g. https://mysite.com), no spaces.'],
                 publisher_profiles_contact_check: ['Kontakt: e-mail albo telefon, 5–120 znaków.', 'Contact: e-mail or phone, 5–120 characters.'],
                 publisher_profiles_name_check: ['Nazwa wydawcy: 2–60 znaków.', 'Publisher name: 2–60 characters.'],
                 publisher_profiles_description_check: ['Opis: najwyżej 500 znaków.', 'Description: up to 500 characters.'] };
  function errMsg(e) {
    var m = String((e && e.message) || e || ''), i = m.indexOf(':');
    var c = /violates check constraint "([a-z0-9_]+)"/.exec(m);
    if (c) { var en = false; try { en = (localStorage.getItem('ecup_lang') || document.documentElement.lang) === 'en'; } catch (x) { }
             return CHECKS[c[1]] ? CHECKS[c[1]][en ? 1 : 0] : (en ? 'Invalid field value (' + c[1] + ').' : 'Niepoprawna wartość pola (' + c[1] + ').'); }
    return /^[A-Z_]{3,40}:/.test(m) ? m.slice(i + 1).trim() : m;
  }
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
    // test page (ZIP handed over): bring the next step into view and mark it for a moment
    function focusOn(e) {
      if (!o.file || !e) return;
      setTimeout(function () {
        e.scrollIntoView({ behavior: 'smooth', block: 'start' });
        e.style.outline = '2px solid #ff4b57'; e.style.outlineOffset = '4px';
        setTimeout(function () { e.style.outline = ''; }, 2500);
      }, 50);
    }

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
      if (!o.file) {   // in the panel: short how-to, instruction link, test page and help (on the test page the ZIP is already chosen)
        var ol = el('ol', 'small'); ol.style.cssText = 'margin:10px 0 0 18px;padding:0';
        [tr('Najprościej: „Zrób własną aplikację/grę” – opisz ją na naszej stronie (limit wywołań na dobę). Albo opisz ją swojemu AI (ChatGPT, Claude, Gemini…) z instrukcją z linku niżej – gotowy prompt jest w „Pomoc”.', 'Easiest: "Make your own app/game" – describe it on our page (a daily limit of runs). Or describe it to your own AI (ChatGPT, Claude, Gemini…) with the instruction from the link below – a ready prompt is in "Help".'),
         tr('AI odda plik ZIP (albo dwa pliki – spakuj je do ZIP).', 'The AI gives you a ZIP file (or two files – zip them).'),
         tr('Przetestuj ZIP: „Testuj ZIP przed wysłaniem”.', 'Test the ZIP: "Test a ZIP before sending".'),
         tr('Wyślij do publikacji – administrator sprawdzi i zatwierdzi.', 'Send it for publication – the administrator checks and approves it.')].forEach(function (x) { ol.appendChild(el('li', '', x)); });
        intro.appendChild(ol);
        var il = el('div', 'small'); il.style.marginTop = '8px'; il.appendChild(document.createTextNode(tr('Instrukcja dla AI: ', 'Instruction for the AI: ')));
        var ia = el('a', '', INSTR_URL); ia.href = INSTR_URL; ia.target = '_blank'; ia.rel = 'noopener'; il.appendChild(ia); intro.appendChild(il);
        var brow = el('div', 'row'); brow.style.marginTop = '10px';
        brow.appendChild(btn(tr('Zrób własną aplikację/grę', 'Make your own app/game'), 'sm', function () { location.href = 'miniapp-test.html#ai'; }));
        brow.appendChild(btn(tr('Testuj ZIP przed wysłaniem', 'Test a ZIP before sending'), 'ghost sm', function () { location.href = 'miniapp-test.html'; }));
        brow.appendChild(btn(tr('Pomoc', 'Help'), 'ghost sm', function () { showHelp({ lang: o.lang }); }));
        intro.appendChild(brow);
      }
      root.appendChild(intro);
      if (!state.submit_allowed) { intro.appendChild(el('div', 'notice', tr('Wysyłanie Mini Apps jest wyłączone dla Twojego konta.', 'Submitting Mini Apps is switched off for your account.'))); focusOn(intro); return; }
      if (!state.submissions_open) { intro.appendChild(el('div', 'notice', tr('Przyjmowanie nowych zgłoszeń jest chwilowo wstrzymane. Opublikowane aplikacje działają normalnie.', 'New submissions are paused for a while. Published applications work as usual.'))); focusOn(intro); }
      var pend = subs.filter(function (x) { return x.status === 'pending'; })[0];
      if (o.file && pend && state.submissions_open) {   // only one pending submission per person: say so and offer to replace it
        var pc = el('div', 'card'); root.insertBefore(pc, intro);
        pc.appendChild(el('h2', '', tr('Masz już wniosek oczekujący', 'You already have a pending submission')));
        pc.appendChild(el('div', '', pend.app + ' ' + (pend.kind === 'tile' ? tr('(zmiana kafelka)', '(tile change)') : pend.version) + ' · ' + tr('wysłany ', 'sent ') + fmtDate(pend.created_at)));
        pc.appendChild(el('div', 'small', tr('Można mieć tylko jeden wniosek naraz. Poczekaj na decyzję administratora albo wycofaj tamten wniosek i wyślij ten.', 'Only one submission at a time is possible. Wait for the administrator\'s decision or withdraw that one and send this.')));
        var pr = el('div', 'row'); pr.style.marginTop = '10px'; pc.appendChild(pr);
        pr.appendChild(btn(tr('Wycofaj tamten i wyślij ten', 'Withdraw that one and send this'), 'sm', async function () {
          var x = await sb.rpc('miniapp_submission_withdraw', { p_id: pend.id }); if (x.error) { alert(errMsg(x.error)); return; } load();
        }));
        focusOn(pc);
      }
      var pcard = renderProfile();
      if (!state.profile) {
        if (o.file) { pcard.insertBefore(el('div', 'notice', tr('Najpierw uzupełnij profil wydawcy (raz). Po zapisaniu formularz wysyłki otworzy się sam.', 'First fill in the publisher profile (once). After saving, the sending form opens by itself.')), pcard.children[1] || null); focusOn(pcard); }
        return;
      }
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
        if (p.change_pending) c.appendChild(el('div', 'notice', tr('Zmiana nazwy/opisu czeka na zatwierdzenie administratora – do tego czasu folder i aplikacje pokazują zatwierdzoną nazwę „', 'The name/description change is waiting for the administrator\'s approval – until then the folder and applications show the approved name "') + (p.approved_name || '–') + tr('”.', '".')));
        c.appendChild(el('div', 'small', tr('Kontakt: ', 'Contact: ') + p.contact + (p.website ? ' · ' + p.website : '')));
        if (p.description) c.appendChild(el('div', 'small', p.description));
        c.appendChild(btn(tr('Zmień profil', 'Edit profile'), 'ghost sm', function () { c.remove(); renderProfileForm(); }));
        c.lastChild.style.marginTop = '10px';
        return c;
      }
      c.remove(); return renderProfileForm();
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
      if (state.profile) c.appendChild(el('div', 'small', p.org_id ? tr('Nazwa i opis są widoczne publicznie – ich zmianę zatwierdza administrator (do tego czasu widać zatwierdzone). Kontakt i www zapisują się od razu.',
        'The name and description are public – the administrator approves a change (until then the approved ones are shown). Contact and website are saved at once.')
        : tr('Nazwę zatwierdza administrator razem z pierwszą aplikacją.', 'The administrator approves the name with your first application.')));
      var m = el('div', 'msg'), row = el('div', 'row');
      var save = btn(tr('Zapisz profil', 'Save profile'), '', async function () {
        var w = www.value.trim();   // website check before sending (the server checks the same)
        if (w && !/^https?:\/\//i.test(w) && /^[^ \/]+@[^ \/]+\.[^ \/]+$/.test(w)) { msg(m, tr('Strona www: to wygląda na adres e-mail – wpisz go w polu Kontakt, a stronę www zostaw pustą.', 'Website: this looks like an e-mail address – put it in the Contact field and leave the website empty.'), 'err'); return; }
        if (w && /\s/.test(w)) { msg(m, tr('Strona www nie może zawierać spacji (np. https://mojastrona.pl).', 'The website must not contain spaces (e.g. https://mysite.com).'), 'err'); return; }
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
      return c;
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
        var nm = el('div', '', tr(a.title_pl, a.title_en || a.title_pl) + ' (' + a.app + ') · v' + (a.version || '–') + ' · Android ' + (a.launcher === false ? '–' : '✓'));
        // "Available in the Android Launcher": takes effect at once, no approval (publisher's decision, Przemek 2026-12-29)
        var lw = el('label', 'small'); lw.style.cssText = 'display:flex;align-items:center;gap:6px;margin-top:4px';
        var lc = document.createElement('input'); lc.type = 'checkbox'; lc.checked = a.launcher !== false; lw.appendChild(lc);
        lw.appendChild(document.createTextNode(tr('Dostępna w Android Launcher', 'Available in the Android Launcher')));
        var lm = el('div', 'small', a.vehicle_live ? tr('Ta aplikacja czyta dane auta na żywo – na telefonie połączy się z autem tylko w Launcherze.', 'This app reads live car data – on a phone it connects to the car only in the Launcher.') : '');
        lc.onchange = async function () {
          lc.disabled = true; var on = lc.checked, x = await sb.rpc('miniapp_launcher_set', { p_app: a.app, p_on: on }); lc.disabled = false;
          if (x.error) { lc.checked = !on; lm.textContent = tr('Nie zapisano: ', 'Not saved: ') + x.error.message; return; }
          a.launcher = on; nm.textContent = nm.textContent.replace(/Android [✓–]$/, 'Android ' + (on ? '✓' : '–'));
          lm.textContent = on ? tr('Kafelek będzie widoczny w Launcherze.', 'The tile will be shown in the Launcher.') : tr('Kafelek ukryty w Launcherze (w portalu bez zmian).', 'The tile is hidden in the Launcher (no change in the portal).');
        };
        var lb = el('div', ''); lb.appendChild(nm); lb.appendChild(lw); lb.appendChild(lm); r.appendChild(lb);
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
      if (preset) { c.appendChild(el('div', 'small', tr('Sprawdź opis kafelka (wypełniony z aplikacji) i kliknij „Wyślij do zatwierdzenia” na dole.', 'Check the tile description (filled in from the app) and click "Send for approval" at the bottom.'))); focusOn(c); }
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
            // a new application: the tile texts start from the manifest (name / description), the creator may change them
            if (!app) {
              var nm = m.name || {}, ds = m.description || {}, pre = { title_pl: nm.pl, title_en: nm.en, desc_pl: ds.pl, desc_en: ds.en };
              Object.keys(pre).forEach(function (k) { if (typeof pre[k] === 'string' && t[k] && !t[k].value) t[k].value = pre[k].slice(0, k.indexOf('title') === 0 ? 60 : 300); });
              preview();
            }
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
    if (!confirm(tr('Usunąć aplikację „' + name + '” (' + app + ')?\n\nZnikną: kafelek, wszystkie wersje i dane zapisane przez użytkowników (' + d.users + ' użytkowników, ' + d.documents + ' dokumentów, ' + (d.runs || 0) + ' przebiegów).\nTego nie da się cofnąć. Id „' + app + '” będzie wolne dla każdego.',
                    'Delete the application "' + name + '" (' + app + ')?\n\nGone: the tile, all versions and data saved by users (' + d.users + ' users, ' + d.documents + ' documents, ' + (d.runs || 0) + ' runs).\nThis cannot be undone. The id "' + app + '" becomes free for anyone.'))) return;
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
        row.appendChild(el('div', '', tr(a.title_pl, a.title_en || a.title_pl) + ' – ' + tr('dokumentów: ', 'documents: ') + a.documents + (a.runs ? ' · ' + tr('przebiegów: ', 'runs: ') + a.runs + ' (' + a.runs_kb + ' KB)' : '') + (a.consent ? '' : ' · ' + tr('bez zgody', 'no consent')) + (a.active ? '' : ' · ' + tr('aplikacja wyłączona', 'application switched off'))));
        var bx = el('div', 'row');
        var ex = btn(tr('Pobierz JSON', 'Download JSON'), 'ghost sm', async function () {
          var x = await sb.rpc('miniapp_my_export', { p_app: a.app }); if (x.error) { alert(errMsg(x.error)); return; }
          var blob = new Blob([JSON.stringify(x.data, null, 2)], { type: 'application/json' }), u = URL.createObjectURL(blob), link = el('a');
          link.href = u; link.download = a.app + '-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(link); link.click(); link.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000);
        });
        ex.disabled = !a.documents && !a.runs;
        var del = btn(tr('Usuń dane', 'Delete data'), 'ghost sm', async function () {
          if (!confirm(tr('Usunąć wszystkie Twoje dane aplikacji „', 'Delete all your data of the application "') + tr(a.title_pl, a.title_en || a.title_pl) + tr('” (dokumentów: ' + a.documents + ', przebiegów: ' + (a.runs || 0) + ') i cofnąć zgodę? Tego nie da się cofnąć.', '" (documents: ' + a.documents + ', runs: ' + (a.runs || 0) + ') and withdraw consent? This cannot be undone.'))) return;
          var x = await sb.rpc('miniapp_my_delete', { p_app: a.app }); if (x.error) alert(errMsg(x.error)); load();
        });
        bx.appendChild(ex); bx.appendChild(del); row.appendChild(bx); c.appendChild(row);
      });
    }
    load();
    return { refresh: load };
  }

  // ---------------- help: how to make a Mini App with an AI (prompt to copy, AI without web access, ZIP, test, send) with screenshots
  var PROMPT_GAME = {
    pl: 'Cześć! Chcę zrobić prostą aplikację (Mini App) do portalu ECU-Perfect. Nie jestem programistą – prowadź mnie krok po kroku, prostym językiem.\n\n' +
      'Instrukcja, jak takie aplikacje się buduje, jest tutaj:\n' + INSTR_URL + '\nPrzeczytaj ją w całości, zanim zaczniesz. Jeśli nie możesz otworzyć tego adresu, napisz mi to od razu – wkleję treść.\n\n' +
      'MOJA APLIKACJA – gra w kółko i krzyżyk:\n- plansza 3x3, gra z komputerem (do wyboru: łatwy – losowe ruchy, trudny – nie da się wygrać) albo we dwie osoby na jednym ekranie,\n- wybór, kto zaczyna,\n- licznik wygranych / przegranych / remisów,\n' +
      '- zapis wyniku każdej skończonej partii w portalu (data, tryb, poziom, kto wygrał), a pod planszą historia ostatnich 10 partii z możliwością usunięcia wpisu,\n- teksty po polsku i angielsku, ładnie i czytelnie na telefonie i komputerze.\nNie potrzebuję dostępu do pojazdów.\n\n' +
      'JAK MI TO DAĆ (wybierz pierwszy sposób, który możesz wykonać):\nA) Jeśli masz dostęp do mojego dysku (Windows): zapisz pliki w folderze C:\\temp\\<id aplikacji>\\, spakuj go do C:\\temp\\<id aplikacji>.zip i napisz mi dokładne ścieżki. Nie zmieniaj niczego poza folderem C:\\temp.\n' +
      'B) Jeśli nie masz dostępu do dysku, ale możesz przygotować plik do pobrania: daj mi gotowy plik ZIP do pobrania (manifest.json i index.html w środku).\n' +
      'C) Jeśli nie możesz ani A, ani B: podaj pełną treść obu plików (bez skrótów) i napisz, jak je zapisać w C:\\temp\\<id aplikacji>\\ Notatnikiem (kodowanie UTF-8) i jak spakować ten folder do ZIP.\nW ZIP-ie ma być prawdziwa linia SDK z instrukcji (nie atrapa).\n\n' +
      'NA KOŃCU napisz mi krótko, co dalej: jak przetestować ZIP na stronie ' + TEST_URL + ', jak go wysłać do portalu i co zrobić, jeśli portal pokaże błąd paczki (wkleję Ci komunikat, a Ty poprawisz pliki).',
    en: 'Hi! I want to make a simple application (Mini App) for the ECU-Perfect portal. I am not a programmer – guide me step by step in plain language.\n\n' +
      'The instruction on how such applications are built is here:\n' + INSTR_URL + '\nRead all of it before you start (it is in Polish – that is fine). If you cannot open this address, tell me straight away – I will paste the content.\n\n' +
      'MY APPLICATION – a tic-tac-toe game:\n- 3x3 board, play against the computer (choose: easy – random moves, hard – unbeatable) or two players on one screen,\n- choice of who starts,\n- counter of wins / losses / draws,\n' +
      '- save the result of every finished game in the portal (date, mode, level, who won), and below the board the history of the last 10 games with the option to delete an entry,\n- texts in Polish and English, nice and readable on a phone and a computer.\nI do not need access to vehicles.\n\n' +
      'HOW TO GIVE IT TO ME (choose the first way you can do):\nA) If you have access to my disk (Windows): save the files in the folder C:\\temp\\<application id>\\, zip it to C:\\temp\\<application id>.zip and tell me the exact paths. Do not change anything outside C:\\temp.\n' +
      'B) If you have no disk access but can prepare a file to download: give me a ready ZIP file to download (manifest.json and index.html inside).\n' +
      'C) If you can do neither A nor B: give me the full content of both files (no shortcuts) and tell me how to save them in C:\\temp\\<application id>\\ with Notepad (UTF-8 encoding) and how to zip that folder.\nThe ZIP must contain the real SDK line from the instruction (not the mock).\n\n' +
      'AT THE END tell me briefly what next: how to test the ZIP on ' + TEST_URL + ', how to send it to the portal and what to do if the portal shows a package error (I will paste the message and you fix the files).'
  };
  // second example: live data from the car (section 4a of the instruction) – the same prompt with another "MY APPLICATION" part
  var APP_GAUGES = {
    pl: 'MOJA APLIKACJA – zegary z auta (dane na żywo, tylko odczyt – punkt 4a instrukcji):\n- 3 duże zegary: obroty silnika, prędkość, temperatura spalin (EGT); przycisk „Połącz” (okno wyboru auta pokazuje platforma),\n' +
      '- gdy EGT przekroczy 800 °C: cały ekran miga na czerwono (najwyżej 3 razy na sekundę) i jest napis ALARM z wartością,\n- obok EGT miejsce pomiaru w tym aucie (np. „przed turbiną”, „z modelu”),\n' +
      '- brak sygnału w aucie i utrata połączenia pokazane wyraźnie („—”, „Brak połączenia”), ekran nie gaśnie, przycisk pełnego ekranu,\n- teksty po polsku i angielsku, duże cyfry czytelne w aucie, napis „Wskazania orientacyjne”.\n\n',
    en: 'MY APPLICATION – car gauges (live data, read only – section 4a of the instruction):\n- 3 big gauges: engine speed, vehicle speed, exhaust gas temperature (EGT); a "Connect" button (the platform shows the car choice),\n' +
      '- when EGT goes above 800 °C: the whole screen flashes red (at most 3 times a second) with the word ALARM and the value,\n- next to EGT the measuring point in this car (e.g. "before turbo", "from the model"),\n' +
      '- a missing signal and a lost connection shown clearly ("—", "No connection"), the screen stays on, a full-screen button,\n- texts in Polish and English, big digits readable in the car, the line "Indicative readings".\n\n'
  };
  function swapApp(text, lg, kind) {
    if (kind !== 'gauges') return text;
    var a = text.indexOf(lg === 'en' ? 'MY APPLICATION' : 'MOJA APLIKACJA'), b = text.indexOf(lg === 'en' ? 'HOW TO GIVE IT TO ME' : 'JAK MI TO DAĆ');
    return text.slice(0, a) + APP_GAUGES[lg] + text.slice(b);
  }
  var PROMPTS = { game: PROMPT_GAME, gauges: { pl: swapApp(PROMPT_GAME.pl, 'pl', 'gauges'), en: swapApp(PROMPT_GAME.en, 'en', 'gauges') } };
  var PROMPT = PROMPT_GAME;   // the tic-tac-toe example stays the default
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (res, rej) {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? res() : rej(new Error('copy')); } catch (e) { rej(e); } ta.remove();
    });
  }
  function showHelp(opts) {
    var lg = (opts && opts.lang ? opts.lang() : 'pl') === 'en' ? 'en' : 'pl';
    function tr(pl, en) { return lg === 'en' ? en : pl; }
    PROMPT = PROMPT_GAME;
    var img = (opts && opts.imgBase) || 'img/miniapps/';
    var ov = el('div'); ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:100;display:flex;align-items:flex-start;justify-content:center;padding:20px;overflow:auto';
    var box = el('div'); box.style.cssText = 'background:#15151d;color:#f2f2f6;border:1px solid #262633;border-radius:12px;padding:22px;max-width:860px;width:100%;line-height:1.55;font-size:.95rem';
    function close() { ov.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc); ov.onclick = function (e) { if (e.target === ov) close(); };
    var head = el('div'); head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:10px';
    head.appendChild(el('h2', '', tr('Pomoc – jak zrobić Mini App z pomocą AI', 'Help – how to make a Mini App with AI'))); head.firstChild.style.margin = '0';
    var cb = btn(tr('Zamknij', 'Close'), 'ghost sm', close); head.appendChild(cb); box.appendChild(head);
    function h3(t) { var x = el('h3', '', t); x.style.cssText = 'margin:20px 0 6px;font-size:1.05rem;color:#ff4b57'; box.appendChild(x); }
    function p(t) { var x = el('p', '', t); x.style.margin = '6px 0'; box.appendChild(x); return x; }
    function shot(name, alt) { var im = el('img'); im.src = img + name + '-' + lg + '.png'; im.alt = alt; im.loading = 'lazy'; im.style.cssText = 'display:block;width:100%;border:1px solid #262633;border-radius:8px;margin:8px 0'; im.onerror = function () { im.remove(); }; box.appendChild(im); }
    var msg = el('div', 'small'); msg.style.cssText = 'min-height:1.2em;color:#5fd48a';
    var easy = p(tr('Najprościej: przycisk „Zrób własną aplikację/grę” (Panel → Moje Mini Apps albo strona testu) – opisujesz aplikację na naszej stronie, AI ją pisze, a strona od razu ją testuje. Liczba wywołań na dobę jest ograniczona. Poniżej droga z własnym AI (ChatGPT, Claude, Gemini…).',
      'Easiest: the "Make your own app/game" button (Panel → My Mini Apps or the test page) – you describe the app on our page, the AI writes it and the page tests it right away. The number of runs per day is limited. Below: the way with your own AI (ChatGPT, Claude, Gemini…).'));
    easy.style.cssText = 'margin:14px 0 0;padding:10px 12px;border-left:3px solid #ff4b57;background:#0f0f16;border-radius:8px';
    h3(tr('1. Skopiuj prompt i wklej go do czatu z AI', '1. Copy the prompt and paste it into an AI chat'));
    p(tr('Wybierz przykład i zmień tylko część „MOJA APLIKACJA” na opis swojej aplikacji. Instrukcja dla AI: ', 'Choose an example and only change the "MY APPLICATION" part to describe your application. Instruction for the AI: ')).appendChild((function () { var a = el('a', '', INSTR_URL); a.href = INSTR_URL; a.target = '_blank'; a.rel = 'noopener'; a.style.color = '#ff4b57'; return a; })());
    var kindRow = el('div'); kindRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin:6px 0';
    var kinds = [['game', tr('Gra: kółko i krzyżyk', 'Game: tic-tac-toe')], ['gauges', tr('Zegary z auta (dane na żywo)', 'Car gauges (live data)')]];
    kinds.forEach(function (k) {
      var b = btn(k[1], (k[0] === 'game' ? '' : 'ghost ') + 'sm', function () {
        PROMPT = PROMPTS[k[0]]; pre.value = PROMPT[lg];
        Array.prototype.forEach.call(kindRow.children, function (x) { x.className = (x === b ? '' : 'ghost ') + 'sm'; });
      }); kindRow.appendChild(b);
    });
    box.appendChild(kindRow);
    var pre = el('textarea'); pre.readOnly = true; pre.value = PROMPT[lg]; pre.rows = 12; pre.style.cssText = 'width:100%;box-sizing:border-box;background:#0f0f16;color:#f2f2f6;border:1px solid #262633;border-radius:8px;padding:10px;font:inherit;font-size:.85rem';
    box.appendChild(pre);
    var r1 = el('div', 'row'); r1.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:8px';
    r1.appendChild(btn(tr('Kopiuj prompt', 'Copy the prompt'), 'sm', function () { copyText(PROMPT[lg]).then(function () { msg.textContent = tr('Skopiowano. Wklej w czacie z AI (Ctrl+V).', 'Copied. Paste it into the AI chat (Ctrl+V).'); }, function () { pre.select(); msg.textContent = tr('Zaznaczyłem tekst – naciśnij Ctrl+C.', 'Text selected – press Ctrl+C.'); }); }));
    var full = btn(tr('Kopiuj prompt razem z instrukcją', 'Copy the prompt with the instruction'), 'ghost sm', async function () {
      full.disabled = true; msg.textContent = tr('Pobieranie instrukcji…', 'Fetching the instruction…');
      try {
        var res = await fetch(INSTR_URL, { cache: 'no-store' }); if (!res.ok) throw new Error('HTTP ' + res.status);
        var txt = await res.text();
        var all = PROMPT[lg].replace(INSTR_URL + '\n', INSTR_URL + tr(' (pełna treść instrukcji jest na końcu tej wiadomości – nie musisz otwierać adresu)\n', ' (the full instruction is at the end of this message – you do not need to open the address)\n')) +
          '\n\n===== ' + tr('INSTRUKCJA', 'INSTRUCTION') + ' =====\n\n' + txt;
        await copyText(all); msg.textContent = tr('Skopiowano prompt i całą instrukcję (' + Math.round(all.length / 1000) + ' tys. znaków). Wklej w czacie z AI (Ctrl+V).', 'Copied the prompt and the whole instruction (' + Math.round(all.length / 1000) + 'k characters). Paste it into the AI chat (Ctrl+V).');
      } catch (e) { msg.textContent = tr('Nie udało się pobrać instrukcji (' + e.message + '). Otwórz link instrukcji, zaznacz całość (Ctrl+A), skopiuj (Ctrl+C) i wklej do czatu pod promptem.', 'Could not fetch the instruction (' + e.message + '). Open the instruction link, select all (Ctrl+A), copy (Ctrl+C) and paste it into the chat under the prompt.'); }
      full.disabled = false;
    });
    r1.appendChild(full); box.appendChild(r1); box.appendChild(msg);
    h3(tr('2. AI nie otwiera linku?', '2. The AI does not open the link?'));
    p(tr('Część czatów nie potrafi otworzyć podanego adresu – np. darmowy Gemini na stronie gemini.google.com odpowiada, że nie może go otworzyć. Wtedy użyj przycisku „Kopiuj prompt razem z instrukcją” i wklej wszystko jednym Ctrl+V. Dobry czat sam powie, że nie widzi linku; jeśli pisze kod „na ślepo” (np. używa localStorage albo alert), to znak, że instrukcji nie przeczytał.',
      'Some chats cannot open the given address – e.g. the free Gemini at gemini.google.com answers that it cannot open it. Then use "Copy the prompt with the instruction" and paste everything with one Ctrl+V. A good chat tells you it cannot see the link; if it writes code "blindly" (e.g. uses localStorage or alert), it did not read the instruction.'));
    h3(tr('3. Zrób plik ZIP', '3. Make the ZIP file'));
    p(tr('Najlepiej, gdy AI od razu da ZIP do pobrania. Jeśli dało tylko treść plików: zapisz manifest.json i index.html w jednym folderze (np. C:\\temp\\kolko_krzyzyk\\, Notatnik → Zapisz jako → kodowanie UTF-8), kliknij folder prawym przyciskiem myszy → Wyślij do → Folder skompresowany (zip).',
      'Best if the AI gives you a ZIP to download right away. If it gave only the file contents: save manifest.json and index.html in one folder (e.g. C:\\temp\\kolko_krzyzyk\\, Notepad → Save as → UTF-8 encoding), right-click the folder → Send to → Compressed (zipped) folder.'));
    p(tr('Własne obrazki (np. tekstury, zdjęcia, ikony – pliki png/jpg) możesz dołożyć do folderu przed spakowaniem, np. img\\klocek.png. Powiedz AI, jak się nazywają – w aplikacji używa się ich ścieżką względną: img/klocek.png. Obrazki z internetu nie działają.',
      'Your own images (e.g. textures, photos, icons – png/jpg files) can go into the folder before zipping, e.g. img\\block.png. Tell the AI their names – the app uses them by a relative path: img/block.png. Images from the internet do not work.'));
    h3(tr('4. Przetestuj ZIP', '4. Test the ZIP'));
    p(tr('Otwórz stronę testu (Panel → Moje Mini Apps → „Testuj ZIP przed wysłaniem”), kliknij „Wybierz plik” i wskaż ZIP. Strona sprawdzi paczkę – błędy pokaże na czerwono (możesz je skopiować i wkleić AI do poprawki). Plik nie jest nigdzie wysyłany.',
      'Open the test page (Panel → My Mini Apps → "Test a ZIP before sending"), click "Choose file" and pick the ZIP. The page checks the package – errors are shown in red (you can copy them and paste them to the AI to fix). The file is not sent anywhere.'));
    shot('help-test-check', tr('Sprawdzona paczka na stronie testu', 'Checked package on the test page'));
    p(tr('Kliknij „Uruchom test” – aplikacja działa jak w portalu, na danych testowych (zapisy znikają po zamknięciu strony). Pod aplikacją możesz podejrzeć, co zapisała.',
      'Click "Run test" – the application works like in the portal, on test data (saves disappear when the page is closed). Below the application you can see what it saved.'));
    shot('help-test-run', tr('Aplikacja uruchomiona w teście', 'Application running in the test'));
    h3(tr('5. Wyślij do publikacji', '5. Send it for publication'));
    p(tr('Na stronie testu kliknij „Wyślij do publikacji” (albo w Panelu → Moje Mini Apps → „Wyślij nową aplikację”). Za pierwszym razem uzupełnij profil wydawcy (nazwa widoczna na kafelku, kontakt dla użytkowników). Wpisz tytuł i opis kafelka po polsku i angielsku, dodaj obrazek (zostanie przycięty do kwadratu) i sprawdź podgląd kafelka. Jeśli aplikacja ma działać także bez logowania, zaznacz prośbę o kafelek publiczny.',
      'On the test page click "Send for publication" (or Panel → My Mini Apps → "Send a new application"). The first time, fill in the publisher profile (name shown on the tile, contact for users). Enter the tile title and description in Polish and English, add an image (it is cropped to a square) and check the tile preview. If the application should also work without login, tick the request for a public tile.'));
    shot('help-submit', tr('Formularz wysyłki z podglądem kafelka', 'Submission form with the tile preview'));
    h3(tr('6. Podgląd i decyzja administratora', '6. Preview and the administrator\'s decision'));
    p(tr('W „Moje zgłoszenia” przycisk „Podgląd” uruchamia wysłaną paczkę z serwera, na danych testowych. Administrator dostaje zgłoszenie automatycznie i zatwierdza je albo odrzuca z uwagami – zobaczysz je w „Moje zgłoszenia” i w Panel → Zgłoszenia.',
      'In "My submissions" the "Preview" button runs the sent package from the server, on test data. The administrator gets the submission automatically and approves it or rejects it with remarks – you will see them in "My submissions" and in Panel → Tickets.'));
    shot('help-submissions', tr('Moje zgłoszenia z przyciskiem Podgląd', 'My submissions with the Preview button'));
    shot('help-preview', tr('Podgląd zgłoszenia', 'Submission preview'));
    h3(tr('7. Po zatwierdzeniu', '7. After approval'));
    p(tr('Aplikacja jest w Panel → Aplikacje społeczności → folder z Twoją nazwą wydawcy (kafelek publiczny także na stronie głównej). Poprawki: zmień pliki, podnieś "version" w manifest.json (np. 1.0.0 → 1.0.1) i wyślij „Nową wersję” – do zatwierdzenia działa dotychczasowa. „Usuń” usuwa aplikację na stałe, razem z danymi zapisanymi w niej przez użytkowników.',
      'The application is in Panel → Community applications → the folder with your publisher name (a public tile also on the home page). Fixes: change the files, raise "version" in manifest.json (e.g. 1.0.0 → 1.0.1) and send a "New version" – the current one works until it is approved. "Delete" removes the application for good, together with the data users saved in it.'));
    var r2 = el('div'); r2.style.marginTop = '16px'; r2.appendChild(btn(tr('Zamknij', 'Close'), 'ghost', close)); box.appendChild(r2);
    ov.appendChild(box); document.body.appendChild(ov);
  }

  window.ECUP_MINI = { mountCreator: mountCreator, mountData: mountData, deleteApp: deleteApp, showHelp: showHelp, INSTR_URL: INSTR_URL };
})();
