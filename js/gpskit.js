/* gpskit - one GPS source for ECU-Perfect pages and apps (DynoPerfect first; later TrackPerfect, Launcher, Mini Apps).
   Owner: chat 40 (DynoPerfect). Source: 02_APPS\dynoperfect\shared\gpskit\js\gpskit.js - copies elsewhere are made by
   build scripts, never edited by hand. API: shared\gpskit\README.md. Protocols: 04_KNOWLEDGE\WIEDZA_dragy_protokoly.md.
   Everything is in ONE global object: window.GPSKIT (works in browsers and in node for the tests: module.exports).
   Rules: every sample is passed on - no smoothing, no thinning, no dropping of no-fix samples (field fix says it);
   speed is always km/h (Doppler speed of the receiver, never computed from positions). */
(function (root) {
"use strict";
const VERSION = "1.1.0";
// DRG69 (text Dragy): the value after "@" is the receiver speed. Unit not confirmed by a drive yet (2026-12-29: a hand
// movement test points to km/h) - this factor turns it into km/h; change only here (and in the Java twin + server).
const DRG69_KMH_PER_UNIT = 1;

// ------------------------------------------------------------------------------------------------ sample
// {t_utc_ms, t_ses_ms, lat, lon, speed (km/h), heading (deg), alt (m), acc (m, horizontal), speed_acc (km/h), hdop,
//  sats, fix (0 none, 2 2D, 3 3D), hz, source, raw, mono_ms}   + t_gnss (s, UBX only: time of week + week wraps,
//  like the measurement file). mono_ms (1.1.0) = monotonic device clock at receipt (web: performance.timeOrigin +
//  performance.now()) - the common time axis with the car data (LPKIT anchors); the offset mono_ms - t_utc_ms is
//  worked out by the consumer, not here. Unknown values are null.
function sample(o){
  return {t_utc_ms: num(o.t_utc_ms), t_ses_ms: num(o.t_ses_ms), lat: num(o.lat), lon: num(o.lon), speed: num(o.speed),
    heading: num(o.heading), alt: num(o.alt), acc: num(o.acc), speed_acc: num(o.speed_acc), hdop: num(o.hdop),
    sats: o.sats == null ? null : o.sats | 0, fix: o.fix | 0, hz: num(o.hz), source: o.source || "?", raw: o.raw == null ? null : o.raw,
    mono_ms: num(o.mono_ms), t_gnss: o.t_gnss == null ? undefined : o.t_gnss};
}
function num(x){ return x == null || x === "" || !isFinite(x) ? null : +x; }
const now = () => (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
const mono = () => (typeof performance !== "undefined" && performance.now) ? (performance.timeOrigin || 0) + performance.now() : Date.now();
// Dragy format by content (1.1.0; before: by the first byte - a first notification starting in the middle of a DRG69
// line chose UBX and gave no samples): B5 62 = UBX, "@," or "$G" = DRG69 text; data without these marks is skipped
// (text marks count only when the whole piece is printable text - a UBX piece may hold the bytes of "@," by chance)
function sniff(b){ const text = b.every(x => (x >= 0x20 && x < 0x7F) || x === 13 || x === 10);
  for (let i = 0; i + 1 < b.length; i++){ const x = b[i], y = b[i + 1];
    if (x === 0xB5 && y === 0x62) return "ubx"; if (text && ((x === 0x40 && y === 0x2C) || (x === 0x24 && y === 0x47))) return "drg69"; } return null; }
// sample rate from the receiver times (median of the last 20 steps)
function rate(){ const d = []; let last = null;
  return t => { if (t == null) return null; if (last != null && t > last){ d.push(t - last); if (d.length > 20) d.shift(); } last = t;
    if (!d.length) return null; const s = d.slice().sort((a, b) => a - b), m = s[s.length >> 1]; return m > 0 ? Math.round(10000 / m) / 10 : null; }; }
const deg = (v, hm) => { const d = parseFloat(v); if (!isFinite(d)) return null; const g = Math.floor(d / 100), o = g + (d - g * 100) / 60;
  return hm === "S" || hm === "W" ? -o : o; };
const tod = s => (+s.slice(0, 2)) * 3600000 + (+s.slice(2, 4)) * 60000 + Math.round(parseFloat(s.slice(4)) * 1000);
// time of day (UTC) + a reference time -> full UTC ms (the day closest to the reference, so midnight is no problem)
function dayOf(todMs, refMs){ const d0 = Math.floor(refMs / 86400000) * 86400000; let t = d0 + todMs;
  if (t - refMs > 43200000) t -= 86400000; else if (refMs - t > 43200000) t += 86400000; return t; }
function toBytes(x){ return typeof x === "string" ? new TextEncoder().encode(x) : x; }
function toText(x){ return typeof x === "string" ? x : new TextDecoder().decode(x); }

// ------------------------------------------------------------------------------------------------ parsers
// parser(kind, opts) -> {kind, feed(bytes|string), stats}; kind: "ubx" | "drg69" | "nmea" | "dragy" (= ubx or drg69,
// decided by the first data). opts: onSample(s), onLine(line) (text lines, for diagnostics), clock() (ms, monotonic;
// default performance.now), t0 (session start on that clock), refTime() (UTC ms used for the date of DRG69 lines;
// default Date.now), source (label in the samples).
function parser(kind, opts){
  opts = opts || {};
  const clock = opts.clock || now, t0 = opts.t0 != null ? opts.t0 : clock(), ref = opts.refTime || (() => Date.now());
  const st = {kind, chunks: 0, bytes: 0, skipped: 0, samples: 0, nofix: 0, bad: 0, ubx: {}, pvt: 0, lines: 0, vtg: null, rmc: 0, gga: 0};
  const hz = rate();
  const monoClock = opts.mono || mono;
  const out = o => { o.t_ses_ms = clock() - t0; o.mono_ms = monoClock(); o.hz = hz(o.t_utc_ms != null ? o.t_utc_ms : o.t_gnss != null ? o.t_gnss * 1000 : null);
    const s = sample(o); st.samples++; if (s.fix < 2) st.nofix++; if (opts.onSample) opts.onSample(s); return s; };
  let impl = null;
  const P = {kind, stats: st,
    feed(x){ st.chunks++; st.bytes += x.length;
      if (!impl){ let k = kind;
        if (k === "dragy"){ k = sniff(toBytes(x)); if (!k){ st.skipped = (st.skipped || 0) + 1; return; } }
        P.kind = st.kind = k; impl = k === "ubx" ? ubxImpl(st, out) : k === "drg69" ? drg69Impl(st, out, opts, ref) : nmeaImpl(st, out, opts); }
      impl(x); }};
  return P;
}
// u-blox UBX: NAV-PVT (class 01 id 07, 92 bytes payload) -> sample; other messages counted in stats.ubx
function ubxImpl(st, out){
  let buf = new Uint8Array(0), week = 0, lastTow = null;
  return x => {
    const c = toBytes(x), b = new Uint8Array(buf.length + c.length); b.set(buf); b.set(c, buf.length);
    let i = 0;
    while (true){
      while (i + 1 < b.length && !(b[i] === 0xB5 && b[i + 1] === 0x62)) i++;
      if (i + 6 > b.length) break;
      const len = b[i + 4] | (b[i + 5] << 8), tot = 8 + len;
      if (tot > 1024){ i += 2; continue; }
      if (i + tot > b.length) break;
      let ca = 0, cb = 0; for (let k = i + 2; k < i + tot - 2; k++){ ca = (ca + b[k]) & 255; cb = (cb + ca) & 255; }
      if (ca !== b[i + tot - 2] || cb !== b[i + tot - 1]){ st.bad++; i += 2; continue; }
      const key = b[i + 2].toString(16).padStart(2, "0") + "-" + b[i + 3].toString(16).padStart(2, "0") + "/" + len;
      st.ubx[key] = (st.ubx[key] || 0) + 1;
      if (b[i + 2] === 1 && b[i + 3] === 7 && len === 92){ st.pvt++;
        const f = b.slice(i, i + tot), d = new DataView(f.buffer, f.byteOffset + 6, 92), tow = d.getUint32(0, true);
        if (lastTow !== null && tow < lastTow - 3600000) week += 604800;
        lastTow = tow;
        const yr = d.getUint16(4, true), valid = d.getUint8(11);
        const utc = (valid & 3) === 3 && yr >= 2000 ? Date.UTC(yr, d.getUint8(6) - 1, d.getUint8(7), d.getUint8(8), d.getUint8(9), d.getUint8(10)) + Math.round(d.getInt32(16, true) / 1e6) : null;
        const fixT = d.getUint8(20);
        out({t_utc_ms: utc, t_gnss: tow / 1000 + week, lat: d.getInt32(28, true) * 1e-7, lon: d.getInt32(24, true) * 1e-7,
          speed: Math.max(0, d.getInt32(60, true)) / 1000 * 3.6, heading: d.getInt32(64, true) * 1e-5, alt: d.getInt32(36, true) / 1000,
          acc: d.getUint32(40, true) / 1000, speed_acc: d.getUint32(68, true) / 1000 * 3.6, hdop: null, sats: d.getUint8(23),
          fix: fixT, source: "dragy-ubx", raw: f});
      }
      i += tot;
    }
    buf = b.slice(Math.min(i, b.length)); if (buf.length > 8192) buf = buf.slice(-8192);
  };
}
// Dragy DRG69 text: "@,<speed>,<hhmmss.ss>,<lat ddmm.mmmmm>,<lon dddmm.mmmmm>,<quality>,<sats>,<hdop>,<alt>,<N/S>,<E/W>,<course>,"
// plus "@,<v>,$GNVTG,…" now and then (kept in stats.vtg, km/h) and plain "$GPGSV/$GLGSV" (ignored)
function drg69Impl(st, out, opts, ref){
  let buf = "";
  const line = l => {
    st.lines++; if (opts.onLine) opts.onLine(l);
    const m = /^@,([^,]*),(.*)$/.exec(l); if (!m) return;
    const body = m[2], f = body.split(",");
    if (body[0] === "$"){ if (/^\$..VTG/.test(body)){ const k = f.indexOf("K"); st.vtg = k > 0 ? parseFloat(f[k - 1]) : null; } return; }
    if (f.length < 7 || !/^\d{6}/.test(f[0])){ st.bad++; return; }
    const q = parseInt(f[3]) || 0, sv = parseInt(f[4]) || 0, val = parseFloat(m[1]);
    const lat = deg(f[1], f[7]), lon = deg(f[2], f[8]), ok = q >= 1 && sv > 0 && isFinite(val) && lat != null && lon != null;
    out({t_utc_ms: dayOf(tod(f[0]), ref()), lat, lon, speed: isFinite(val) ? Math.max(0, val * DRG69_KMH_PER_UNIT) : null,
      heading: f.length > 9 && f[9] !== "" ? parseFloat(f[9]) : null, alt: f[6] !== "" ? parseFloat(f[6]) : null, acc: null,
      speed_acc: null, hdop: f[5] !== "" ? parseFloat(f[5]) : null, sats: sv, fix: ok ? 3 : 0, source: "dragy-drg69", raw: l});
  };
  return x => { buf += toText(x); let i;
    while ((i = buf.indexOf("\n")) >= 0){ const l = buf.slice(0, i).replace(/\r$/, ""); buf = buf.slice(i + 1); if (l) line(l); }
    if (buf.length > 2048) buf = buf.slice(-512); };
}
// NMEA 0183 (any GPS on a serial port): one sample = RMC (+ GGA of the same time); checksum required
function nmeaFields(l){ const m = /^\$([^*$]+)\*([0-9A-Fa-f]{2})$/.exec(l); if (!m) return null;
  let x = 0; for (const ch of m[1]) x ^= ch.charCodeAt(0); return x === parseInt(m[2], 16) ? m[1].split(",") : null; }
function nmeaImpl(st, out, opts){
  let buf = "", rmc = null, gga = null;
  const emit = (r, g) => { const f = r.f; if (!f[1] || !f[9]) return;
    const t = Date.UTC(2000 + +f[9].slice(4, 6), +f[9].slice(2, 4) - 1, +f[9].slice(0, 2)) + tod(f[1]);
    out({t_utc_ms: t, lat: deg(f[3], f[4]), lon: deg(f[5], f[6]), speed: (parseFloat(f[7]) || 0) * 1.852,
      heading: f[8] !== "" ? parseFloat(f[8]) : null, alt: g ? parseFloat(g.f[9]) : null, acc: null, speed_acc: null,
      hdop: g ? parseFloat(g.f[8]) : null, sats: g ? +g.f[7] || 0 : null, fix: f[2] === "A" ? 3 : 0, source: "nmea", raw: r.line + (g ? "\n" + g.line : "")}); };
  const line = l => {
    st.lines++; if (opts.onLine) opts.onLine(l);
    const f = nmeaFields(l); if (!f){ if (l[0] === "$") st.bad++; return; } const typ = f[0].slice(2);
    if (typ === "GGA"){ st.gga++; gga = {f, line: l}; if (rmc && rmc.f[1] === f[1]){ emit(rmc, gga); rmc = null; } return; }
    if (typ !== "RMC") return;
    st.rmc++;
    if (rmc) emit(rmc, gga && gga.f[1] === rmc.f[1] ? gga : null);       // previous RMC without its GGA
    rmc = {f, line: l};
    if (gga && gga.f[1] === f[1]){ emit(rmc, gga); rmc = null; }          // GGA came first
  };
  return x => { buf += toText(x); let i;
    while ((i = buf.indexOf("\n")) >= 0){ const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) line(l); }
    if (buf.length > 4096) buf = ""; };
}

// ------------------------------------------------------------------------------------------------ sources (browser)
// Dragy over Bluetooth LE (Web Bluetooth or the app's replacement with the same interface). Protocol after the
// open-source project DragyDash (github.com/jremick/dragy-dash): service FD00, FD03 challenge/response, FD02 stream,
// FD04 status (byte 1 = battery %). Not officially published by Dragy.
const dragy = {
  SERVICE: 0xfd00, STREAM: 0xfd02, CFG: 0xfd03, STATUS: 0xfd04,
  requestOptions(){ return {filters: [{namePrefix: "DRG"}, {namePrefix: "dragy"}, {namePrefix: "Dragy"}, {services: [0xfd00]}], optionalServices: [0xfd00, 0x180a]}; },
  // connects GATT, starts the stream and answers the challenge. opts: onData(Uint8Array), onBattery(%), log(text)
  async gatt(dev, opts){
    const log = opts.log || (() => {}), hex = u => Array.from(u, x => x.toString(16).padStart(2, "0")).join(" ");
    const tok = dev._gkTok = (dev._gkTok || 0) + 1;            // reconnect: listeners of an earlier connection stay silent
    const srv = await dev.gatt.connect(), svc = await srv.getPrimaryService(dragy.SERVICE);
    const st = await svc.getCharacteristic(dragy.STREAM);
    try { const chs = await svc.getCharacteristics(); log("dragy " + (dev.name || "?") + " characteristics: " + chs.map(c => String(c.uuid).slice(4, 8)).join(" ")); } catch(e){}
    st.addEventListener("characteristicvaluechanged", e => { if (dev._gkTok !== tok) return; const v = e.target.value; opts.onData(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); });
    await st.startNotifications();
    try { const s4 = await svc.getCharacteristic(dragy.STATUS);
      s4.addEventListener("characteristicvaluechanged", e => { if (dev._gkTok !== tok) return; const v = e.target.value; if (v.byteLength >= 2 && v.getUint8(1) <= 100 && opts.onBattery) opts.onBattery(v.getUint8(1)); });
      await s4.startNotifications(); } catch(e){}
    const cfg = await svc.getCharacteristic(dragy.CFG), ch = await cfg.readValue();
    const a = ch.getUint8(0), b = ch.getUint8(1), resp = new Uint8Array([a, b, a ^ b, a & b]);
    log("dragy handshake: read " + hex(new Uint8Array(ch.buffer, ch.byteOffset, ch.byteLength)) + " -> write " + hex(resp));
    if (cfg.writeValueWithResponse) await cfg.writeValueWithResponse(resp); else await cfg.writeValue(resp);
    return {disconnect(){ if (dev._gkTok === tok) dev._gkTok++; try { if (dev.gatt.connected) dev.gatt.disconnect(); } catch(e){} }};
  }
};
// serial port (Web Serial: COM / USB / Bluetooth SPP), 8N1 -> onText(chunk). -> {close()} or null when it can't open
async function serialOpen(port, baud, onText, onError){
  try { await port.open({baudRate: baud, dataBits: 8, parity: "none", stopBits: 1, bufferSize: 16384}); } catch(e){ return null; }
  let want = true; const reader = port.readable.getReader(), dec = new TextDecoder();
  const loop = (async () => { try { while (want){ const {value, done} = await reader.read(); if (done) break; if (value) onText(dec.decode(value, {stream: true})); } }
    catch(e){ if (want && onError) onError(e); } finally { try { reader.releaseLock(); } catch(e){} } })();
  return {async close(){ want = false; try { await reader.cancel(); } catch(e){} try { await loop; } catch(e){} try { await port.close(); } catch(e){} }};
}
// GPS of the phone / computer (navigator.geolocation; usually 1 Hz - too slow for timing, the app should warn by hz)
function phone(opts){
  const clock = opts.clock || now, t0 = opts.t0 != null ? opts.t0 : clock(), hz = rate();
  if (!(typeof navigator !== "undefined" && navigator.geolocation)){ if (opts.onError) opts.onError(Object.assign(new Error("no geolocation"), {code: "NO_GEO"})); return {stop(){}}; }
  const id = navigator.geolocation.watchPosition(p => { const c = p.coords;
    const s = sample({t_utc_ms: p.timestamp, t_ses_ms: clock() - t0, lat: c.latitude, lon: c.longitude, speed: c.speed == null ? null : c.speed * 3.6,
      heading: c.heading, alt: c.altitude, acc: c.accuracy, speed_acc: null, hdop: null, sats: null, fix: 3, hz: hz(p.timestamp), source: "phone", raw: null, mono_ms: mono()});
    if (opts.onSample) opts.onSample(s); },
    e => { if (opts.onError) opts.onError(Object.assign(new Error(e.message), {code: e.code === 1 ? "GEO_DENIED" : e.code === 2 ? "GEO_UNAVAILABLE" : e.code === 3 ? "GEO_TIMEOUT" : "GEO_ERROR"})); },
    {enableHighAccuracy: true, maximumAge: 0, timeout: 30000});
  return {stop(){ navigator.geolocation.clearWatch(id); }};
}
// replay of recorded samples (demo / tests / "test page" of Mini Apps) with their own timing; rate 2 = twice as fast
function replay(samples, opts){
  const clock = opts.clock || now, t0 = clock(), r = opts.rate || 1, list = samples.filter(s => s.t_utc_ms != null);
  let i = 0, timer = null, stopped = false, done;
  const fin = new Promise(res => { done = res; });
  const tick = () => { if (stopped) return; const el = (clock() - t0) * r, base = list[0].t_utc_ms;
    while (i < list.length && list[i].t_utc_ms - base <= el){ const s = Object.assign({}, list[i], {t_ses_ms: clock() - t0, mono_ms: mono(), source: "replay:" + list[i].source}); i++; if (opts.onSample) opts.onSample(s); }
    if (i >= list.length){ done(true); return; } timer = setTimeout(tick, 20); };
  if (list.length) tick(); else done(true);
  return {stop(){ stopped = true; clearTimeout(timer); done(false); }, done: fin};
}
// decode a whole recording (file / test fixture): kind as in parser(), data = bytes or text -> samples
function decodeAll(kind, data, opts){ const res = []; const p = parser(kind, Object.assign({mono: () => 0}, opts, {onSample: s => res.push(s), clock: () => 0, t0: 0}));
  p.feed(data); return {samples: res, stats: p.stats, kind: p.kind}; }

const GPSKIT = {VERSION, DRG69_KMH_PER_UNIT, parser, decodeAll, sample, dragy, serialOpen, phone, replay, _nmeaFields: nmeaFields, _dayOf: dayOf};
if (typeof module !== "undefined" && module.exports) module.exports = GPSKIT;
if (root) root.GPSKIT = GPSKIT;
})(typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : null);
