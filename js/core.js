/* GCSAR — منطق الإجهاد والإنذار والتحليل (دوال نقية، تعمل في المتصفح وفي Node).
 * معادلات الإجهاد منقولة من StressCalculator.cs / SeasonValidator.cs.
 * التغيير الجوهري: الإجهاد المائي = 1 − Ks من الموازنة المائية في منطقة الجذور (FAO-56)،
 * وليس من مطر اليوم الواحد. */
(function (root) {
  'use strict';
  const G = root.GCSAR = root.GCSAR || {};

  // [الاسم, Tbase, ToptLow, ToptHigh, Tmax, RadLow, RadHigh, اسم التقويم, معاملات الماء في محرك المنصة (الأول هو الافتراضي)]
  const T = [
    ['قمح (شتوي)', 0, 6, 16, 28, 12, 22, 'قمح (شتوي)', ['wheat_l', 'wheat']],
    ['شعير', 2, 10, 20, 30, 12, 22, 'شعير', ['barley_l', 'barley']],
    ['ذرة صفراء', 10, 18, 28, 38, 18, 30, 'ذرة صفراء', ['maize_l', 'maize']],
    ['ذرة سكرية', 10, 16, 26, 36, 18, 30, 'ذرة سكرية', ['maize_l']],
    ['عباد الشمس', 8, 16, 26, 36, 15, 25, 'عباد الشمس', ['sunflower']],
    ['قطن', 15, 20, 32, 42, 15, 25, 'قطن', ['cotton']],
    ['بندورة', 10, 16, 26, 34, 14, 26, 'بندورة', ['tomato']],
    ['بطاطا', 5, 12, 20, 28, 12, 22, 'بطاطا', ['potato']],
    ['باذنجان', 12, 18, 28, 36, 14, 26, 'باذنجان', ['eggplant']],
    ['خيار', 12, 16, 28, 36, 14, 26, 'خيار', ['cucumber']],
    ['فليفلة', 12, 16, 28, 36, 14, 26, 'فليفلة', ['pepper']],
    ['بصل', 5, 10, 22, 32, 12, 22, 'بصل', ['onion']],
    ['ثوم', 0, 8, 18, 28, 12, 22, 'ثوم', ['garlic']],
    ['حمضيات', 8, 18, 28, 38, 15, 28, 'حمضيات', ['citrus_local', 'mandarin', 'navel', 'grapefruit', 'meyer_lemon']],
    ['زيتون', 5, 15, 28, 40, 16, 30, 'زيتون', ['olive']],
    ['عنب', 8, 15, 30, 40, 16, 30, 'عنب', ['grape']],
    ['تفاح', 2, 12, 24, 36, 15, 28, 'تفاح', ['apple']],
    ['دراق', 5, 14, 28, 38, 15, 28, 'دراق', ['peach']],
    ['لوز', 4, 12, 26, 38, 15, 28, 'لوز', ['almond']],
    ['فستق حلبي', 8, 14, 30, 42, 15, 28, 'فستق حلبي', ['pistachio']]
  ];
  const CROPS = T.map(r => ({ name: r[0], tbase: r[1], toptLow: r[2], toptHigh: r[3], tmax: r[4], radLow: r[5], radHigh: r[6], calendar: r[7], water: r[8] }));

  // التقويم الزراعي: [بداية الزراعة, نهايتها, بداية الحصاد, نهايته] (أشهر)
  const CAL = {
    'قمح (شتوي)': [10, 12, 5, 6], 'شعير': [10, 12, 4, 5], 'ذرة صفراء': [4, 6, 8, 9], 'ذرة سكرية': [4, 6, 7, 8], 'عباد الشمس': [4, 5, 8, 9],
    'قطن': [4, 5, 9, 11], 'بندورة': [3, 5, 6, 10], 'بطاطا': [2, 4, 5, 6], 'باذنجان': [3, 5, 6, 10], 'خيار': [3, 5, 5, 10], 'فليفلة': [3, 5, 7, 10],
    'بصل': [10, 11, 4, 5], 'ثوم': [10, 11, 5, 6], 'حمضيات': [3, 4, 11, 3], 'زيتون': [3, 4, 10, 12], 'عنب': [3, 4, 8, 10], 'تفاح': [3, 4, 8, 10],
    'دراق': [3, 4, 6, 8], 'لوز': [2, 3, 8, 9], 'فستق حلبي': [3, 4, 9, 9]
  };
  const inRange = (m, s, e) => s === e ? m === s : s < e ? m >= s && m <= e : m >= s || m <= e;
  function seasonStatus(name, month) {
    const c = CAL[name]; if (!c) return 'in';
    const [ps, pe, hs, he] = c;
    if (inRange(month, hs, he) || inRange(month, ps, he) || inRange(month, ps, pe) || inRange(month, pe, hs)) return 'in';
    const p1 = ps === 1 ? 12 : ps - 1, p2 = p1 === 1 ? 12 : p1 - 1;
    return month === p1 || month === p2 ? 'pre' : 'out';
  }

  function heatStress(tmin, tmax, c) {
    const t = (tmin + tmax) / 2;
    if (t >= c.toptLow && t <= c.toptHigh) return 0;
    if (t < c.toptLow) { if (t <= c.tbase) return 1; const r = c.toptLow - c.tbase; return r <= 0 ? 1 : 1 - (t - c.tbase) / r; }
    if (t >= c.tmax) return 1;
    const r = c.tmax - c.toptHigh; return r <= 0 ? 1 : (t - c.toptHigh) / r;
  }
  function radStress(rs, c) {
    if (rs <= 0.1) return 1;
    if (rs < c.radLow) return Math.min(1, (c.radLow - rs) / c.radLow);
    if (rs > c.radHigh) return Math.min(1, (rs - c.radHigh) / c.radHigh);
    return 0;
  }
  const totalStress = (h, r, w = 0) => Math.max(h, r, w) * 0.7 + (h * 0.5 + r * 0.3 + w * 0.2) * 0.3;
  const level = s => s <= 0.2 ? 'منخفض جداً' : s <= 0.4 ? 'منخفض' : s <= 0.6 ? 'متوسط' : s <= 0.8 ? 'مرتفع' : 'شديد';
  function gdd(tmin, tmax, c) {
    const lo = Math.max(tmin, c.tbase), hi = Math.min(tmax, c.toptHigh);
    return Math.max(0, (lo + hi) / 2 - c.tbase);
  }

  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

  /** days: [{date,tmin,tmax,rs,...}] ; balance: نتيجة WaterBalance.run أو null */
  function analyze(days, crop, balance) {
    const wb = new Map((balance ? balance.days : []).map(d => [d.Date, d]));
    const used = balance ? days.filter(d => wb.has(d.date) && wb.get(d.date).Stage < 4) : days;
    let cum = 0;
    const rows = used.map(d => {
      const b = wb.get(d.date), g = gdd(d.tmin, d.tmax, crop); cum += g;
      const h = heatStress(d.tmin, d.tmax, crop), r = Number.isFinite(d.rs) ? radStress(d.rs, crop) : 0;
      const w = b && !b.MissingWeather ? 1 - b.Ks : null;
      const total = totalStress(h, r, w ?? 0);
      return { ...d, gdd: g, gddCum: cum, heat: h, rad: r, water: w, total, level: level(total), balance: b || null };
    });
    if (!rows.length) return { rows, summary: null };
    const heat = mean(rows.map(x => x.heat)), rad = mean(rows.map(x => x.rad));
    const waters = rows.map(x => x.water).filter(x => x !== null), water = mean(waters);
    const total = totalStress(heat, rad, water ?? 0);
    return { rows, summary: { days: rows.length, gdd: cum, heat, rad, water, total, level: level(total), stressDays: rows.filter(x => x.total > 0.4).length,
      stage: balance ? rows[rows.length - 1].balance.StageName : null } };
  }

  /** إنذار الصقيع والحرارة على أيام التوقع */
  function warnings(days, crop, frost = { watch: 2, danger: 0 }) {
    let run = 0; const waves = [];
    const list = days.map((d, i) => {
      const flags = [];
      if (d.tmin <= frost.danger) flags.push({ kind: 'frost', sev: 2, text: `صقيع: الصغرى \u2066${d.tmin.toFixed(1)}\u2069 °م` });
      else if (d.tmin <= frost.watch) flags.push({ kind: 'frost', sev: 1, text: `احتمال صقيع أرضي: الصغرى \u2066${d.tmin.toFixed(1)}\u2069 °م` });
      if (d.tmax >= crop.tmax) flags.push({ kind: 'heat', sev: 2, text: `حرارة فوق الحد الأعلى للمحصول: ${d.tmax.toFixed(1)}°م` });
      else if (d.tmax > crop.toptHigh) flags.push({ kind: 'heat', sev: 1, text: `حرارة فوق المدى الأمثل: ${d.tmax.toFixed(1)}°م` });
      run = d.tmax > crop.toptHigh ? run + 1 : 0;
      if (run === 3) waves.push(days[i - 2].date);
      return { date: d.date, flags, sev: Math.max(0, ...flags.map(f => f.sev)) };
    });
    return { list, waves, frostDays: list.filter(x => x.flags.some(f => f.kind === 'frost')).length,
      heatDays: list.filter(x => x.flags.some(f => f.kind === 'heat')).length };
  }

  // ---------- قراءة ملف المحطة
  const ALIASES = {
    date: ['date', 'التاريخ'], tmin: ['tmin', 'tmin_c', 'الصغرى'], tmax: ['tmax', 'tmax_c', 'العظمى'],
    rs: ['rs', 'solarrad', 'solar', 'solarradiation_mj_m2_day', 'الإشعاع'], rain: ['rain', 'rainfall', 'rain_mm', 'precip', 'المطر'],
    rhmin: ['rhmin', 'rhmin_pct'], rhmax: ['rhmax', 'rhmax_pct'], wind: ['u2', 'wind', 'windspeed', 'windspeed_m_s'], et0: ['et0', 'et0_mm']
  };
  const pad = n => String(n).padStart(2, '0');
  function isoDate(v) {
    let y, m, d, x;
    if (typeof v === 'number' && v > 20000 && v < 80000) { const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 864e5); y = t.getUTCFullYear(); m = t.getUTCMonth() + 1; d = t.getUTCDate(); }
    else if ((x = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(v).trim()))) [y, m, d] = [+x[1], +x[2], +x[3]];
    else if ((x = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v).trim()))) [y, m, d] = [+x[3], +x[2], +x[1]];
    else return null;
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  const num = v => { if (v === null || v === undefined || String(v).trim() === '') return null; const n = Number(String(v).trim()); return Number.isFinite(n) ? n : NaN; };

  /** table = [[header...], [row...]] → { days, errors, noRain, hasEt0 } */
  function parseStation(table, site) {
    const head = (table[0] || []).map(h => String(h ?? '').trim().toLowerCase());
    const col = {};
    for (const [k, names] of Object.entries(ALIASES)) col[k] = head.findIndex(h => names.includes(h));
    const missing = ['date', 'tmin', 'tmax'].filter(k => col[k] < 0);
    if (missing.length) throw new Error('أعمدة ناقصة في الملف: ' + missing.join('، ') + ' — نزّل القالب وقارن العناوين');
    const days = [], errors = [], seen = new Set(); let noRain = 0, noEt0 = 0;
    table.slice(1).forEach((row, i) => {
      if (!row || row.every(c => String(c ?? '').trim() === '')) return;
      const get = k => col[k] < 0 ? null : num(row[col[k]]);
      const date = isoDate(row[col.date]), v = {};
      for (const k of ['tmin', 'tmax', 'rs', 'rain', 'rhmin', 'rhmax', 'wind', 'et0']) v[k] = get(k);
      const bad = !date ? 'تاريخ غير مفهوم' : seen.has(date) ? 'تاريخ مكرر' : Object.values(v).some(Number.isNaN) ? 'قيمة غير رقمية'
        : v.tmin === null || v.tmax === null ? 'حرارة ناقصة' : v.tmin > v.tmax ? 'الصغرى أكبر من العظمى'
        : v.tmin < -40 || v.tmax > 60 ? 'حرارة خارج المدى' : [v.rs, v.rain, v.wind, v.et0].some(x => x !== null && x < 0) ? 'قيمة سالبة' : null;
      if (bad) { errors.push(`السطر ${i + 2}: ${bad}`); return; }
      seen.add(date);
      let et0 = v.et0;
      if (et0 === null && v.rs !== null && v.wind !== null && v.rhmin !== null && v.rhmax !== null) {
        const [y, m, d] = date.split('-').map(Number);
        et0 = G.Fao56.et0FromRecord({ Tmin_C: v.tmin, Tmax_C: v.tmax, RHmin_pct: v.rhmin, RHmax_pct: v.rhmax, WindSpeed_m_s: v.wind, SolarRadiation_MJ_m2_day: v.rs },
          { Latitude: site.lat, Elevation_m: site.elevationM, WindHeight_m: 2 }, new Date(y, m - 1, d, 12)).et0;
      }
      if (v.rain === null) noRain++;
      if (et0 === null) noEt0++;
      days.push({ date, tmin: v.tmin, tmax: v.tmax, rs: v.rs, rain: v.rain, et0, u2: v.wind, rhmin: v.rhmin, rainSrc: 'grid' });
    });
    days.sort((a, b) => a.date.localeCompare(b.date));
    return { days, errors, noRain, noEt0, hasEt0: days.length > 0 && noEt0 === 0, hasRain: days.length > 0 && noRain < days.length };
  }

  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  /** أحدث تاريخ زراعة بصيغة MM-DD لا يتجاوز التاريخ المرجعي */
  const lastSowing = (mmdd, ref) => { const y = +ref.slice(0, 4), d = `${y}-${mmdd}`; return d <= ref ? d : `${y - 1}-${mmdd}`; };

  G.Core = { CROPS, seasonStatus, heatStress, radStress, totalStress, level, gdd, analyze, warnings, parseStation, isoDate, addDays, lastSowing };
})(typeof window !== 'undefined' ? window : globalThis);
