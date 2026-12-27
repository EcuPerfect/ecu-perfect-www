/* ECU-Perfect shared dictionaries (first type: vehicles) - widget for all applications. No supabase-js, no page CSS needed.
   Contract (SPEC_slowniki_wspolne.md):
     ECUP_DICT.mount({
       el: <container>, app: 'dyno', type: 'vehicle',
       lang: 'pl' | 'en' | function () {...},
       getToken: async function () { return '<user access token>' | null; },
       config: { url: '<supabase url>', key: '<publishable key>' },
       value: '<selected entry id>' | null,
       noneLabel: 'pieszo / brak',             // optional: text of the empty choice (default "— brak —" / "— none —")
       onSelect: function (entry) {},        // entry chosen or saved: {id, name, data, missing, updated_at, ...}
       extra: function (formBox, entry) {}    // optional: the application adds its own fields under the shared ones
     }) -> { refresh(), edit(id), create(), selected(), destroy() }
   Shared fields only; fields of the application stay in the application. Fields required by the calling application are marked
   and block saving; recommended ones are marked. Works with the user token only (browser, APK, EXE). */
(function () {
  var TX = {
    pl: { choose: 'Wybierz pojazd', none: '— brak —', add: 'Nowy pojazd', edit: 'Edytuj', save: 'Zapisz', cancel: 'Anuluj', del: 'Usuń pojazd',
          delQ: 'Usunąć pojazd „%s”? Logi, pomiary i jazdy zostają, tracą tylko wskazanie pojazdu.', arch: 'Archiwizuj', archived: 'archiwum',
          archQ: 'Przenieść „%s” do archiwum? Zniknie z listy wyboru we wszystkich aplikacjach, ale zostaje tam, gdzie jest używany. Usunąć albo przywrócić go można w panelu ECU-Perfect: zakładka Pojazdy.', name: 'Nazwa', req: 'wymagane w %s', rec: 'zalecane w %s',
          reqCore: 'wymagane', saved: 'Zapisano.', missing: 'Uzupełnij: %s', err: 'Błąd', newTitle: 'Nowy pojazd', editTitle: 'Pojazd',
          publicName: 'W TrackPerfect nazwę pojazdu widzą inni (wyniki, wydarzenia).', notAllowed: 'niedozwolone w %s', conflict: 'Pojazd zmieniono w międzyczasie (np. w innej aplikacji) – otwórz go ponownie.' },
    en: { choose: 'Choose a vehicle', none: '— none —', add: 'New vehicle', edit: 'Edit', save: 'Save', cancel: 'Cancel', del: 'Delete vehicle',
          delQ: 'Delete vehicle "%s"? Logs, measurements and drives stay, they only lose the vehicle reference.', arch: 'Archive', archived: 'archive',
          archQ: 'Move "%s" to the archive? It disappears from the choice list in all applications but stays where it is used. You can delete or restore it in the ECU-Perfect panel: Vehicles tab.', name: 'Name', req: 'required in %s', rec: 'recommended in %s',
          reqCore: 'required', saved: 'Saved.', missing: 'Complete: %s', err: 'Error', newTitle: 'New vehicle', editTitle: 'Vehicle',
          publicName: 'In TrackPerfect other people see the vehicle name (results, events).', notAllowed: 'not allowed in %s', conflict: 'The vehicle was changed meanwhile (e.g. in another application) – open it again.' }
  };
  var ERR = {
    DICT_REQUIRED: ['Brakuje wymaganych pól: ', 'Required fields missing: '], DICT_TYRE_INVALID: ['Rozmiar opon: oczekiwano 7 cyfr (np. 2554518) albo 255/45R18.', 'Tyre size: expected 7 digits (e.g. 2554518) or 255/45R18.'],
    DICT_FIELD_RANGE: ['Wartość poza zakresem: ', 'Value out of range: '], DICT_FIELD_NUMBER: ['Wpisz liczbę: ', 'Enter a number: '],
    DICT_FIELD_TOO_LONG: ['Za długi tekst: ', 'Text too long: '], DICT_CONFLICT: null,
    DICT_DELETED: ['Ten pojazd został usunięty – wybierz inny albo przywróć go. ', 'This vehicle was deleted – choose another or restore it. ']
  };
  var C = {
    row: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-family:Segoe UI,system-ui,Arial,sans-serif;color:#f2f2f6',
    sel: 'padding:8px 10px;border-radius:8px;border:1px solid #262633;background:#0f0f16;color:#f2f2f6;font-family:inherit;min-width:220px',
    btn: 'padding:7px 12px;border-radius:10px;border:2px solid #262633;background:transparent;color:#f2f2f6;font-weight:700;font-size:.85rem;cursor:pointer;font-family:inherit',
    pri: 'padding:7px 14px;border-radius:10px;border:2px solid #e5202e;background:#e5202e;color:#fff;font-weight:700;font-size:.85rem;cursor:pointer;font-family:inherit',
    wrap: 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px',
    box: 'background:#15151d;color:#f2f2f6;border:1px solid #262633;border-radius:12px;padding:20px;max-width:620px;width:100%;max-height:90vh;overflow:auto;font-family:Segoe UI,system-ui,Arial,sans-serif;line-height:1.45',
    lab: 'display:block;font-size:.88rem;margin:10px 0 3px', inp: 'width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #262633;background:#0f0f16;color:#f2f2f6;font-family:inherit',
    tag: 'font-size:.78rem;font-weight:700;margin-left:6px', red: 'color:#ff4b57', yel: 'color:#ffc857', note: 'font-size:.85rem;margin-top:3px', msg: 'font-size:.88rem;margin-top:10px'
  };
  function mk(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }
  function fmt(s, a) { return String(s).replace('%s', a); }

  function mount(o) {
    if (!o || !o.el || !o.app || !o.type || !o.config) throw new Error('ECUP_DICT.mount: el, app, type, config required');
    var schema = null, list = [], cur = o.value || null, dead = false;
    function L() { var l = typeof o.lang === 'function' ? o.lang() : o.lang; return l === 'en' ? 'en' : 'pl'; }
    function t(k) { return TX[L()][k]; }
    function nm(x) { return L() === 'en' ? (x.name_en || x.name_pl) : x.name_pl; }
    function appTitle() { var a = schema && schema.apps && schema.apps[o.app]; return a ? (L() === 'en' ? a.title_en : a.title_pl) : o.app; }
    function errText(m) {
      m = String(m || '');
      if (m.indexOf('DICT_CONFLICT') >= 0) return t('conflict');
      for (var k in ERR) if (ERR[k] && m.indexOf(k) >= 0) {
        var rest = m.split(':').slice(1).join(':').trim();
        if (schema) rest = rest.replace(/[a-z_]+/g, function (c) { return c === 'name' ? t('name') : (schema.fields.some(function (f) { return f.code === c; }) ? fieldName(c) : c); });
        return ERR[k][L() === 'en' ? 1 : 0] + rest;
      }
      return t('err') + ': ' + m;
    }
    async function rpc(fn, args) {
      var tok = await o.getToken(); if (!tok) throw new Error('not authenticated');
      var r = await fetch(String(o.config.url).replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, { method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: o.config.key, Authorization: 'Bearer ' + tok }, body: JSON.stringify(args || {}) });
      var j = null; try { j = await r.json(); } catch (e) { }
      if (!r.ok) throw new Error((j && (j.message || j.hint)) || ('HTTP ' + r.status));
      return j;
    }
    function reqOf(code) { return (schema.requirements || []).filter(function (r) { return r.field === code; })[0] || null; }
    function fieldName(code) { var f = schema.fields.filter(function (x) { return x.code === code; })[0]; return f ? nm(f) : code; }
    async function load() {
      if (!schema) schema = await rpc('dict_schema', { p_type: o.type, p_app: o.app });
      list = await rpc('dict_list', { p_type: o.type, p_app: o.app });
    }
    function selected() { return list.filter(function (e) { return e.id === cur; })[0] || null; }
    function draw() {
      if (dead) return;
      o.el.innerHTML = '';
      var row = mk('div', C.row), sel = mk('select', C.sel);
      var none = mk('option', null, o.noneLabel || t('none')); none.value = ''; sel.appendChild(none);
      list.forEach(function (e) { if (e.archived_at && e.id !== cur) return;   // archived: hidden from new choices, still shown when selected
        var op = mk('option', null, e.name + (e.archived_at ? ' (' + t('archived') + ')' : '') + (e.missing && e.missing.some(function (m) { return m.level === 'required'; }) ? ' ⚠' : '')); op.value = e.id; sel.appendChild(op); });
      sel.value = cur || '';
      sel.onchange = function () { cur = sel.value || null; draw(); if (o.onSelect) o.onSelect(selected()); };
      var bAdd = mk('button', C.btn, t('add')), bEd = mk('button', C.btn, t('edit'));
      bAdd.type = bEd.type = 'button'; bEd.disabled = !cur; bEd.style.opacity = cur ? '1' : '.5';
      bAdd.onclick = function () { form(null); }; bEd.onclick = function () { if (cur) form(selected()); };
      row.appendChild(sel); row.appendChild(bAdd); row.appendChild(bEd); o.el.appendChild(row);
      var s = selected();
      var miss = s && s.missing ? s.missing.filter(function (m) { return m.level === 'required'; }) : [];
      if (miss.length) {
        var w = mk('div', C.note + ';' + C.red, fmt(t('missing'), miss.map(function (m) { return fieldName(m.field) + (m.problem === 'not_allowed' ? ' (' + fmt(t('notAllowed'), appTitle()) + ')' : ''); }).join(', ')));
        o.el.appendChild(w);
      }
    }
    function form(entry) {
      var wrap = mk('div', C.wrap), box = mk('div', C.box);
      box.appendChild(mk('div', 'font-weight:700;font-size:1.05rem;margin-bottom:6px', entry ? t('editTitle') + ': ' + entry.name : t('newTitle')));
      var inputs = {}, data = entry ? entry.data || {} : {};
      function tagFor(code, core) {
        var r = reqOf(code);
        if (core || (r && r.level === 'required')) return mk('span', C.tag + ';' + C.red, core && !r ? t('reqCore') : fmt(t('req'), appTitle()));
        if (r && r.level === 'recommended') return mk('span', C.tag + ';' + C.yel, fmt(t('rec'), appTitle()));
        return null;
      }
      var ln = mk('label', C.lab, t('name')); ln.appendChild(mk('span', C.tag + ';' + C.red, t('reqCore'))); box.appendChild(ln);
      var iName = mk('input', C.inp); iName.maxLength = 40; iName.value = entry ? entry.name : ''; box.appendChild(iName);
      if (o.app === 'track') box.appendChild(mk('div', C.note, t('publicName')));
      schema.fields.forEach(function (f) {
        var lab = mk('label', C.lab, nm(f) + (f.unit ? ' [' + f.unit + ']' : '')); var tg = tagFor(f.code, f.core_required); if (tg) lab.appendChild(tg); box.appendChild(lab);
        var el;
        if (f.ftype === 'choice') {
          el = mk('select', C.inp); var r = reqOf(f.code), allowed = r && r.allowed ? r.allowed : null;
          var e0 = mk('option', null, '—'); e0.value = ''; el.appendChild(e0);
          (f.options || []).forEach(function (op) { if (allowed && allowed.indexOf(op.v) < 0) return; var x = mk('option', null, L() === 'en' ? op.en : op.pl); x.value = op.v; el.appendChild(x); });
          el.value = data[f.code] || (f.code === 'kind' && !entry ? (allowed ? allowed[0] : 'car') : '');
        } else {
          el = mk('input', C.inp); el.value = data[f.code] != null ? data[f.code] : '';
          if (f.ftype === 'int' || f.ftype === 'number') { el.inputMode = 'numeric'; }
          if (f.max_len) el.maxLength = f.max_len;
          if (f.help_pl) el.placeholder = L() === 'en' ? f.help_en : f.help_pl;
          if (f.suggest) {
            var dl = mk('datalist'); dl.id = 'ecupdl_' + f.code + '_' + Math.random().toString(36).slice(2, 7); el.setAttribute('list', dl.id); box.appendChild(dl);
            var tmr = null; el.oninput = function () { clearTimeout(tmr); var v = el.value; tmr = setTimeout(async function () {
              var filt = f.code === 'model' && inputs.make && inputs.make.value ? { make: inputs.make.value } : null;
              try { var sug = await rpc('dict_suggest', { p_type: o.type, p_field: f.code, p_prefix: v, p_filter: filt }); dl.innerHTML = ''; sug.forEach(function (s) { var op = mk('option'); op.value = s; dl.appendChild(op); }); } catch (e) { }
            }, 250); };
          }
        }
        inputs[f.code] = el; box.appendChild(el);
      });
      var extraBox = mk('div'); box.appendChild(extraBox); if (o.extra) try { o.extra(extraBox, entry); } catch (e) { }
      var msg = mk('div', C.msg), row = mk('div', 'display:flex;gap:8px;flex-wrap:wrap;margin-top:14px');
      var bS = mk('button', C.pri, t('save')), bC = mk('button', C.btn, t('cancel'));
      bS.type = bC.type = 'button'; row.appendChild(bS); row.appendChild(bC);
      // in applications a vehicle is only archived (shared by all applications); real deletion only in the portal tab (o.allowDelete)
      if (entry && o.allowDelete) { var bD = mk('button', C.btn, t('del')); bD.type = 'button'; bD.style.marginLeft = 'auto'; row.appendChild(bD);
        bD.onclick = async function () { if (!confirm(fmt(t('delQ'), entry.name))) return;
          try { await rpc('dict_delete', { p_id: entry.id }); if (cur === entry.id) cur = null; wrap.remove(); await load(); draw(); if (o.onSelect) o.onSelect(selected()); } catch (e) { msg.textContent = errText(e.message); } }; }
      else if (entry && !entry.archived_at) { var bA = mk('button', C.btn, t('arch')); bA.type = 'button'; bA.style.marginLeft = 'auto'; row.appendChild(bA);
        bA.onclick = async function () { if (!confirm(fmt(t('archQ'), entry.name))) return;
          try { await rpc('dict_archive', { p_id: entry.id, p_archived: true }); wrap.remove(); await load(); draw(); if (o.onSelect) o.onSelect(selected()); } catch (e) { msg.textContent = errText(e.message); } }; }
      box.appendChild(row); box.appendChild(msg); wrap.appendChild(box); document.body.appendChild(wrap);
      bC.onclick = function () { wrap.remove(); };
      bS.onclick = async function () {
        var d = {}; Object.keys(inputs).forEach(function (k) { var v = inputs[k].value.trim(); if (entry ? String(data[k] == null ? '' : data[k]) !== v : v !== '') d[k] = v === '' ? null : v; });
        try {
          var r = await rpc('dict_save', { p_type: o.type, p_id: entry ? entry.id : null, p_name: iName.value.trim(), p_data: d, p_app: o.app, p_if_updated: entry ? entry.updated_at : null });
          cur = r.id; wrap.remove(); await load(); draw(); if (o.onSelect) o.onSelect(selected());
        } catch (e) { msg.style.cssText = C.msg + ';' + C.red; msg.textContent = errText(e.message); }
      };
    }
    async function refresh() { try { await load(); } catch (e) { o.el.textContent = errText(e.message); return; } draw(); }
    refresh();
    return { refresh: refresh, selected: selected, create: function () { if (schema) form(null); },
             edit: function (id) { var e = list.filter(function (x) { return x.id === id; })[0]; if (e) form(e); }, destroy: function () { dead = true; o.el.innerHTML = ''; } };
  }
  window.ECUP_DICT = { mount: mount };
})();
