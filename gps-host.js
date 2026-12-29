/* ECU-Perfect – GPS, runs and file download for Mini Apps: host side of ECUP.gps / ECUP.runs / ECUP.ui.download.
   Used by run.html (real apps), miniapp-test.html (test page, mode 'sim') and the same rules as the SDK mock (ecup-mock.js).
   GPS parsing is done by the shared library gpskit (02_APPS\dynoperfect\shared\gpskit, owner chat 40) – copied to js/gpskit.js by the
   site build, never by hand. Every sample goes to the app: no thinning, no smoothing (Przemek 2026-12-29).
   The frame never talks to Bluetooth, the serial port or the location itself: only this page does, after the user's choice in the
   platform dialog. */
(function () {
  'use strict';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn) { var b = el('button', cls || '', text); b.type = 'button'; b.onclick = fn; return b; }
  function E(code, msg) { var e = new Error(msg || code); e.code = code; return e; }
  function fmtT(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function num(x, d) { return x == null ? '–' : (Math.round(x * Math.pow(10, d)) / Math.pow(10, d)).toString().replace('.', ','); }
  var FIELDS = ['t_utc_ms', 't_ses_ms', 'lat', 'lon', 'speed', 'heading', 'alt', 'acc', 'speed_acc', 'hdop', 'sats', 'fix', 'hz', 'source'];

  // ---------------------------------------------------------------- recorded drives (demo file, files chosen by the user)
  // demo file: { name, source, hz, cols: [...FIELDS without source], rows: [[...], ...] }
  function demoSamples(j) {
    var cols = j.cols || [];
    return (j.rows || []).map(function (r) { var s = { source: j.source || 'dragy-ubx' }; cols.forEach(function (c, i) { s[c] = r[i]; }); return s; });
  }
  function hexBytes(text) {
    var h = text.split(/\r?\n/).filter(function (l) { return l.charAt(0) !== '#'; }).join('').replace(/[^0-9a-fA-F]/g, '');
    var b = new Uint8Array(h.length >> 1); for (var i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return b;
  }
  // a file the user picked: demo JSON, UBX as hex text or binary, DRG69 text, NMEA text -> samples
  async function decodeFile(file) {
    var buf = new Uint8Array(await file.arrayBuffer()), head = new TextDecoder().decode(buf.slice(0, 4000)), ref = file.lastModified || Date.now();
    if (/^\s*\{/.test(head)) { var j = JSON.parse(new TextDecoder().decode(buf)); return { samples: demoSamples(j), kind: 'json', name: j.name || file.name }; }
    var r;
    if (buf[0] === 0xB5 && buf[1] === 0x62) r = GPSKIT.decodeAll('ubx', buf, { refTime: ref });
    else if (/^(#[^\n]*\n|\s)*[0-9a-fA-F]{40}/.test(head)) r = GPSKIT.decodeAll('ubx', hexBytes(new TextDecoder().decode(buf)), { refTime: ref });
    else if (/\$G[NP](RMC|GGA)/.test(head)) r = GPSKIT.decodeAll('nmea', new TextDecoder().decode(buf), { refTime: ref });
    else if (/@,/.test(head)) r = GPSKIT.decodeAll('drg69', new TextDecoder().decode(buf), { refTime: ref });
    else r = GPSKIT.decodeAll('dragy', buf, { refTime: ref });
    return { samples: r.samples, kind: r.kind, name: file.name };
  }

  // ---------------------------------------------------------------- GPS host
  /* o: { tr, dialog(build), bar (element), push(msg), mode: 'server'|'sim', guest, needLogin(), check() -> Promise (consent + capability),
          demoUrl, toast(text) } */
  function create(o) {
    var tr = o.tr, conn = null, subs = {}, subSeq = 0, gen = 0, watch = null, info = { hz: null, sats: null, acc: null, battery: null, last: 0 };
    function push(m) { try { o.push(m); } catch (e) { } }
    function state(st, reason) {
      if (conn) { conn.state = st; conn.reason = reason || null; }
      push({ ecup: 1, ev: 'gpsstate', s: { state: st, source: conn ? conn.source : null, hz: info.hz, reason: reason || null } }); bar();
    }
    function clean(s) { var x = {}; FIELDS.forEach(function (k) { x[k] = s[k] === undefined ? null : s[k]; }); x.at = Date.now(); return x; }
    function onSample(s) {
      if (!conn) return;
      var x = clean(s); info.last = Date.now();
      if (x.hz != null) info.hz = x.hz; if (x.sats != null) info.sats = x.sats; if (x.acc != null) info.acc = x.acc;
      Object.keys(subs).forEach(function (id) { var b = subs[id].buf; b.push(x); if (b.length > 20000) b.shift(); });
      if (conn.state === 'connecting' || conn.state === 'lost') state(conn.replay ? 'demo' : 'live');
    }
    function flush(id) {
      var s = subs[id]; if (!s || !s.buf.length) return;
      var out = s.buf; s.buf = []; push({ ecup: 1, ev: 'gps', sub: id, samples: out });
    }
    // no sample for a while = lost (the app shows "–"; values are never repeated)
    function watchdog() {
      clearInterval(watch);
      watch = setInterval(function () {
        if (!conn || conn.replay || !info.last) return;
        var gap = Date.now() - info.last, lim = conn.source === 'phone' ? 6000 : 3000;
        if (gap > lim && conn.state === 'live') state('lost', tr('brak próbek GPS od ' + Math.round(gap / 1000) + ' s', 'no GPS samples for ' + Math.round(gap / 1000) + ' s'));
      }, 500);
    }
    async function guard() {
      if (o.guest) o.needLogin();   // throws MINI_LOGIN_REQUIRED
      await o.check();
    }
    // ---- sources
    async function startDragy(my) {
      if (!navigator.bluetooth) throw E('GPS_UNSUPPORTED', tr('ta przeglądarka nie łączy się przez Bluetooth – użyj Chrome albo Edge (Windows, Android)', 'this browser has no Bluetooth – use Chrome or Edge (Windows, Android)'));
      var dev;
      try { dev = await navigator.bluetooth.requestDevice(GPSKIT.dragy.requestOptions()); }
      catch (e) { if (e && e.name === 'NotFoundError') return null; throw E('GPS_NO_SOURCE', 'Dragy: ' + (e.message || e)); }
      var p = GPSKIT.parser('dragy', { onSample: onSample, clock: function () { return performance.now(); }, t0: conn.t0 });
      async function attach() { conn.gatt = await GPSKIT.dragy.gatt(dev, { onData: function (b) { if (my === gen) p.feed(b); }, onBattery: function (b) { info.battery = b; bar(); } }); }
      await attach();
      dev.addEventListener('gattserverdisconnected', async function () {
        if (my !== gen || !conn) return;
        state('lost', tr('Dragy rozłączony – łączę ponownie', 'Dragy disconnected – connecting again'));
        for (var n = 0; n < 10 && my === gen; n++) { try { await attach(); return; } catch (e) { await new Promise(function (r) { setTimeout(r, 1500); }); } }
        if (my === gen) state('lost', tr('Dragy rozłączony – 10 prób połączenia bez skutku', 'Dragy disconnected – 10 attempts failed'));
      });
      return { source: 'dragy', name: dev.name || 'Dragy' };
    }
    async function startNmea(my, baud) {
      if (!navigator.serial) throw E('GPS_UNSUPPORTED', tr('ta przeglądarka nie obsługuje portu szeregowego – użyj Chrome albo Edge na komputerze', 'this browser has no serial port support – use Chrome or Edge on a computer'));
      var port;
      try { port = await navigator.serial.requestPort(); } catch (e) { return null; }
      var p = GPSKIT.parser('nmea', { onSample: onSample, clock: function () { return performance.now(); }, t0: conn.t0 });
      conn.serial = await GPSKIT.serialOpen(port, baud, function (t) { if (my === gen) p.feed(t); }, function () { if (my === gen) state('lost', tr('odbiornik NMEA odłączony', 'NMEA receiver disconnected')); });
      if (!conn.serial) throw E('GPS_NO_SOURCE', tr('nie udało się otworzyć portu (zajęty przez inny program?)', 'could not open the port (used by another program?)'));
      return { source: 'nmea', name: 'NMEA ' + baud };
    }
    function startPhone(my) {
      return new Promise(function (resolve, reject) {
        var first = true;
        conn.phone = GPSKIT.phone({ clock: function () { return performance.now(); }, t0: conn.t0,
          onSample: function (s) { if (my !== gen) return; onSample(s); if (first) { first = false; resolve({ source: 'phone', name: tr('GPS urządzenia', 'Device GPS') }); } },
          onError: function (e) {
            if (my !== gen) return;
            var m = e.code === 'GEO_DENIED' ? tr('brak zgody przeglądarki na położenie – zezwól w ustawieniach strony', 'the browser does not allow the position – allow it in the site settings')
                  : e.code === 'NO_GEO' ? tr('przeglądarka nie podaje położenia', 'the browser gives no position') : tr('położenie niedostępne – włącz lokalizację', 'position unavailable – switch the location on');
            if (first) { first = false; reject(E(e.code === 'GEO_DENIED' ? 'GPS_DENIED' : 'GPS_NO_SOURCE', m)); } else state('lost', m);
          } });
      });
    }
    function startReplay(my, samples, name, source) {
      if (!samples.length) throw E('GPS_NO_SOURCE', tr('nagranie nie ma próbek GPS', 'the recording has no GPS samples'));
      var t0 = samples[0].t_utc_ms, dur = samples[samples.length - 1].t_utc_ms - t0;
      conn.replay = { samples: samples, rate: 1, dur: dur, started: 0, ended: false, player: null, name: name };
      function run(rate) {
        var r = conn.replay; if (r.player) r.player.stop();
        r.rate = rate; r.ended = false; r.started = Date.now();
        r.player = GPSKIT.replay(samples, { rate: rate, clock: function () { return performance.now(); }, onSample: function (s) { if (my === gen) onSample(s); } });
        r.player.done.then(function (full) { if (full && my === gen && conn) { r.ended = true; state('demo', 'end'); } });
      }
      conn.replay.run = run; run(1);
      return { source: source, name: name };
    }
    function chooseSource() {
      return new Promise(function (resolve) {
        o.dialog(function (b, close) {
          var done = false; function fin(v) { if (done) return; done = true; close(); resolve(v); }
          b.appendChild(el('b', '', tr('Skąd aplikacja ma brać dane GPS?', 'Where should the app get GPS data from?')));
          b.appendChild(el('div', 'muted', tr('Aplikacja dostanie położenie i prędkość tylko z wybranego źródła, do rozłączenia.', 'The app gets position and speed only from the chosen source, until you disconnect.')));
          var box = el('div', 'vlist'); b.appendChild(box);
          function opt(label, note, ok, why, v) {
            var k = btn(label, ok ? '' : 'ghost', function () { fin(v); }); k.disabled = !ok; box.appendChild(k);
            if (!ok && why) box.appendChild(el('div', 'muted', why)); else if (note) box.appendChild(el('div', 'muted', note));
          }
          opt(tr('Dragy (Bluetooth)', 'Dragy (Bluetooth)'), tr('10 Hz – do pomiaru przyspieszeń', '10 Hz – for acceleration timing'), !!navigator.bluetooth,
              tr('Dragy: ta przeglądarka nie łączy się przez Bluetooth – Chrome albo Edge (Windows, Android).', 'Dragy: this browser has no Bluetooth – Chrome or Edge (Windows, Android).'), { src: 'dragy' });
          opt(tr('GPS tego urządzenia', 'GPS of this device'), tr('zwykle 1 Hz – za mało do pomiaru czasów, wystarczy do mapy i prędkości', 'usually 1 Hz – too slow for timing, fine for a map and speed'), !!navigator.geolocation, tr('Przeglądarka nie podaje położenia.', 'The browser gives no position.'), { src: 'phone' });
          var nm = el('div', 'row'), sel = el('select'); [4800, 9600, 38400, 57600, 115200].forEach(function (x) { var op = el('option', '', x + ' baud'); op.value = x; if (x === 9600) op.selected = true; sel.appendChild(op); });
          opt(tr('Odbiornik NMEA (USB / COM)', 'NMEA receiver (USB / COM)'), null, !!navigator.serial, tr('Odbiornik NMEA: Chrome albo Edge na komputerze (port szeregowy).', 'NMEA receiver: Chrome or Edge on a computer (serial port).'), { src: 'nmea', baud: function () { return +sel.value; } });
          if (navigator.serial) { nm.appendChild(el('span', 'muted', tr('prędkość portu: ', 'port speed: '))); nm.appendChild(sel); box.appendChild(nm); }
          opt(tr('Demo – nagrany przejazd', 'Demo – recorded drive'), tr('bez odbiornika: przyspieszenie 0–200 km/h, 10 Hz', 'no receiver: acceleration 0–200 km/h, 10 Hz'), !!o.demoUrl, null, { src: 'demo' });
          var fi = el('input'); fi.type = 'file'; fi.accept = '.json,.hex,.ubx,.bin,.txt,.nmea,.log'; fi.style.display = 'none';
          fi.onchange = function () { if (fi.files && fi.files[0]) fin({ src: 'file', file: fi.files[0] }); };
          opt(tr('Nagranie z pliku (odtwarzanie)', 'Recording from a file (replay)'), tr('UBX (Dragy DRG70, także jako tekst hex), DRG69, NMEA', 'UBX (Dragy DRG70, also as hex text), DRG69, NMEA'), true, null, null);
          box.lastChild.previousSibling.onclick = function () { fi.click(); }; b.appendChild(fi);
          var row = el('div', 'row'); row.appendChild(btn(tr('Anuluj', 'Cancel'), 'ghost', function () { fin(null); })); b.appendChild(row);
        });
      });
    }
    async function connect() {
      await guard();
      if (conn) stop(true);
      var c = await chooseSource(); if (!c) return null;
      var my = ++gen; info = { hz: null, sats: null, acc: null, battery: null, last: 0 };
      conn = { source: c.src === 'file' ? 'file' : c.src, state: 'connecting', t0: performance.now() };
      state('connecting');
      var r;
      try {
        if (c.src === 'dragy') r = await startDragy(my);
        else if (c.src === 'nmea') r = await startNmea(my, c.baud());
        else if (c.src === 'phone') r = await startPhone(my);
        else if (c.src === 'demo') {
          var res = await fetch(o.demoUrl, { cache: 'force-cache' }); if (!res.ok) throw E('GPS_NO_SOURCE', tr('nie udało się wczytać nagrania demo (HTTP ', 'could not load the demo recording (HTTP ') + res.status + ')');
          var j = await res.json(); r = startReplay(my, demoSamples(j), j.name || 'Demo', 'demo');
        } else {
          var d = await decodeFile(c.file); r = startReplay(my, d.samples, d.name, 'file');
        }
      } catch (e) { if (my === gen) { conn = null; state('stopped'); } throw e.code ? e : E('GPS_NO_SOURCE', String(e.message || e)); }
      if (!r || my !== gen) { if (my === gen) { conn = null; push({ ecup: 1, ev: 'gpsstate', s: { state: 'stopped', source: null, hz: null, reason: null } }); bar(); } return null; }
      conn.name = r.name; conn.source = r.source; watchdog();
      state(conn.replay ? 'demo' : (info.last ? 'live' : 'connecting'));
      return { source: r.source, name: r.name };
    }
    function stop(silent) {
      gen++; clearInterval(watch);
      Object.keys(subs).forEach(function (id) { clearInterval(subs[id].timer); }); subs = {};
      if (conn) {
        try { if (conn.gatt) conn.gatt.disconnect(); } catch (e) { }
        try { if (conn.serial) conn.serial.close(); } catch (e) { }
        try { if (conn.phone) conn.phone.stop(); } catch (e) { }
        try { if (conn.replay && conn.replay.player) conn.replay.player.stop(); } catch (e) { }
      }
      var had = !!conn; conn = null;
      if (had && !silent) push({ ecup: 1, ev: 'gpsstate', s: { state: 'stopped', source: null, hz: null, reason: null } });
      bar();
    }
    // ---- platform bar (what the source really is: the app cannot pretend a replay is live)
    var barTimer = null;
    function bar() {
      var b = o.bar; if (!b) return; b.innerHTML = '';
      clearInterval(barTimer);
      if (!conn) { b.classList.add('hidden'); return; }
      b.className = 'vdabar ' + (conn.state === 'lost' ? 'lost' : conn.replay ? 'demo' : 'car');
      var txt = conn.source === 'demo' ? tr('GPS DEMO – nagrany przejazd', 'GPS DEMO – recorded drive') : conn.source === 'file' ? tr('GPS z pliku: ', 'GPS from a file: ') + (conn.name || '')
              : 'GPS: ' + (conn.name || conn.source);
      b.appendChild(el('b', '', txt));
      var live = el('span', 'vt'); b.appendChild(live);
      function upd() {
        var parts = [];
        if (conn && conn.state === 'connecting') parts.push(tr('łączenie…', 'connecting…'));
        if (conn && conn.state === 'lost') parts.push(tr('brak sygnału', 'no signal') + (conn.reason ? ' – ' + conn.reason : ''));
        if (info.hz) parts.push(num(info.hz, info.hz < 5 ? 1 : 0) + ' Hz'); if (info.sats != null) parts.push(tr('satelity: ', 'satellites: ') + info.sats);
        if (info.acc != null) parts.push(tr('dokładność ', 'accuracy ') + num(info.acc, 1) + ' m'); if (info.battery != null) parts.push(tr('bateria ', 'battery ') + info.battery + '%');
        if (conn && conn.replay) parts.push(conn.replay.ended ? tr('koniec nagrania', 'end of the recording') : fmtT(Math.min(conn.replay.dur, (Date.now() - conn.replay.started) * conn.replay.rate)) + ' / ' + fmtT(conn.replay.dur));
        if (conn && conn.source === 'phone' && info.hz && info.hz < 5) parts.push(tr('za wolno do pomiaru czasów', 'too slow for timing'));
        live.textContent = parts.length ? ' · ' + parts.join(' · ') : '';
      }
      upd(); barTimer = setInterval(function () { if (!conn) return clearInterval(barTimer); upd(); }, 500);
      if (conn.replay) {
        [1, 2, 4].forEach(function (x) { b.appendChild(btn(x + '×', 'small' + (conn.replay.rate === x ? '' : ' ghost'), function () { conn.replay.run(x); state('demo'); })); });
        b.appendChild(btn(tr('Od nowa', 'Restart'), 'small ghost', function () { conn.replay.run(conn.replay.rate); state('demo'); }));
      }
      b.appendChild(btn(tr('Rozłącz GPS', 'Disconnect GPS'), 'small ghost', function () { stop(); }));
    }
    var C = {
      'gps.connect': connect,
      'gps.subscribe': async function (a) {
        await guard();
        if (!conn) throw E('GPS_NOT_CONNECTED', tr('najpierw ECUP.gps.connect()', 'call ECUP.gps.connect() first'));
        var ms = Math.min(1000, Math.max(100, parseInt(a.batch_ms, 10) || 250)), id = 'g' + (++subSeq);
        subs[id] = { buf: [], timer: setInterval(function () { flush(id); }, ms) };
        return { id: id };
      },
      'gps.unsubscribe': async function (a) { var s = subs[a.id]; if (s) { flush(a.id); clearInterval(s.timer); delete subs[a.id]; } return true; },
      'gps.status': async function () {
        return { state: conn ? conn.state : 'stopped', source: conn ? conn.source : null, name: conn ? conn.name || null : null,
                 hz: info.hz, sats: info.sats, acc: info.acc, battery: info.battery };
      },
      'gps.disconnect': async function () { stop(); return true; }
    };
    return { commands: C, stop: stop, connected: function () { return conn; } };
  }

  // ---------------------------------------------------------------- runs: checks + gzip (the same in run.html, the test page and the mock)
  var COL = /^[a-z][a-z0-9_]{0,30}(\.[a-z0-9_]{1,40})?$/;
  function runCheck(a, manifest) {
    if (!a || typeof a !== 'object') throw E('MINI_BAD_ARGS', 'runs.save({ type, series })');
    var types = ((manifest || {}).runs || {}).types || [];
    if (typeof a.type !== 'string' || types.indexOf(a.type) < 0) throw E('MINI_RUN_TYPE_UNKNOWN', 'MINI_RUN_TYPE_UNKNOWN: ' + a.type + ' (manifest.json → runs.types)');
    var s = a.series; if (!s || typeof s !== 'object' || Array.isArray(s)) throw E('MINI_RUN_SERIES', 'series must be an object of columns { t: [...], ... }');
    var cols = Object.keys(s); if (cols.indexOf('t') < 0) throw E('MINI_RUN_SERIES', 'series.t (time in ms) is missing');
    if (cols.length < 2 || cols.length > 64) throw E('MINI_RUN_SERIES', 'series: column t and 1 to 63 data columns (now ' + (cols.length - 1) + ')');
    var n = Array.isArray(s.t) ? s.t.length : -1; if (n < 1) throw E('MINI_RUN_SERIES', 'series.t must be a non-empty array');
    cols.forEach(function (c) {
      if (c !== 't' && !COL.test(c)) throw E('MINI_RUN_SERIES', 'column name "' + c + '": lower case, digits, _ and one dot, e.g. gps.speed');
      var v = s[c]; if (!Array.isArray(v) || v.length !== n) throw E('MINI_RUN_SERIES', 'column ' + c + ': ' + (Array.isArray(v) ? v.length : 'no array') + ' values, t has ' + n);
      for (var i = 0; i < n; i++) { var x = v[i]; if (x !== null && (typeof x !== 'number' || !isFinite(x))) throw E('MINI_RUN_SERIES', 'column ' + c + '[' + i + ']: only numbers or null'); }
    });
    for (var i = 1; i < n; i++) if (!(s.t[i] >= s.t[i - 1])) throw E('MINI_RUN_SERIES', 'series.t must rise (index ' + i + ')');
    if (a.meta != null && (typeof a.meta !== 'object' || Array.isArray(a.meta))) throw E('MINI_BAD_ARGS', 'meta must be an object');
    return { columns: cols, points: n, duration_s: n > 1 ? (s.t[n - 1] - s.t[0]) / 1000 : 0, json: JSON.stringify({ series: s }) };
  }
  async function gzip(text) {
    var cs = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')), b = new Uint8Array(await new Response(cs).arrayBuffer()), out = '';
    for (var i = 0; i < b.length; i += 32768) out += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return { b64: btoa(out), size: b.length };
  }
  async function gunzip(b64) {
    var bin = atob(b64), b = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return JSON.parse(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  }
  // in memory (preview, test page): the same checks and default limits as the database
  function runsMemory(getManifest, tr) {
    var list = [], seq = 0, LIM = { max_min: 60, max_kb: 5120, quota_mb: 100 };
    function pub(r) { var x = JSON.parse(JSON.stringify(r)); delete x.series; delete x.owner; return x; }
    return {
      'runs.save': async function (a) {
        var c = runCheck(a, getManifest()), z = await gzip(c.json), used = list.reduce(function (s, r) { return s + r.size; }, 0);
        if (c.duration_s > LIM.max_min * 60) throw E('MINI_RUN_TOO_LONG', 'MINI_RUN_TOO_LONG: ' + Math.round(c.duration_s) + ' s, limit ' + LIM.max_min + ' min');
        if (z.size > LIM.max_kb * 1024) throw E('MINI_RUN_TOO_LARGE', 'MINI_RUN_TOO_LARGE: ' + Math.round(z.size / 1024) + ' KB, limit ' + LIM.max_kb + ' KB');
        if (used + z.size > LIM.quota_mb * 1048576) throw E('MINI_RUN_QUOTA', 'MINI_RUN_QUOTA');
        if (JSON.stringify(a.meta || {}).length > 16384) throw E('MINI_RUN_META_TOO_LARGE', 'meta > 16 KB');
        seq++; var r = { id: '00000000-0000-4000-9000-' + ('000000000000' + seq).slice(-12), type: a.type, title: typeof a.title === 'string' ? a.title.slice(0, 120) : null,
          vehicle: a.vehicle || null, meta: a.meta || {}, columns: c.columns, points: c.points, duration_s: c.duration_s, size_kb: Math.round(z.size / 102.4) / 10,
          created_at: new Date().toISOString(), size: z.size, series: JSON.parse(c.json).series };
        list.unshift(r); return pub(r);
      },
      'runs.list': async function (a) { return list.filter(function (r) { return (!a.type || r.type === a.type) && (!a.vehicle || r.vehicle === a.vehicle); }).slice(0, Math.min(a.limit || 50, 200)).map(pub); },
      'runs.get': async function (a) { var r = list.find(function (x) { return x.id === a.id; }); if (!r) throw E('MINI_RUN_NOT_FOUND'); var x = pub(r); x.series = JSON.parse(JSON.stringify(r.series)); return x; },
      'runs.remove': async function (a) { var i = list.findIndex(function (x) { return x.id === a.id; }); if (i < 0) throw E('MINI_RUN_NOT_FOUND'); list.splice(i, 1); return { id: a.id, deleted: true }; },
      'runs.usage': async function () { var u = list.reduce(function (s, r) { return s + r.size; }, 0); return { runs: list.length, used_kb: Math.round(u / 102.4) / 10, quota_kb: LIM.quota_mb * 1024, max_kb: LIM.max_kb, max_min: LIM.max_min }; }
    };
  }

  // ---------------------------------------------------------------- file download from the frame (ECUP.ui.download)
  var EXT = { csv: 'text/csv', tsv: 'text/tab-separated-values', txt: 'text/plain', json: 'application/json', gpx: 'application/gpx+xml', kml: 'application/vnd.google-earth.kml+xml', xml: 'application/xml' };
  function download(a, tr, toast) {
    var name = String(a.name || '').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 100), m = /\.([a-z0-9]{2,4})$/i.exec(name), ext = m ? m[1].toLowerCase() : '';
    if (!EXT[ext]) throw E('MINI_BAD_ARGS', 'ui.download: name must end with .csv, .tsv, .txt, .json, .gpx, .kml or .xml (now "' + name + '")');
    if (typeof a.text !== 'string') throw E('MINI_BAD_ARGS', 'ui.download: text must be a string');
    var bytes = new TextEncoder().encode(a.text);
    if (bytes.length > 10 * 1048576) throw E('MINI_BAD_ARGS', 'ui.download: ' + Math.round(bytes.length / 1048576) + ' MB, limit 10 MB');
    var blob = new Blob([ext === 'csv' || ext === 'tsv' ? '\ufeff' : '', bytes], { type: EXT[ext] + ';charset=utf-8' });   // BOM: Excel reads Polish letters
    var url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
    if (toast) toast(tr('Pobrano plik ', 'Downloaded file ') + name + ' (' + Math.max(1, Math.round(bytes.length / 1024)) + ' KB)');
    return { name: name, bytes: bytes.length };
  }

  window.GPSHOST = { create: create, decodeFile: decodeFile, demoSamples: demoSamples };
  window.MINIRUNS = { check: runCheck, gzip: gzip, gunzip: gunzip, memory: runsMemory };
  window.MINIDL = { download: download };
})();
