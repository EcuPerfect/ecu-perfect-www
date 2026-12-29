/* ECU-Perfect – car data (Vehicle Data API) for Mini Apps: host side of ECUP.live / ECUP.logs / ECUP.ui.keepAwake|fullscreen.
   Used by run.html (real apps) and miniapp-test.html (simulator). The Mini App frame never gets a token, an address of LogPerfect,
   an ECU name or raw data: only values by SDK signal names (catalog https://apps.ecu-perfect.pl/sdk/v1/vda_signals_v1.json).
   Contract: 04_KNOWLEDGE\KONTRAKT_vehicle_data_api.md (LogPerfect), project: 04_KNOWLEDGE\PROJEKT_miniapp_sdk_vda.md.
   Sources: 'demo' (simulator; LogPerfect SIM once the service is live), 'log' (replay of a user's log), 'car' (stage 3, not yet). */
(function () {
  'use strict';
  /* Car data simulator (no network, no car): a simple drive cycle; every value can be forced, dropped or the connection lost.
     Shared by the Mini App test page and ecup-mock.js. */
  var VDASIM = (function () {
    var UNIT_RANGE = { 'rpm': [600, 7000], 'km/h': [0, 250], '%': [0, 100], '°C': [-20, 130], 'hPa': [0, 3500], 'kg/h': [0, 1000],
                       'bar': [0, 2500], 'mg/stroke': [0, 120], '°CA': [-30, 50], '-': [0.6, 1.4], 'µs': [0, 3000] };
    function range(sig) {
      if (sig.name === 'engine.coolant_temp') return [-20, 130];
      if (sig.name === 'fuel.temp') return [-20, 100];
      if (sig.name === 'ambient.pressure') return [800, 1100];
      if (/^exhaust\.temp/.test(sig.name)) return [0, 1100];
      if (/^engine\.torque/.test(sig.name)) return [-50, 800];
      return UNIT_RANGE[sig.unit] || [0, 100];
    }
    function create(catalog) {
      var byName = {}; (catalog || []).forEach(function (s) { byName[s.name] = s; });
      var forced = {}, dropped = {}, lostUntil = 0, t0 = Date.now(), timer = null, onState = null;
      function model(t) {   // one drive: 60 s cycle of pulls through the gears and cruising
        var c = (t / 1000) % 60, pull = c < 18, cruise = c >= 18 && c < 45;
        var pedal = pull ? 85 + 10 * Math.sin(t / 700) : cruise ? 25 + 5 * Math.sin(t / 2000) : 0;
        var speed = pull ? 20 + c * 6.5 : cruise ? 135 - (c - 18) * 0.5 : Math.max(0, 121 - (c - 45) * 8);
        var gear = speed < 20 ? 1 : speed < 40 ? 2 : speed < 65 ? 3 : speed < 95 ? 4 : speed < 125 ? 5 : 6;
        var rpm = Math.max(750, speed * [0, 120, 80, 58, 44, 36, 30][gear] + (pull ? 300 : 0));
        var warm = Math.min(1, t / 120000), load = 20 + pedal * 1.2;
        return { 'engine.rpm': rpm, 'vehicle.speed': speed, 'driver.accel_pedal': pedal, 'engine.coolant_temp': 40 + 50 * warm,
                 'ambient.pressure': 1013, 'engine.manifold_press': 350 + pedal * 19, 'engine.load_act': load, 'engine.load_set': load + 3,
                 'engine.maf': 15 + pedal * rpm / 900, 'engine.maf_set': 16 + pedal * rpm / 880, 'engine.lambda_act': pedal > 80 ? 0.86 : 1.0 + 0.02 * Math.sin(t / 300),
                 'engine.lambda_set': pedal > 80 ? 0.85 : 1.0, 'fuel.temp': 25 + 15 * warm, 'fuel.rail_press_set': 300 + pedal * 17,
                 'fuel.injection_start': -4 - pedal / 10, 'engine.air_mass_set': 200 + pedal * 9, 'ignition.knock_retard': pull && pedal > 90 ? 1.5 : 0,
                 'engine.boost_act': 1000 + pedal * 12, 'engine.boost_set': 1000 + pedal * 12.5, 'engine.torque': pedal * 3.8 - 10, 'engine.torque_req': pedal * 3.9 - 8,
                 'engine.torque_inner': pedal * 4.1, 'exhaust.temp': 250 + pedal * 6.5 * (0.6 + 0.4 * warm), 'exhaust.temp_pre_turbo': 260 + pedal * 6.8 * (0.6 + 0.4 * warm),
                 'exhaust.temp_post_turbo': 220 + pedal * 5.2, 'exhaust.temp_pre_cat': 240 + pedal * 6, 'exhaust.temp_pre_dpf': 230 + pedal * 5.6, 'exhaust.temp_post_cat': 200 + pedal * 5 };
      }
      function value(name, t, m) {
        if (dropped[name]) return null;
        if (name in forced) return forced[name];
        if (name in m) return Math.round(m[name] * 100) / 100;
        if (/^ignition\.angle_cyl\d$/.test(name)) return Math.round((25 - (m['driver.accel_pedal'] || 0) / 6 + Math.sin(t / 400 + name.length)) * 10) / 10;
        var r = range(byName[name] || { name: name }); return Math.round((r[0] + (r[1] - r[0]) * (0.5 + 0.3 * Math.sin(t / 3000))) * 100) / 100;
      }
      return {
        signal: function (n) { return byName[n] || null; },
        info: function (names) { var o = {}; names.forEach(function (n) { if (byName[n] && !dropped[n]) o[n] = { origin: 'model', loc: 'simulator', unit: byName[n].unit }; }); return o; },
        range: function (n) { return range(byName[n] || { name: n }); },
        available: function (names) { return names.filter(function (n) { return byName[n] && !dropped[n]; }); },
        force: function (n, v) { if (v === undefined || v === null || v === '') delete forced[n]; else forced[n] = Number(v); },
        drop: function (n, on) { if (on) dropped[n] = true; else delete dropped[n]; },
        lose: function (sec) { lostUntil = Date.now() + (sec || 5) * 1000; if (onState) onState('lost'); },
        isLost: function () { return Date.now() < lostUntil; },
        // calls send(t, flat values) every 1000/hz ms for the given names; state changes go to stateCb('demo'|'lost')
        start: function (names, hz, send, stateCb) {
          this.stop(); onState = stateCb; var was = false;
          timer = setInterval(function () {
            var t = Date.now() - t0, lost = Date.now() < lostUntil, m = model(t), v = {};
            if (lost) { if (!was) { was = true; var nul = {}; names.forEach(function (n) { nul[n] = null; }); send(t, nul); } return; }
            if (was) { was = false; if (stateCb) stateCb('demo'); }
            names.forEach(function (n) { v[n] = value(n, t, m); }); send(t, v);
          }, Math.max(50, Math.round(1000 / Math.min(20, Math.max(1, hz || 10)))));
        },
        stop: function () { if (timer) clearInterval(timer); timer = null; },
        // two sample logs for logs.list / logs.series / replay
        logs: function () {
          return [{ id: 'sim-log-1', name: 'Przykładowy log – przyspieszanie', vehicle: { id: 'sim-car', name: 'Auto testowe' }, date: '2026-12-20T10:00:00Z', duration_s: 60 },
                  { id: 'sim-log-2', name: 'Przykładowy log – trasa', vehicle: { id: 'sim-car', name: 'Auto testowe' }, date: '2026-12-21T15:30:00Z', duration_s: 120 }];
        },
        series: function (id, names, from, to, maxPoints) {
          var dur = id === 'sim-log-2' ? 120000 : 60000, a = Math.max(0, from || 0), b = Math.min(dur, to == null ? dur : to);
          var n = Math.max(2, Math.min(maxPoints || 1000, 5000, Math.round((b - a) / 100))), out = { t: [] };
          names.forEach(function (x) { var i = x.indexOf('.'), g = x.slice(0, i); (out[g] = out[g] || {})[x.slice(i + 1)] = []; });
          for (var k = 0; k < n; k++) {
            var t = a + (b - a) * k / (n - 1), m = model(t + (id === 'sim-log-2' ? 30000 : 0)); out.t.push(Math.round(t));
            names.forEach(function (x) { var i = x.indexOf('.'); out[x.slice(0, i)][x.slice(i + 1)].push(byName[x] ? value(x, t, m) : null); });
          }
          out.meta = {}; names.forEach(function (x) { out.meta[x] = { available: !!byName[x] && !dropped[x], unit: byName[x] ? byName[x].unit : null, origin: 'model', loc: 'simulator' }; });
          return out;
        }
      };
    }
    return { create: create };
  })();
  var CATALOG_URL = 'https://apps.ecu-perfect.pl/sdk/v1/vda_signals_v1.json';
  var catP = null;
  function catalog() {
    if (!catP) catP = fetch(CATALOG_URL).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (c) { return c.signals || []; }).catch(function () { catP = null; return null; });
    return catP;
  }
  function E(code, msg) { var e = new Error(msg || code); e.code = code; return e; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn) { var b = el('button', cls || '', text); b.type = 'button'; b.onclick = fn; return b; }
  function fmtT(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }

  /* opts: { mode: 'sim'|'server', tr(pl,en), lang(), push(msg) -> frame, bar (element above the frame), dialog(build) -> overlay,
             frame() -> iframe, guest, needLogin(), declared: { live:[...], logs:[...], max_hz },
             check(scope) -> Promise { signals, max_hz, logperfect } (consent + capability on the server; sim: declared),
             op(name, args) -> Promise data (LogPerfect /api/v1/op with the user's token; throws Error with .code), enabled (server VDA live) } */
  function create(o) {
    var tr = o.tr, sim = null, conn = null, subs = {}, subSeq = 0, last = {}, timers = {}, player = null, lock = null, gen = 0;
    function push(m) { try { o.push(m); } catch (e) { } }
    function state(st, reason, code) { if (conn) { conn.state = st; conn.reason = reason || null; } push({ ecup: 1, ev: 'state', s: { state: st, reason: reason || null, code: code || null } }); bar(); }
    var catOk = false;
    async function simInit() { if (!sim) { var c = await catalog(); catOk = !!(c && c.length); sim = VDASIM.create(c || []); } return sim; }
    async function guard(scope) {
      if (o.guest) o.needLogin();   // throws MINI_LOGIN_REQUIRED
      var c = await o.check(scope);
      if (o.mode === 'server' && !o.enabled && scope === 'logs_read')
        throw E('VDA_DISABLED', tr('odczyt logów z LogPerfect będzie dostępny wkrótce', 'reading LogPerfect logs will be available soon'));
      return c;
    }
    function declaredCheck(names, allowed, scope) {
      names.forEach(function (n) {
        if (typeof n !== 'string') throw E('MINI_BAD_ARGS', 'signal names are strings');
        if (catOk && !sim.signal(n)) throw E('VDA_SIGNAL_UNKNOWN', n);
        if (allowed.indexOf(n) < 0) throw E('VDA_SIGNAL_NOT_DECLARED', n + ' (manifest ' + scope + '.signals)');
      });
    }
    // ---- delivery: the source feeds the newest values; every subscription sends its names at its own rate
    function feed(t, flat, sampleT, mono) {   // mono = monotonic device clock (LPKIT >= 1.5.3 gives it; else now) – common axis with GPS
      var now = Date.now(), mo = mono != null ? mono : Math.round((performance.timeOrigin + performance.now()) * 10) / 10;
      Object.keys(flat).forEach(function (n) { last[n] = { v: flat[n], t: t, at: now, mono: mo, st: sampleT || t }; });
    }
    function value(n, hz) {
      var x = last[n]; if (!x || x.v == null) return { v: null, q: { sample_t: x ? x.st : null, age_ms: null, status: x ? 'unavailable' : 'unavailable' } };
      var age = Date.now() - x.at, stale = age > Math.max(3000 / Math.max(1, hz), 1000);
      if (conn && conn.state === 'lost') return { v: null, q: { sample_t: x.st, age_ms: age, status: 'error' } };
      return { v: stale ? null : x.v, q: { sample_t: x.st, age_ms: age, status: stale ? 'stale' : 'ok' } };
    }
    function deliver(id) {
      var s = subs[id]; if (!s || !conn) return;
      if (conn.state === 'connecting' || (player && player.paused && s.sent)) return;
      var v = {}, q = {}, t = 0, at = 0, mono = 0; s.names.forEach(function (n) { var x = value(n, s.hz); v[n] = x.v; q[n] = x.q; if (last[n]) { t = Math.max(t, last[n].t); at = Math.max(at, last[n].at); mono = Math.max(mono, last[n].mono || 0); } });
      s.sent = true;   // at = when the platform received the newest value (ms UTC): the common time axis with GPS samples
      push({ ecup: 1, ev: 'live', sub: id, t: t, at: at || Date.now(), mono_ms: mono || null, source: conn.source === 'car' ? 'live' : conn.source, v: v, q: s.quality ? q : undefined });
    }
    function lost(on, reason, code) {
      if (!conn) return;
      if (on) { Object.keys(last).forEach(function (n) { last[n].v = null; }); state('lost', reason, code); Object.keys(subs).forEach(function (id) { subs[id].sent = false; deliver(id); }); }
      else state(conn.source === 'log' ? 'replay' : conn.source === 'demo' ? 'demo' : 'live');
    }
    // ---- sources
    async function startDemo(names) {
      await simInit();
      sim.start(names, 20, function (t, flat) { feed(t, flat); }, function (st) {
        if (st === 'lost') lost(true, tr('utrata połączenia (symulacja)', 'connection lost (simulation)'), 'VDA_ECU_NO_ANSWER'); else lost(false);
      });
    }
    // car / Demo through the LogPerfect kit (decoding on the LogPerfect server; the kit opens the port – called right after the click)
    async function startKit(ch, names) {
      var K = await o.kit(), lang = o.lang() === 'en' ? 'en' : 'pl';
      var res = await K.vda.open({ source: ch.source, car: ch.car ? ch.car.car : null, iface: ch.car ? ch.car.iface : null, fuel: ch.car ? ch.car.fuel : null,
        signals: names, app: o.app || '',
        onValues: function (list) { (list || []).forEach(function (x) { feed(x.t, x.values || {}, null, x.mono_ms); }); },
        onState: function (s) {
          if (!conn || !conn.kit) return;
          if (s.state === 'lost') lost(true, s[lang] || s.code, s.code);
          else if (s.state === 'live' || s.state === 'demo') { if (conn.state !== s.state) { if (conn.state === 'lost') lost(false); else state(s.state); } }
          else if (s.state === 'stopped') { conn.kit = false; stop(); }
        } });
      conn.kit = true; conn.available = res.available || []; conn.info = res.info || {};
      if (conn.state === 'connecting') state('connecting');
    }
    async function loadReplay(log, names) {
      if (o.mode === 'sim') { await simInit(); var s = sim.series(log.id, names, 0, null, 5000), rows = [];
        s.t.forEach(function (t, i) { var v = {}; names.forEach(function (n) { var k = n.indexOf('.'); v[n] = s[n.slice(0, k)][n.slice(k + 1)][i]; }); rows.push({ t: t, v: v }); });
        return rows; }
      var open = await o.op('vda_open', { source: 'log', log: log.id, signals: names });
      conn.session = open.session; conn.available = open.available || []; conn.info = open.info || {};
      var out = [], off = 0;
      for (var page = 0; page < 200; page++) {   // whole log into memory (a 30-min log at 10 Hz is ~18 000 samples)
        var r = await o.op('vda_replay', { session: open.session, offset: off, limit: 2000 }), samples = (r && r.samples) || [];
        samples.forEach(function (x) { out.push({ t: x.t, v: x.values || {} }); });
        off += samples.length; if (samples.length < 2000) break;
      }
      return out;
    }
    function play(rows) {
      player = { rows: rows, i: 0, pos: 0, speed: 1, paused: false, dur: rows.length ? rows[rows.length - 1].t : 0, tick: null, at: Date.now() };
      player.tick = setInterval(function () {
        if (!player || player.paused) return;
        var now = Date.now(); player.pos += (now - player.at) * player.speed; player.at = now;
        while (player.i < player.rows.length && player.rows[player.i].t <= player.pos) { feed(player.rows[player.i].t, player.rows[player.i].v); player.i++; }
        if (player.pos >= player.dur) { player.paused = true; bar(); }
        barTick();
      }, 50);
    }
    function seek(ms) {
      if (!player) return; player.pos = Math.max(0, Math.min(player.dur, ms)); player.at = Date.now();
      player.i = 0; while (player.i < player.rows.length && player.rows[player.i].t <= player.pos) player.i++;
      if (player.i) feed(player.rows[player.i - 1].t, player.rows[player.i - 1].v);
      // the app hears connecting -> replay (values jump); the bar is not rebuilt, so dragging the slider keeps working
      push({ ecup: 1, ev: 'state', s: { state: 'connecting', reason: null, code: null } });
      setTimeout(function () { if (conn) push({ ecup: 1, ev: 'state', s: { state: 'replay', reason: null, code: null } }); }, 150); barTick();
    }
    // ---- platform bar above the app (Demo / replay / car) – the app cannot pretend it is live
    function bar() {
      var b = o.bar; if (!b) return; b.innerHTML = '';
      if (!conn) { b.classList.add('hidden'); return; }
      b.classList.remove('hidden');
      b.className = 'vdabar ' + (conn.state === 'lost' ? 'lost' : conn.source);
      var txt = conn.source === 'demo' ? (o.mode === 'sim' ? tr('SYMULATOR – dane nieprawdziwe', 'SIMULATOR – not real data') : tr('DEMO – dane symulowane', 'DEMO – simulated data'))
              : conn.source === 'log' ? tr('Odtwarzanie: ', 'Replay: ') + (conn.log && conn.log.name || '') : tr('Auto: ', 'Car: ') + (conn.vehicle && conn.vehicle.name || '');
      b.appendChild(el('b', '', txt));
      if (conn.state === 'lost') b.appendChild(el('span', '', ' · ' + tr('brak połączenia', 'no connection') + (conn.reason ? ' – ' + conn.reason : '')));
      if (conn.source === 'log' && player) {
        b.appendChild(el('span', 'vt', fmtT(player.pos) + ' / ' + fmtT(player.dur)));
        b.appendChild(btn(player.paused ? '▶' : '⏸', 'small', function () { player.paused = !player.paused; player.at = Date.now(); if (!player.paused && player.pos >= player.dur) seek(0); bar(); }));
        [0.5, 1, 2, 4].forEach(function (x) { var k = btn(x + '×', 'small' + (player.speed === x ? '' : ' ghost'), function () { player.speed = x; bar(); }); b.appendChild(k); });
        var r = el('input'); r.type = 'range'; r.min = 0; r.max = Math.max(1, Math.round(player.dur)); r.value = Math.round(player.pos); r.style.flex = '1';
        r.oninput = function () { seek(+r.value); }; r.onpointerdown = function () { r.dataset.drag = '1'; }; r.onpointerup = function () { delete r.dataset.drag; };
        r.className = 'vpos'; b.appendChild(r);
      }
      if (fsNeeded) b.appendChild(btn(tr('Pełny ekran', 'Full screen'), 'small', function () { fsNeeded = false; fullscreenNow(); bar(); }));
      b.appendChild(btn(tr('Rozłącz', 'Disconnect'), 'small ghost', function () { stop(); }));
    }
    // during replay only the time and the slider move (the bar is not rebuilt 20 times a second)
    function barTick() {
      var b = o.bar; if (!b || !player) return;
      var t = b.querySelector('.vt'), r = b.querySelector('.vpos');
      if (t) t.textContent = fmtT(player.pos) + ' / ' + fmtT(player.dur);
      if (r && !r.dataset.drag) r.value = Math.round(player.pos);
    }
    function stop(silent) {
      gen++; Object.keys(timers).forEach(function (k) { clearInterval(timers[k]); }); timers = {}; subs = {}; last = {};
      if (sim) sim.stop(); if (player) { clearInterval(player.tick); player = null; }
      if (conn && conn.kit && window.LPKIT) { conn.kit = false; try { LPKIT.vda.close(); } catch (e) { } }
      if (conn && conn.session && o.mode === 'server') o.op('vda_close', { session: conn.session }).catch(function () { });
      var had = !!conn; conn = null; wantAwake = false; release();
      if (had && !silent) push({ ecup: 1, ev: 'state', s: { state: 'stopped', reason: null, code: null } });
      bar();
    }
    // ---- screen
    var fsNeeded = false;
    function fullscreenNow() { var f = o.frame && o.frame(); var t = f || document.documentElement; return t.requestFullscreen ? t.requestFullscreen() : Promise.reject(new Error('no fullscreen')); }
    async function release() { if (lock) { try { await lock.release(); } catch (e) { } lock = null; } }
    // the browser drops the wake lock when the tab is hidden: take it again when the tab comes back
    document.addEventListener('visibilitychange', async function () {
      if (document.visibilityState === 'visible' && wantAwake && (!lock || lock.released)) { try { lock = await navigator.wakeLock.request('screen'); } catch (e) { } }
    });
    var wantAwake = false;
    // ---- connect dialog (platform UI)
    function choose(c) {
      return new Promise(function (resolve) {
        var done = false; function fin(v, close) { if (done) return; done = true; close(); resolve(v); }
        o.dialog(function (b, close) {
          b.appendChild(el('b', '', tr('Skąd aplikacja ma brać dane auta?', 'Where should the app get car data from?')));
          var noLp = o.mode === 'server' && !c.logperfect, liveOk = o.mode === 'server' && o.enabled && c.logperfect && o.kit;
          var carBox = el('div', 'vlist'); b.appendChild(carBox);
          if (!liveOk) {
            var carBtn = btn(tr('Auto (połączenie z autem)', 'Car (connection to the car)'), '', function () { }); carBtn.disabled = true; carBox.appendChild(carBtn);
            carBox.appendChild(el('div', 'muted', noLp ? tr('Dane na żywo z auta wymagają dostępu do LogPerfect (Panel → LogPerfect).', 'Live data from the car needs access to LogPerfect (Panel → LogPerfect).')
                                                   : o.mode === 'sim' ? tr('Na stronie testu połączenia z autem nie ma – użyj symulatora.', 'The test page has no car connection – use the simulator.')
                                                   : tr('Połączenie z autem jest chwilowo niedostępne.', 'The car connection is not available at the moment.')));
          } else {
            carBox.appendChild(el('div', 'muted', tr('Auto (dane na żywo, komputer z Chrome/Edge):', 'Car (live data, computer with Chrome/Edge):')));
            var cl = el('div'); carBox.appendChild(cl); cl.textContent = '…';
            var fill = function () {
              o.kit().then(function (K) { return K.vda.cars({ vehicle: c.vehicle || null }); }).then(function (cars) {
                cl.textContent = '';
                cars.forEach(function (car) {
                  var bt = btn(car.name + (car.ecu ? ' · ' + car.ecu : '') + (car.ready ? '' : ' – ' + tr('brak sterownika/interfejsu', 'no ECU/interface')), 'ghost', function () { fin({ source: 'car', car: car }, close); });
                  bt.disabled = !car.ready; cl.appendChild(bt);
                });
                if (!cars.some(function (x) { return x.ready; })) cl.appendChild(el('div', 'muted', tr('Brak auta z profilem LogPerfect (sterownik + interfejs).', 'No car with a LogPerfect profile (ECU + interface).')));
                cl.appendChild(btn(tr('Nowe auto w LogPerfect…', 'New car in LogPerfect…'), 'ghost', function () {
                  // with the app's vehicle (connect({vehicle})) the new LogPerfect car is filled from it and linked to it (kit 1.5.1);
                  // the vehicle data is read by the host page for the platform window only – the Mini App does not get it
                  Promise.all([o.kit(), c.vehicle && o.vehicleData ? o.vehicleData(c.vehicle).catch(function () { return null; }) : null])
                    .then(function (x) { var f = { lang: o.lang() }; if (x[1]) f.vehicle = x[1]; return x[0].carForm(f); })
                    .then(function (r) { if (r) { cl.textContent = '…'; fill(); } })
                    .catch(function (e) { cl.appendChild(el('div', 'muted', String(e.message || e))); });
                }));
              }).catch(function (e) { cl.textContent = tr('Nie udało się pobrać aut LogPerfect: ', 'Could not load LogPerfect cars: ') + (e.message || e); });
            };
            fill();
          }
          var list = el('div', 'vlist'); b.appendChild(list);
          list.appendChild(btn(o.mode === 'sim' ? tr('Symulator jazdy', 'Driving simulator') : tr('Demo (dane symulowane)', 'Demo (simulated data)'), '', function () { fin({ source: 'demo' }, close); }));
          var logBox = el('div'); b.appendChild(logBox);
          if (c.logs === false || noLp || (o.mode === 'server' && !o.enabled)) {
            logBox.appendChild(el('div', 'muted', c.logs === false ? tr('Odtworzenie logu: aplikacja nie ma uprawnienia do logów.', 'Log replay: the app has no permission for logs.')
                                                  : noLp ? tr('Odtworzenie logu wymaga dostępu do LogPerfect.', 'Log replay needs access to LogPerfect.')
                                                  : tr('Odtworzenie logu będzie dostępne wkrótce.', 'Log replay will be available soon.')));
          } else {
            logBox.appendChild(el('div', 'muted', tr('Albo odtwórz zapisany log:', 'Or replay a saved log:')));
            var ll = el('div', 'vlist'); logBox.appendChild(ll); ll.textContent = '…';
            listLogs({ limit: 20 }).then(function (logs) {
              ll.textContent = ''; if (!logs.length) ll.appendChild(el('div', 'muted', tr('Brak logów.', 'No logs.')));
              logs.forEach(function (l) { ll.appendChild(btn(l.name + ' · ' + (l.date || '').slice(0, 10) + ' · ' + fmtT((l.duration_s || 0) * 1000), 'ghost', function () { fin({ source: 'log', log: l }, close); })); });
            }).catch(function (e) { ll.textContent = String(e.message || e); });
          }
          var row = el('div', 'row'); row.appendChild(btn(tr('Anuluj', 'Cancel'), 'ghost', function () { fin(null, close); })); b.appendChild(row);
        });
      });
    }
    function infoOf(names) {
      var o = {}; (names || []).forEach(function (n) { var x = (conn && conn.info && conn.info[n]) || {}; o[n] = { origin: x.origin || null, loc: x.loc || null, unit: x.unit || null }; });
      return o;
    }
    async function listLogs(a) {
      if (o.mode === 'sim') { await simInit(); return sim.logs().map(function (l) { return Object.assign({ signals: sim.available(o.declared.logs || []) }, l); }); }
      var r = await o.op('vda_logs', { vehicle: a.vehicle || null, limit: Math.min(Math.max(parseInt(a.limit, 10) || 20, 1), 50), before: a.before || null });
      return (r && r.logs) || r || [];
    }
    var C = {
      'live.connect': async function (a) {
        var c = await guard('vehicle_live'); await simInit();
        var hasLogs = (o.declared.perms || []).indexOf('logs_read') >= 0;
        var veh = typeof a.vehicle === 'string' && /^[0-9a-f-]{36}$/i.test(a.vehicle) ? a.vehicle : null;
        var ch = await choose({ logperfect: c.logperfect, logs: hasLogs, vehicle: veh }); if (!ch) return null;
        stop(true); var my = ++gen;
        conn = { source: ch.source, log: ch.log || null, vehicle: ch.log ? ch.log.vehicle || null : (o.mode === 'sim' ? { id: 'sim-car', name: tr('Auto testowe', 'Test car') } : null),
                 state: 'connecting', allowed: c.signals, maxHz: c.max_hz || 10, logsAllowed: ch.source === 'log' ? (await guard('logs_read')).signals : [] };
        state('connecting');
        var useKit = o.mode === 'server' && o.enabled && o.kit && (ch.source === 'car' || ch.source === 'demo');
        if (ch.source === 'car') conn.vehicle = { id: ch.car.vehicle_id || null, name: ch.car.name };
        if (useKit) {
          try { await startKit(ch, c.signals); }
          catch (e) {
            if (ch.source === 'car' || e.code === 'VDA_BUSY') { stop(true); throw e; }
            useKit = false;   // LogPerfect Demo not reachable: the portal simulator instead
          }
          if (useKit) { if (my !== gen) return null; }
        }
        if (!useKit && ch.source === 'demo') { conn.available = sim.available(c.signals); conn.info = sim.info(conn.available); await startDemo(c.signals); if (my === gen) state('demo'); }
        else if (ch.source === 'log') {
          var names = c.signals.filter(function (n) { return conn.logsAllowed.indexOf(n) >= 0 || o.mode === 'sim'; });
          var rows = await loadReplay(ch.log, names); if (my !== gen) return null;
          if (o.mode === 'sim') { conn.available = sim.available(names); conn.info = sim.info(conn.available); }
          play(rows); state('replay');
        }
        return { source: conn.source, vehicle: conn.vehicle, log: conn.log ? { id: conn.log.id, name: conn.log.name, date: conn.log.date, duration_s: conn.log.duration_s } : null,
                 info: infoOf(conn.available) };
      },
      // names, or with {details: true} {name: {origin: sensor|model, loc, unit}} (where and how the value is measured in this car)
      'live.available': async function (a) { if (!conn) throw E('VDA_NOT_CONNECTED'); return a.details ? infoOf(conn.available) : (conn.available || []).slice(); },
      'live.subscribe': async function (a) {
        if (!conn) throw E('VDA_NOT_CONNECTED');
        var names = Array.isArray(a.signals) ? a.signals : []; if (!names.length) throw E('MINI_BAD_ARGS', 'signals');
        declaredCheck(names, conn.allowed, 'vehicle_live');
        var total = {}; Object.keys(subs).forEach(function (k) { subs[k].names.forEach(function (n) { total[n] = 1; }); }); names.forEach(function (n) { total[n] = 1; });
        if (Object.keys(total).length > 8) throw E('VDA_LIMIT', tr('najwyżej 8 sygnałów w sesji (jest ' + Object.keys(total).length + ')', 'at most 8 signals per session (' + Object.keys(total).length + ')'));
        var hz = Math.min(conn.maxHz, 20, Math.max(1, +a.hz || conn.maxHz));
        if (+a.hz > conn.maxHz) throw E('VDA_LIMIT', 'hz ' + a.hz + ' > max_hz ' + conn.maxHz);
        var id = 's' + (++subSeq); subs[id] = { names: names.slice(), hz: hz, quality: !!a.quality, sent: false };
        timers[id] = setInterval(function () { deliver(id); }, Math.round(1000 / hz));
        return { id: id, signals: names.slice() };
      },
      'live.unsubscribe': async function (a) { if (timers[a.id]) clearInterval(timers[a.id]); delete timers[a.id]; delete subs[a.id]; return true; },
      'live.disconnect': async function () { stop(true); return true; },
      'logs.list': async function (a) { await guard('logs_read'); return listLogs(a); },
      'logs.series': async function (a) {
        var c = await guard('logs_read'); await simInit();
        var names = Array.isArray(a.signals) ? a.signals : []; declaredCheck(names, c.signals, 'logs_read');
        var mp = Math.min(Math.max(parseInt(a.max_points, 10) || 1000, 2), 5000);
        if (+a.max_points > 5000) throw E('VDA_LIMIT', 'max_points ' + a.max_points + ' > 5000');
        if (o.mode === 'sim') { if (!/^sim-log-[12]$/.test(a.id || '')) throw E('VDA_LOG_NOT_FOUND'); return sim.series(a.id, names, a.from, a.to, mp); }
        var r = await o.op('vda_series', { log: a.id, signals: names, from: a.from, to: a.to, max_points: mp });
        return r;
      },
      'ui.keepAwake': async function (a) {
        wantAwake = a.on !== false;
        if (!wantAwake) { await release(); return false; }
        try { lock = await navigator.wakeLock.request('screen'); return true; } catch (e) { return false; }
      },
      'ui.fullscreen': async function () {
        try { await fullscreenNow(); return true; } catch (e) { fsNeeded = true; if (!conn) { o.toast && o.toast(tr('Kliknij „Pełny ekran” w pasku.', 'Click "Full screen" in the bar.')); } bar(); return false; }
      }
    };
    return { commands: C, stop: stop, sim: function () { return sim; }, simInit: simInit, catalog: catalog, connected: function () { return conn; } };
  }
  window.VDAHOST = { create: create, catalog: catalog, sim: VDASIM };
})();
