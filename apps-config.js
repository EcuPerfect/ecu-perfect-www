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
  // Road Dyno & Acceleration (id dyno, port 8014): tile enabled 2026-12-03, opened to all logged-in users 2026-12-04 at Przemek's request (watermark and limits from dyno.* attributes).
  ,{
    id: 'dyno',
    name: { pl: 'DynoPerfect', en: 'DynoPerfect' },
    sub: { pl: 'Hamownia drogowa na bazie GPS', en: 'GPS-based road dyno' },
    desc: { pl: 'Pomiar mocy i przyspieszenia na podstawie GPS, bez hamowni. Pojazdy, sesje, porównania, raport PDF.',
            en: 'Power and acceleration measurement from GPS, no dyno needed. Vehicles, sessions, comparisons, PDF report.' },
    url: 'https://dyno.ecu-perfect.pl/',
    api: 'https://dyno.ecu-perfect.pl/api/v1/op',
    meta: 'https://dyno.ecu-perfect.pl/api/v1/meta'
  }
  // TCU Settings Editor (id tlgearbox, port 8016): tile enabled 2026-12-06 for all logged-in users; writing to the controller enabled (tlgearbox.flash.enabled = 1, Przemek 2026-12-20). No 'test' wording on tiles: covered centrally by the terms.
  // Technical names stay neutral; only the visible texts below carry the display name (decision of Przemek, D1).
  ,{
    id: 'tlgearbox',
    name: { pl: 'Edytor ustawień TCU turbolamik', en: 'TCU Settings Editor turbolamik' },
    sub: { pl: 'Odczyt, edycja i wgrywanie kalibracji', en: 'Read, edit and flash calibration' },
    desc: { pl: 'Odczyt, edycja i wgrywanie kalibracji sterownika skrzyni (dla wybranych skrzyń).',
            en: 'Read, edit and flash gearbox controller calibration (selected gearboxes).' },
    url: 'https://tlgearbox.ecu-perfect.pl/',
    api: 'https://tlgearbox.ecu-perfect.pl/api/v1/op',
    meta: 'https://tlgearbox.ecu-perfect.pl/api/v1/meta'
  }
  // LogPerfect (id logperfect, port 8017): live data logging from the vehicle controller. Tile added 2026-12-13 (administrators only), opened to all logged-in users 2026-12-14 at Przemek's request.
  ,{
    id: 'logperfect',
    name: { pl: 'LogPerfect', en: 'LogPerfect' },
    sub: { pl: 'Logowanie parametrów live data ze sterownika', en: 'Live data logging from the controller' },
    desc: { pl: 'Zapis i przeglądanie logów parametrów pracy silnika, porównania, eksport CSV i udostępnianie linkiem. Wersja w przygotowaniu.',
            en: 'Record and browse engine parameter logs, comparisons, CSV export and sharing by link. Work in progress.' },
    url: 'https://logperfect.ecu-perfect.pl/',
    api: 'https://logperfect.ecu-perfect.pl/api/v1/op',
    meta: 'https://logperfect.ecu-perfect.pl/api/v1/meta'
  }
  // TrackPerfect (id track, port 8018): lap timing. Tile added 2026-12-24, administrators only (Przemek); placeholder server 0.1.0.
  ,{
    id: 'track',
    name: { pl: 'TrackPerfect', en: 'TrackPerfect' },
    desc: { pl: 'Pomiar czasów na torze', en: 'Lap timing on track' },
    url: 'https://track.ecu-perfect.pl/',
    api: '',
    meta: 'https://track.ecu-perfect.pl/api/v1/meta',
    adminOnly: true
  }
];

// Car data for Mini Apps (Vehicle Data API of LogPerfect): live car, logs and log replay through the LogPerfect service (enabled 2026-12-29).
// enabled:false = only Demo (simulator) in Mini Apps. Host: site/vda-host.js.
window.ECUP_VDA = { enabled: true, api: 'https://logperfect.ecu-perfect.pl' };
