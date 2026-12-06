/* مصادر البيانات: أرشيف NASA POWER في منصة الري (مصحَّحاً)، وتوقعات Open-Meteo. */
(function () {
  'use strict';
  const G = window.GCSAR;
  // ثلاثة روابط لبيانات منصة الري نفسها؛ يُجرَّب التالي إذا تعذر السابق
  const MIRRORS = [
    'https://raw.githubusercontent.com/virgo7799ah-code/syria-irrigation-platform/main/data/',
    'https://virgo7799ah-code.github.io/syria-irrigation-platform/data/',
    'https://cdn.jsdelivr.net/gh/virgo7799ah-code/syria-irrigation-platform@main/data/'   // قد يتأخر حتى 12 ساعة
  ];
  let mirror = MIRRORS[0];
  window.archiveBase = () => mirror + 'nasa/';   // يستخدمها محرك المطر الهجين rain.js
  const host = url => new URL(url).host;

  async function getJson(url, ms = 90000) {
    let r;
    try { r = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(ms) }); }
    catch (e) { throw new Error(`${host(url)}: ${e.name === 'TimeoutError' ? 'انتهت المهلة' : 'لا اتصال أو محجوب'}`); }
    if (!r.ok) throw new Error(`${host(url)}: HTTP ${r.status}`);
    return r.json();
  }
  async function getData(path) {
    const failed = [];
    for (const base of [mirror, ...MIRRORS.filter(m => m !== mirror)]) {
      try { const js = await getJson(base + path); mirror = base; return js; }
      catch (e) { failed.push(e.message); }
    }
    throw new Error('تعذر الاتصال ببيانات المنصة — ' + failed.join(' | '));
  }

  const nearest = (cells, lat, lon) => { const k = Math.cos(lat * Math.PI / 180); let best = 0, bd = Infinity; cells.forEach((c, i) => { const d = (c[0] - lat) ** 2 + ((c[1] - lon) * k) ** 2; if (d < bd) { bd = d; best = i; } }); return best; };

  /** q = { lat, lon, elevationM|null, siteType, windFactor|null, start, end, rain: 'hybrid'|'nasa' } */
  async function nasa(q) {
    const idx = await getData('nasa/index.json');
    const years = idx.years.filter(y => y >= +q.start.slice(0, 4) && y <= +q.end.slice(0, 4)).sort();
    if (!years.length) throw new Error(`الأرشيف يغطي ${idx.first_date} – ${idx.last_date} فقط`);
    window.RAIN.set(q.rain);
    const engine = G.Correction.engine(GCSAR_CORRECTION_MODEL);
    const s0 = q.start.replace(/-/g, ''), s1 = q.end.replace(/-/g, '');
    const days = []; let site = null, res = null, cell = null, skipped = 0, provisional = 0;
    for (const y of years) {
      const a = await getData(`nasa/${y}.json`);
      const ci = nearest(a.cells, q.lat, q.lon); cell = a.cells[ci];
      if (!site) {
        site = { lat: q.lat, lon: q.lon, elevationM: q.elevationM ?? cell[2] ?? 0, siteType: q.siteType, measuredWindFactor: q.windFactor };
        res = engine.resolve(site);
      }
      const v = n => a.vars[n][ci];
      const pr = v('PRECTOTCORR'), adj = await window.RAIN.adjust(q.lat, q.lon, a.dates, pr);
      a.dates.forEach((d, j) => {
        if (d < s0 || d > s1) return;
        const x = { tmax: v('T2M_MAX')[j], tmin: v('T2M_MIN')[j], tdew: v('T2MDEW')[j], rs: v('ALLSKY_SFC_SW_DWN')[j], ws2m: v('WS2M')[j] };
        const rain = window.RAIN.pick(adj, pr, j);
        if (Object.values(x).some(n => n === null || n === undefined) || rain.mm === null || rain.mm === undefined) { skipped++; return; }
        const date = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, c = engine.correct(site, { date, ...x }, res);
        if (rain.src === 'provisional') provisional++;
        days.push({ date, tmin: c.tmin, tmax: c.tmax, rs: c.rs, rain: rain.mm, rainSrc: rain.src, et0: c.et0, et0Unc: c.unc, u2: c.u2, tdew: c.tdew,
          rhmin: G.Fao56.rhMin({ DewPoint_C: c.tdew, Tmax_C: c.tmax }), kind: 'obs' });
      });
    }
    if (!days.length) throw new Error(`لا توجد أيام مكتملة في هذه الفترة. آخر تاريخ في الأرشيف: ${idx.last_date}`);
    const km = Math.hypot((cell[0] - q.lat) * 111, (cell[1] - q.lon) * 111 * Math.cos(q.lat * Math.PI / 180));
    const notes = [...res.warnings, ...window.RAIN.warnings(q.lat, q.lon, site.elevationM, null)];
    const info = [['المصدر', 'NASA POWER (أرشيف منصة الري)'], ['خلية ناسا', `${cell[0]}, ${cell[1]} — على بعد ${km.toFixed(0)} كم`],
      ['الارتفاع المعتمد م', Math.round(site.elevationM)], ['التصحيح', `المستوى ${res.level} — ${res.description}`], ['المطر', window.RAIN.LABEL[q.rain]],
      ['الفترة', `${days[0].date} → ${days[days.length - 1].date}`], ['أيام ناقصة مستبعدة', skipped], ['أيام مطرها مؤقت', provisional]];
    return { days, info, notes, elevationM: site.elevationM };
  }

  /** توقعات 10 أيام + تحليل الأيام السابقة (لسد الفجوة بعد آخر يوم تاريخي) */
  async function openMeteo(lat, lon, pastDays) {
    const q = new URLSearchParams({ latitude: lat, longitude: lon, timezone: 'Asia/Damascus', forecast_days: 10, past_days: pastDays,
      daily: 'temperature_2m_max,temperature_2m_min,shortwave_radiation_sum,et0_fao_evapotranspiration,precipitation_sum,precipitation_probability_max' });
    const js = await getJson('https://api.open-meteo.com/v1/forecast?' + q);
    const d = js.daily, today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    let ahead = 0;
    return d.time.map((date, i) => {
      const fc = date >= today; if (fc) ahead++;
      return { date, tmax: d.temperature_2m_max[i], tmin: d.temperature_2m_min[i], rs: d.shortwave_radiation_sum[i], et0: d.et0_fao_evapotranspiration[i],
        rain: d.precipitation_sum[i], rainProb: fc ? d.precipitation_probability_max[i] : null, kind: fc ? 'forecast' : 'model', weak: fc && ahead > 5 };
    }).filter(x => x.tmax !== null && x.tmin !== null);
  }

  /** البديل: نسخة التوقعات التي تحفظها منصة الري مرتين يومياً (8 أيام، على شبكة ناسا) */
  async function storedForecast(lat, lon, pastDays) {
    const a = await getData('forecast/latest.json');
    const i = nearest(a.cells, lat, lon), today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    const from = new Date(Date.parse(today) - pastDays * 864e5).toISOString().slice(0, 10);
    let ahead = 0;
    const days = a.dates.map((date, j) => {
      const v = k => a.vars[k][i][j], fc = date >= today; if (fc) ahead++;
      return { date, tmax: v('tmax'), tmin: v('tmin'), rs: v('rs'), et0: v('et0'), rain: v('rain'), rainProb: fc ? v('rainProb') : null,
        kind: fc ? 'forecast' : 'model', weak: fc && ahead > 5 };
    }).filter(x => x.date >= from && x.tmax !== null && x.tmin !== null);
    return { days, issued: a.issued };
  }

  /** { days, source, note } — Open-Meteo مباشرة، وإلا النسخة المحفوظة */
  async function forecast(lat, lon, pastDays) {
    try { return { days: await openMeteo(lat, lon, pastDays), source: 'Open-Meteo', note: null }; }
    catch (first) {
      let saved;
      try { saved = await storedForecast(lat, lon, pastDays); }
      catch (second) { throw new Error(`تعذر جلب التوقعات — ${first.message} | ${second.message}`); }
      return { days: saved.days, source: 'نسخة المنصة المحفوظة',
        note: `تعذر الاتصال بـ Open-Meteo (${first.message}). استُخدمت توقعات المنصة الصادرة ${saved.issued} لأقرب خلية شبكة، وقد تكون أقدم وأقل أياماً.` };
    }
  }

  /** حالة كل خادم، للتشخيص */
  async function check() {
    const targets = [...MIRRORS.map(m => m + 'nasa/index.json'),
      'https://api.open-meteo.com/v1/forecast?latitude=33.5&longitude=36.3&daily=temperature_2m_max&forecast_days=1'];
    return Promise.all(targets.map(async url => {
      try { await getJson(url, 20000); return { host: host(url), ok: true, message: 'متصل' }; }
      catch (e) { return { host: host(url), ok: false, message: e.message.split(': ').slice(1).join(': ') || e.message }; }
    }));
  }

  G.Sources = { nasa, forecast, check };
})();
