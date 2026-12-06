// PRODUCTION version of apps-config.js (used by build_portal.bat instead of the local test one).
// ECU-Perfect applications shown as tiles in the panel (panel.html).
// url  = address of the application (it gets the login session in the address: #access_token=...&refresh_token=...)
// api  = address of the application's account API (number of the user's data, deletion with the account);
//        empty = the application keeps no user data.
// meta = public version address of the application (shown only to administrators under the tile; optional).
// downloads service (panel card "Pobieranie" and the administrator upload): files live on the VPS, rules and the log in Supabase
window.ECUP_DL = { api: 'https://downloads.ecu-perfect.pl' };
window.ECUP_APPS = [
  {
    id: 'gearbox',
    name: { pl: 'Edytor skrzyń biegów', en: 'Gearbox editor' },
    desc: { pl: 'Punkty zmian biegów i ograniczniki momentu w plikach sterowników skrzyń automatycznych (TCU). Wersje, kontrole, eksport binu.',
            en: 'Shift points and torque limiters in automatic gearbox controller (TCU) files. Versions, checks, bin export.' },
    url: 'https://gearbox.ecu-perfect.pl/',
    api: 'https://gearbox.ecu-perfect.pl/api/gearbox/op',
    meta: 'https://gearbox.ecu-perfect.pl/api/gearbox/describe'
  },
  {
    id: 'mappack',
    name: { pl: 'Konwerter mappacków', en: 'Mappack converter' },
    desc: { pl: 'Konwersja mappacków WinOLS (KP, CSV) i TunerPro (XDF).',
            en: 'Mappack conversion between WinOLS (KP, CSV) and TunerPro (XDF).' },
    url: 'https://mappack.ecu-perfect.pl/',
    api: 'https://mappack.ecu-perfect.pl/api/mappack/op',
    meta: 'https://mappack.ecu-perfect.pl/api/mappack/describe'
  }
  ,{
    id: 'migrate',
    name: { pl: 'Przenoszenie mappacka i modyfikacji', en: 'Mappack & Mod Transfer' },
    sub: { pl: 'na inny software', en: 'to another software' },
    desc: { pl: 'Przenieś mappack, modyfikację albo oba ze starej wersji oprogramowania sterownika na nową.',
            en: 'Move the mappack, the mod or both from an old software version of a control unit to a new one.' },
    url: 'https://migrate.ecu-perfect.pl/',
    api: 'https://migrate.ecu-perfect.pl/api/v1/op',
    meta: 'https://migrate.ecu-perfect.pl/api/v1/meta'
  }
  // BMW Sport Display Calibration: deployed 2026-11-26, opened to all logged-in users 2026-11-27.
  ,{
    id: 'sportdisplay',
    name: { pl: 'Kalibracja wskaźników SPORT – BMW', en: 'BMW Sport Display Calibration' },
    sub: { pl: 'Skala mocy i momentu po tuningu', en: 'Power & torque gauge scale after tuning' },
    desc: { pl: 'Skala wskaźników SPORT mocy i momentu w BMW po tuningu (MG1, MEVD17, MD1, EDC17). Projekty, podgląd, eksport binu.',
            en: 'Scale of the BMW power and torque sport gauges after tuning (MG1, MEVD17, MD1, EDC17). Projects, preview, bin export.' },
    url: 'https://sportdisplay.ecu-perfect.pl/',
    api: 'https://sportdisplay.ecu-perfect.pl/api/v1/op',
    meta: 'https://sportdisplay.ecu-perfect.pl/api/v1/meta'
  }
  // Road Dyno & Acceleration (id dyno, port 8014): tile enabled 2026-12-03, opened to all logged-in users 2026-12-04 at Przemek's request (test version: watermark and limits from dyno.* attributes).
  ,{
    id: 'dyno',
    name: { pl: 'Hamownia drogowa i pomiary przyspieszenia', en: 'Road Dyno & Acceleration Timing' },
    sub: { pl: 'Moc, moment i czasy z GPS (Dragy)', en: 'Power, torque and times from GPS (Dragy)' },
    desc: { pl: 'Pomiar mocy na drodze i czasów przyspieszeń z GPS Dragy. Pojazdy, sesje, porównania, raport PDF.',
            en: 'Road power measurement and acceleration times from the Dragy GPS. Vehicles, sessions, comparisons, PDF report.' },
    url: 'https://dyno.ecu-perfect.pl/',
    api: 'https://dyno.ecu-perfect.pl/api/v1/op',
    meta: 'https://dyno.ecu-perfect.pl/api/v1/meta'
  }
];
