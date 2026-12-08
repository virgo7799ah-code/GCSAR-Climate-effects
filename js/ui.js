(function () {
  'use strict';
  const G = window.GCSAR, C = G.Core, $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d) : '—';
  const pct = v => Number.isFinite(v) ? (v * 100).toFixed(0) + '%' : '—';
  const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

  // مراكز المحافظات والمناطق الزراعية من منصة الري (نقاط تمثيلية لا حدود)، ثم مواقع محددة
  const GOVS = [["damascus", "دمشق", 33.513, 36.292], ["rif-dimashq", "ريف دمشق", 33.55, 36.65], ["aleppo", "حلب", 36.202, 37.134], ["idlib", "إدلب", 35.93, 36.63], ["hama", "حماة", 35.13, 36.75], ["homs", "حمص", 34.73, 36.72], ["latakia", "اللاذقية", 35.52, 35.78], ["tartus", "طرطوس", 34.89, 35.89], ["daraa", "درعا", 32.62, 36.1], ["suwayda", "السويداء", 32.71, 36.57], ["quneitra", "القنيطرة", 33.12, 35.82], ["raqqa", "الرقة", 35.95, 39.01], ["deir-ez-zor", "دير الزور", 35.34, 40.14], ["hasakah", "الحسكة", 36.5, 40.75]];
  const REGIONS = [["ghab", "سهل الغاب", 35.32, 36.32], ["salamiyah", "سلمية", 35.01, 37.05], ["rif-dimashq", "ريف دمشق/الغوطة", 33.51, 36.49], ["hauran", "حوران", 32.62, 36.1], ["jazeera", "الجزيرة السورية", 36.5, 40.75], ["euphrates", "حوض الفرات", 35.55, 39.35]];
  const PLACES = [['ريف دمشق - الغوطة الشرقية', 33.5111, 36.4333], ['ريف دمشق - الزبداني', 33.7258, 36.0964], ['ريف دمشق - دوما', 33.57, 36.4],
    ['حمص - الرستن', 34.9213, 36.7335], ['حمص - القصير', 34.5091, 36.5794], ['حماة - سهل الغاب', 35.3667, 36.4], ['حماة - سلمية', 35.0113, 37.0525],
    ['حلب - مسكنة', 35.96, 38.05], ['حلب - السفيرة', 36.0772, 37.3711], ['درعا - إزرع', 32.8667, 36.25], ['الحسكة - رأس العين', 36.8483, 40.0631]];
  const LOCATIONS = new Map([...GOVS.map(g => ['g:' + g[0], g]), ...REGIONS.map(g => ['r:' + g[0], g]), ...PLACES.map((p, i) => ['p:' + i, [i, ...p]])]
    .map(([k, v]) => [k, [v[1], v[2], v[3]]]));
  const LOC_GROUPS = [['المحافظات (مركز المحافظة)', GOVS.map(g => ['g:' + g[0], g[1]])], ['المناطق الزراعية', REGIONS.map(g => ['r:' + g[0], g[1]])],
    ['مواقع محددة', PLACES.map((p, i) => ['p:' + i, p[0]])], ['', [['', 'إحداثيات مخصصة']]]];

  let station = null;      // ملف المحطة المقروء
  let exported = null;     // آخر نتيجة للتصدير
  let runId = 0;           // يلغي نتيجة طلب قديم إذا تغيرت المدخلات

  const options = (el, list) => { el.innerHTML = list.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join(''); };
  const crop = () => C.CROPS[+$('crop').value];
  const source = () => document.querySelector('input[name=source]:checked').value;

  function onCrop() {
    options($('waterKey'), crop().water.map(k => [k, G.Crops.CROPS[k].name]));
    onWater();
  }
  function onWater() { $('sowing').value = C.lastSowing(G.Crops.CROPS[$('waterKey').value].sowMonthDay, today()); }
  function clearResults() { runId++; exported = null; $('results').innerHTML = ''; $('status').innerHTML = ''; busy(false); }
  const busy = on => { $('runForecast').disabled = $('runAnalysis').disabled = $('runClimate').disabled = on; };
  const note = (kind, html) => `<div class="note ${kind}">${html}</div>`;

  function numberOrNull(id) { const v = $(id).value.trim(); return v === '' ? null : Number(v); }

  function field() {
    const lat = numberOrNull('lat'), lon = numberOrNull('lon');
    if (lat === null || lon === null || lat < 32 || lat > 37.5 || lon < 35.5 || lon > 42.5) throw new Error('أدخل إحداثيات داخل سورية');
    if (!$('sowing').value) throw new Error('حدد تاريخ الزراعة');
    const mode = $('mode').value, events = [];
    if (mode !== 'rainfed') $('events').value.split('\n').forEach((line, i) => {
      if (!line.trim()) return;
      const [d, mm] = line.split(/[,;\t]/).map(s => s.trim()), date = C.isoDate(d);
      if (!date || !(Number(mm) > 0)) throw new Error(`سطر الري ${i + 1} غير مفهوم. المثال: 2026-11-20, 40`);
      events.push({ date, grossMm: Number(mm) });
    });
    const sys = G.Soils.SYSTEMS[$('system').value], dep = numberOrNull('depletion');
    if (dep === null || dep < 0 || dep > 100) throw new Error('نقص الرطوبة عند الزراعة بين 0 و100');
    return { lat, lon, elevationM: numberOrNull('elev'), sowing: $('sowing').value,
      soil: { ...G.Soils.SOILS[$('soil').value], initialDepletionFrac: dep / 100, subsoilDepletionFrac: dep / 100 },
      irrigation: { mode, efficiency: sys.ea, maxNetMm: sys.maxNetMm, events, forecastRainProbMin: 60 } };
  }

  /** الموازنة المائية، أو سبب تعذرها */
  function balance(days, fld, notes) {
    const usable = days.filter(d => d.date >= fld.sowing);
    if (!usable.length) { notes.push('لا توجد بيانات بعد تاريخ الزراعة: لم تُحسب الموازنة المائية.'); return null; }
    if (usable.some(d => !Number.isFinite(d.et0)) || usable.every(d => !Number.isFinite(d.rain))) {
      notes.push('ET₀ أو المطر غير متوفرين: لم تُحسب الموازنة المائية، والإجهاد الكلي لا يشمل الماء.'); return null;
    }
    const first = usable[0].date, last = usable[usable.length - 1].date;
    if (first > fld.sowing) notes.push(`البيانات تبدأ في ${first} بعد تاريخ الزراعة ${fld.sowing}: النتيجة لا تمثل الموسم كاملاً.`);
    const noRain = usable.filter(d => !Number.isFinite(d.rain)).length;
    if (noRain) notes.push(`${noRain} يوم دون قيمة مطر: حُسب مطرها صفراً.`);
    const out = G.WaterBalance.run({ crop: G.Crops.get($('waterKey').value), soil: fld.soil, irrigation: fld.irrigation,
      sowingDate: first > fld.sowing ? first : fld.sowing, endDate: last, weather: usable });
    const missing = out.summary.missing + out.forecast.missing;
    if (missing) notes.push(`${missing} يوم مفقود داخل الفترة: الموازنة قد تكون خاطئة.`);
    return out;
  }

  async function nasaQuery(fld, start, end) {
    const data = await G.Sources.nasa({ lat: fld.lat, lon: fld.lon, elevationM: fld.elevationM, siteType: $('siteType').value,
      windFactor: numberOrNull('windFactor'), start, end, rain: $('rain').value });
    if (fld.elevationM === null) data.notes.unshift(`اعتُمد ارتفاع خلية ناسا (${Math.round(data.elevationM)} م). أدخل ارتفاع حقلك لأنه يدخل في حساب ET₀.`);
    return data;
  }

  function stationData() {
    if (!station) throw new Error('اختر ملف المحطة أولاً');
    const info = [['المصدر', 'محطة أرضية (ملف)'], ['الملف', station.name], ['صفوف مقبولة', station.days.length], ['صفوف مرفوضة', station.errors.length]];
    return { days: station.days, info, notes: [] };
  }

  async function readFile(file) {
    station = null; clearResults();
    if (!file) { $('fileStatus').innerHTML = ''; return; }
    try {
      let table;
      if (/\.xlsx$/i.test(file.name)) {
        if (!window.XLSX) throw new Error('مكتبة Excel لم تُحمّل (تحتاج إنترنت). احفظ الملف بصيغة CSV.');
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        table = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
      } else {
        const lines = (await file.text()).replace(/^﻿/, '').split(/\r?\n/);
        const sep = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
        table = lines.map(l => l.split(sep).map(v => sep === ',' ? v.trim() : v.trim().replace(',', '.')));
      }
      const lat = numberOrNull('lat'), elevationM = numberOrNull('elev');
      const parsed = C.parseStation(table, { lat, elevationM: elevationM ?? 0 });
      if (!parsed.days.length) throw new Error('لا توجد صفوف صالحة. ' + parsed.errors.slice(0, 3).join('، '));
      station = { ...parsed, name: file.name, table };
      $('fileStatus').innerHTML = note(parsed.errors.length ? 'warn' : 'ok', `${parsed.days.length} يوماً مقبولاً (${parsed.days[0].date} → ${parsed.days[parsed.days.length - 1].date})` +
        (parsed.errors.length ? `<br>${parsed.errors.length} صفاً مرفوضاً:<br>${parsed.errors.slice(0, 5).map(esc).join('<br>')}` : ''));
    } catch (e) { $('fileStatus').innerHTML = note('bad', esc(e.message)); }
  }

  // إعادة قراءة الملف بإحداثيات وارتفاع الحقل الحاليين (تدخل في ET0)
  function refreshStation() {
    if (station) station = { ...station, ...C.parseStation(station.table, { lat: numberOrNull('lat'), elevationM: numberOrNull('elev') ?? 0 }) };
  }

  async function run(kind) {
    clearResults(); const id = runId; busy(true);
    $('status').innerHTML = note('', '<span class="spin"></span> جاري الحساب... (أول مرة قد تستغرق دقيقة لتنزيل الأرشيف)');
    try {
      const html = kind === 'forecast' ? await runForecast() : kind === 'climate' ? await runClimate() : await runAnalysis();
      if (id !== runId) return;
      $('status').innerHTML = ''; exported = html.exported; $('results').innerHTML = html.html;
      const b = $('export'); if (b) b.onclick = doExport; wireCharts();
    } catch (e) {
      if (id === runId) $('status').innerHTML = note('bad', esc(e.message));
    } finally { if (id === runId) busy(false); }
  }

  const infoBlock = (info, notes) => note('', info.map(([k, v]) => `<b>${esc(k)}:</b> ${k === 'الفترة' ? `<bdi dir="ltr">${esc(v)}</bdi>` : esc(v)}`).join(' · ')) +
    (notes.length ? note('warn', notes.map(esc).join('<br>')) : '');
  const kpi = (v, t) => `<div class="kpi"><b>${esc(v)}</b>${esc(t)}</div>`;
  const table = (head, rows) => `<div class="table"><table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>` +
    rows.map(r => `<tr class="${r.cls || ''}">${r.cells.map(c => `<td${/^[-\d]/.test(c) ? ' dir="ltr"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>';

  // ---------- المخططات (SVG تفاعلي: محاور، تواريخ، نطاقات، تلميح، تبديل السلاسل)
  const CHARTS = new Map(); let chartSeq = 0;
  const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
  const niceMax = v => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
  /** series: [{key,label,type:'line'|'area'|'bar',cls,off?}]  opts: {title,unit,max,bands:[[from,to,cls]],decimals} */
  function chart(rows, series, opts) {
    if (rows.length < 2) return '';
    const id = 'ch' + (++chartSeq), W = 1000, H = 300, L = 46, R = 14, T = 14, B = 34, n = rows.length;
    const max = opts.max ?? niceMax(Math.max(0, ...series.flatMap(s => rows.map(r => r[s.key]).filter(Number.isFinite))));
    const x = i => L + (i + 0.5) * (W - L - R) / n, y = v => T + (1 - Math.min(v, max) / max) * (H - T - B), bw = Math.max(1, (W - L - R) / n * 0.7);
    const bands = (opts.bands || []).map(([a, b, c]) => `<rect class="${c}" x="${L}" y="${y(b)}" width="${W - L - R}" height="${y(a) - y(b)}"/>`).join('');
    const grid = [0, 0.25, 0.5, 0.75, 1].map(k => `<line class="ch-grid" x1="${L}" x2="${W - R}" y1="${y(max * k)}" y2="${y(max * k)}"/><text class="ch-text" x="${L - 6}" y="${y(max * k) + 4}" text-anchor="end">${+(max * k).toFixed(1)}</text>`).join('');
    const ticks = []; let lastM = '';
    rows.forEach((r, i) => { const m = r.date.slice(0, 7); if (m !== lastM && (i === 0 || i < n - 4)) { ticks.push(`<text class="ch-text" x="${x(i)}" y="${H - 12}" text-anchor="middle">${MONTHS[+m.slice(5) - 1]}${i === 0 || m.slice(5) === '01' ? ' ' + m.slice(0, 4) : ''}</text>`); } lastM = m; });
    const layer = s => {
      const pts = rows.map((r, i) => Number.isFinite(r[s.key]) ? [x(i), y(r[s.key])] : null);
      if (s.type === 'bar') return rows.map((r, i) => Number.isFinite(r[s.key]) && r[s.key] > 0 ? `<rect class="${s.cls}" x="${x(i) - bw / 2}" y="${y(r[s.key])}" width="${bw}" height="${y(0) - y(r[s.key])}"/>` : '').join('');
      const segs = []; let cur = []; pts.forEach(p => { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } }); if (cur.length) segs.push(cur);
      return segs.map(sg => (s.type === 'area' ? `<path class="${s.cls} fill" d="M${sg[0][0]},${y(0)} ${sg.map(p => 'L' + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')} L${sg[sg.length - 1][0]},${y(0)} Z"/>` : '') +
        `<polyline class="${s.cls}" fill="none" points="${sg.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>`).join('');
    };
    CHARTS.set(id, { rows, series, opts, x, W, n });
    return `<figure class="chart" data-chart="${id}"><figcaption>${esc(opts.title)} <span class="hint">(${esc(opts.unit)})</span></figcaption>
      <div class="legend">${series.map((s, k) => `<label><input type="checkbox" data-k="${k}" ${s.off ? '' : 'checked'}><span class="sw ${s.cls}"></span>${esc(s.label)}</label>`).join('')}</div>
      <div class="plot"><svg viewBox="0 0 ${W} ${H}" direction="ltr" role="img" aria-label="${esc(opts.title)}">${bands}${grid}${ticks.join('')}
      ${series.map((s, k) => `<g data-s="${k}" ${s.off ? 'hidden' : ''}>${layer(s)}</g>`).join('')}<line class="ch-cursor" x1="0" x2="0" y1="${T}" y2="${H - B}" hidden/></svg><div class="tip" hidden></div></div></figure>`;
  }
  function wireCharts() {
    document.querySelectorAll('figure.chart').forEach(fig => {
      const c = CHARTS.get(fig.dataset.chart); if (!c) return;
      const svg = fig.querySelector('svg'), tip = fig.querySelector('.tip'), cur = fig.querySelector('.ch-cursor'), plot = fig.querySelector('.plot');
      fig.querySelectorAll('.legend input').forEach(cb => cb.onchange = () => { svg.querySelector(`g[data-s="${cb.dataset.k}"]`).toggleAttribute('hidden', !cb.checked); });
      const move = e => {
        const r = svg.getBoundingClientRect(), vx = (e.clientX - r.left) / r.width * c.W;
        const i = Math.max(0, Math.min(c.n - 1, Math.round((vx - 46 - 0.5 * (c.W - 60) / c.n) / ((c.W - 60) / c.n))));
        const row = c.rows[i], dec = c.opts.decimals ?? 0;
        cur.removeAttribute('hidden'); cur.setAttribute('x1', c.x(i)); cur.setAttribute('x2', c.x(i));
        tip.innerHTML = `<b dir="ltr">${row.date}</b>` + c.series.map((s, k) => fig.querySelector(`.legend input[data-k="${k}"]`).checked
          ? `<div><span class="sw ${s.cls}"></span>${esc(s.label)}: <bdi dir="ltr">${Number.isFinite(row[s.key]) ? row[s.key].toFixed(dec) : '—'}</bdi></div>` : '').join('');
        tip.hidden = false;
        const pr = plot.getBoundingClientRect(), left = e.clientX - pr.left, flip = left > pr.width / 2;
        tip.style.left = flip ? 'auto' : Math.min(left + 14, pr.width - 150) + 'px'; tip.style.right = flip ? Math.min(pr.width - left + 14, pr.width - 150) + 'px' : 'auto';
      };
      svg.onpointermove = move; svg.onpointerdown = move;
      svg.onpointerleave = () => { tip.hidden = true; cur.setAttribute('hidden', ''); };
    });
  }
  const stressChart = rows => chart(rows.map(r => ({ date: r.date, total: r.total * 100, heat: r.heat * 100, rad: r.rad * 100, water: r.water === null ? null : r.water * 100 })),
    [{ key: 'total', label: 'الإجهاد الكلي', type: 'area', cls: 's-total' }, { key: 'heat', label: 'حراري', type: 'line', cls: 's-heat' },
     { key: 'rad', label: 'إشعاعي', type: 'line', cls: 's-rad' }, { key: 'water', label: 'مائي', type: 'line', cls: 's-water' }],
    { title: 'الإجهاد اليومي', unit: '%', max: 100, bands: [[40, 60, 'band-mid'], [60, 100, 'band-high']], decimals: 0 });
  const waterChart = rows => chart(rows.map(r => ({ date: r.date, rain: r.rain, irr: r.balance ? r.balance.Inet : null, et0: r.et0, etc: r.balance ? r.balance.ETc : null })),
    [{ key: 'rain', label: 'مطر', type: 'bar', cls: 's-rain' }, { key: 'irr', label: 'ري صافٍ', type: 'bar', cls: 's-irr' },
     { key: 'et0', label: 'ET₀', type: 'line', cls: 's-et0' }, { key: 'etc', label: 'ETc', type: 'line', cls: 's-etc' }],
    { title: 'الماء: مطر وري وبخر-نتح', unit: 'مم/يوم', decimals: 1 });

  async function runAnalysis() {
    const fld = field(), cr = crop();
    let data, from = '', to = '9999';
    if (source() === 'nasa') {
      from = $('start').value; to = $('end').value;
      if (!from || !to || to < from) throw new Error('حدد فترة صحيحة');
      // الموازنة تبدأ من تاريخ الزراعة حتى لو بدأت فترة التقرير بعده
      data = await nasaQuery(fld, fld.sowing < from ? fld.sowing : from, to);
    } else { refreshStation(); data = stationData(); }
    const notes = [...data.notes], wb = balance(data.days, fld, notes);
    const days = data.days.filter(d => d.date >= fld.sowing && d.date >= from && d.date <= to);
    const { rows, summary } = C.analyze(days, cr, wb);
    if (!summary) throw new Error('لا توجد أيام ضمن موسم المحصول. راجع تاريخ الزراعة والفترة.');
    if (rows.some(r => !Number.isFinite(r.rs))) notes.push('الإشعاع غير متوفر في بعض الأيام: إجهادها الإشعاعي حُسب صفراً.');
    const s = summary;
    const head = ['التاريخ', 'صغرى', 'عظمى', 'إشعاع', 'مطر', 'ET0', '±ET0', 'GDD', 'GDD تراكمي', 'الطور', 'Ks', 'ري صافٍ', 'حراري', 'إشعاعي', 'مائي', 'كلي', 'المستوى'];
    const cells = r => [r.date, f(r.tmin), f(r.tmax), f(r.rs), f(r.rain), f(r.et0, 2), f(r.et0Unc, 2), f(r.gdd), f(r.gddCum, 0), r.balance?.StageName ?? '—',
      f(r.balance?.Ks, 2), f(r.balance?.Inet), pct(r.heat), pct(r.rad), pct(r.water), pct(r.total), r.level];
    let html = infoBlock(data.info, notes) + '<div class="kpis">' + kpi(f(s.gdd, 0), 'GDD') + kpi(pct(s.heat), 'إجهاد حراري') + kpi(pct(s.rad), 'إجهاد إشعاعي') +
      kpi(pct(s.water), 'إجهاد مائي') + kpi(pct(s.total), `كلي — ${s.level}`) + kpi(`${s.stressDays}/${s.days}`, 'أيام إجهاد') + kpi(s.stage ?? '—', 'طور النمو');
    if (wb) html += kpi(f(wb.summary.ETc, 0), 'ETc مم منذ الزراعة') + kpi(f(wb.summary.P, 0), 'مطر مم منذ الزراعة') + kpi(f(wb.summary.Igross, 0), 'ري إجمالي مم منذ الزراعة');
    html += '</div>' + stressChart(rows) + (rows.some(r => Number.isFinite(r.et0)) ? waterChart(rows) : '') + table(head, rows.map(r => ({ cells: cells(r), cls: r.total > 0.6 ? 'sev2' : r.total > 0.4 ? 'sev1' : '' }))) +
      '<button class="primary" id="export">💾 تصدير النتائج</button>';
    return { html, exported: { name: 'analysis', head, rows: rows.map(cells), info: [...data.info, ...fieldInfo(fld), ...notes.map(n => ['تنبيه', n])] } };
  }

  // ---------- التغير المناخي وسيناريوهات متعددة
  const STAGES = ['طور البداية', 'طور التطور', 'منتصف الموسم', 'نهاية الموسم'];
  const pp = v => (v * 100).toFixed(1) + '%';
  function dominantStage(shares) { let k = 0; shares.forEach((x, i) => { if (x > shares[k]) k = i; }); return shares[k] > 0 ? STAGES[k] : ''; }

  /** جملة النتيجة لسيناريو: نسبة الانخفاض المحتمل عن الغلة المحتملة وتوزيعها على العوامل */
  function scenarioSentence(r) {
    const a = r.agg; if (!a) return 'لا مواسم صالحة للحساب.';
    const parts = [];
    const add = (k, name, extra) => { if (a.attrib[k] >= 0.0005) parts.push(`<b>${pp(a.attrib[k])}</b> بسبب ${name}${dominantStage(a.stages[k]) ? ` (أشدها في ${dominantStage(a.stages[k])})` : ''}${extra || ''}`); };
    add('heat', 'الحرارة العالية خلال فترة النمو'); add('water', 'الإجهاد المائي خلال فترة النمو'); add('frost', 'الصقيع');
    return `قد تنخفض الإنتاجية بنحو <b>${pp(a.total)}</b> عن الغلة المحتملة (بين ${pp(a.min)} و${pp(a.max)} حسب الموسم)` +
      (parts.length ? ': ' + parts.join('، ') + '.' : '، ولا يظهر إجهاد يُذكر.');
  }
  const shiftText = (r, base) => { if (!r.agg || r.agg === base) return ''; const d = base.len - r.agg.len; return Math.abs(d) < 0.5 ? ' طول الموسم لا يتغير.' : ` ${d > 0 ? 'يقصر' : 'يطول'} الموسم بنحو <b>${Math.abs(d).toFixed(0)}</b> يوماً (${d > 0 ? 'نضج أبكر' : 'نضج أبطأ'}).`; };

  function climateBars(results) {
    const top = Math.max(0.1, ...results.map(r => r.agg ? r.agg.total : 0)) * 1.08;
    const row = r => { const a = r.agg, w = k => a ? (a.attrib[k] / top * 100).toFixed(2) : 0;
      return `<div class="srow"><b>${esc(r.scenario.name)} <small>(ΔT ${r.scenario.dT > 0 ? '+' : ''}${r.scenario.dT}°م، ΔP ${r.scenario.dRain > 0 ? '+' : ''}${r.scenario.dRain}%)</small> — ${a ? pp(a.total) : '—'}</b>` +
        `<div class="sbar" title="الانخفاض عن الغلة المحتملة">${['heat', 'water', 'frost'].map(k => `<i class="seg-${k}" style="width:${w(k)}%" title="${k === 'heat' ? 'حرارة' : k === 'water' ? 'ماء' : 'صقيع'}: ${a ? pp(a.attrib[k]) : ''}"></i>`).join('')}</div></div>`; };
    return `<figure class="chart"><figcaption>الانخفاض المحتمل عن الغلة المحتملة وأسبابه</figcaption>` + results.map(row).join('') +
      `<div class="legend"><span><span class="sw seg-heat"></span> حرارة عالية</span> <span><span class="sw seg-water"></span> إجهاد مائي</span> <span><span class="sw seg-frost"></span> صقيع</span></div></figure>`;
  }

  async function runClimate() {
    const fld = field(), cr = crop(), notes = [], now = today();
    const years = Math.round(numberOrNull('cYears') ?? 5); if (!(years >= 1 && years <= 10)) throw new Error('عدد المواسم بين 1 و10');
    const mmdd = G.Crops.CROPS[$('waterKey').value].sowMonthDay;
    const params = { ky: numberOrNull('cKy'), humidity: $('cHum').value, heatBeta: numberOrNull('cBeta') ?? 1, frostDanger: numberOrNull('cDanger') ?? -2 };
    const fl = numberOrNull('cFrost'); if (fl !== null && fl >= 0) params.frostLoss = [0, 0.1 * fl, fl, 0.4 * fl];
    const gl = [...document.querySelectorAll('.gddL')].map(e => e.value.trim()), filled = gl.filter(x => x !== '');
    if (filled.length) { if (filled.length !== 4) throw new Error('أدخل حدود GDD الأربعة معاً أو اتركها كلها فارغة'); params.gddLimits = gl.map(Number);
      if (!params.gddLimits.every((x, i) => x > 0 && (!i || x > params.gddLimits[i - 1]))) throw new Error('حدود GDD يجب أن تكون موجبة وتصاعدية'); }
    const scenarios = [{ name: 'الأساس (المرصود)', dT: 0, dRain: 0 }];
    document.querySelectorAll('#scTable tbody tr').forEach((tr, i) => { if (!i) return; const n = tr.querySelector('.scName').value.trim() || `سيناريو ${i}`;
      const dT = Number(tr.querySelector('.scT').value), dRain = Number(tr.querySelector('.scP').value);
      if (!Number.isFinite(dT) || !Number.isFinite(dRain) || dRain <= -100) throw new Error(`قيم السيناريو «${n}» غير صالحة`);
      scenarios.push({ name: n, dT, dRain }); });
    let data;
    if (source() === 'nasa') {
      const lastS = C.lastSowing(mmdd, C.addDays(now, -7)), y0 = +lastS.slice(0, 4) - years;
      data = await nasaQuery(fld, `${y0}-${mmdd}`, C.addDays(now, -7));
    } else { refreshStation(); data = stationData(); }
    notes.push(...data.notes);
    const ds = data.days; if (ds.length < 200) throw new Error('البيانات أقصر من موسم كامل');
    const y1 = +ds[0].date.slice(0, 4), y2 = +ds[ds.length - 1].date.slice(0, 4), sowings = [];
    for (let y = y1; y <= y2; y++) { const d = `${y}-${mmdd}`; if (d >= ds[0].date) sowings.push(d); }
    const site = { lat: fld.lat, lon: fld.lon, elevationM: fld.elevationM ?? data.elevationM ?? 0 };
    let ev; try { ev = G.Climate.evaluate(ds, scenarios, sowings, { waterCrop: G.Crops.get($('waterKey').value), soil: fld.soil, irrigation: fld.irrigation, cropC: cr, params, site }, years); } catch (e) { throw new Error(e.message); }
    if (!ev.seasons.length) throw new Error('لا يوجد موسم كامل صالح في البيانات: ' + ev.skipped.map(x => `${x.sowing}: ${x.reason}`).join('، '));
    if (ev.skipped.length) notes.push('مواسم مستبعدة: ' + ev.skipped.map(x => `${x.sowing} (${x.reason})`).join('، '));
    if (ev.results.some(r => r.approx)) notes.push('بعض الأيام تفتقد مركّبات نمان–مونتيث (نقطة الندى أو الإشعاع أو الرياح): عُدّل ET₀ بنسبة تقريبية مع الحرارة.');
    const kyi = G.Climate.kyFor(G.Crops.get($('waterKey').value)); notes.push(`Ky = ${params.ky ?? kyi.ky} (${params.ky !== null ? 'أدخله المستخدم' : kyi.src}). الرطوبة: ${params.humidity === 'rh' ? 'رطوبة نسبية ثابتة' : 'نقطة ندى ثابتة'}.`);
    notes.push('الغلة المحتملة = غلة مرجعية لموسم بلا إجهاد؛ النسب أدناه انخفاض عنها لا غلة مطلقة. معاملات الحساسية قيم أولية غير معايَرة حقلياً.');
    const ph = ev.phenology, base = ev.results[0].agg;
    notes.push(ph.mode === 'user' ? 'الأطوار: حدود GDD أدخلها الباحث.' : ph.mode === 'crop' ? 'الأطوار: حدود GDD الحرارية للمحصول.' :
      `الأطوار: محصول أطواره بالأيام؛ حُوّلت إلى حدود GDD من مناخ الأساس (متوسط ${ph.n} مواسم): ${['iniEnd', 'devEnd', 'midEnd', 'lateEnd'].map(k => Math.round(ph.limits[k])).join(' / ')}.`);
    let html = infoBlock([...data.info, ['المواسم', ev.seasons.join('، ')], ['نمط الري', $('mode').selectedOptions[0].text]], notes);
    html += `<div class="kpis">${kpi(pp(base.total), 'انخفاض الأساس عن المحتملة')}${kpi(pp(base.attrib.heat), 'حرارة')}${kpi(pp(base.attrib.water), 'ماء')}${kpi(pp(base.attrib.frost), 'صقيع')}${kpi(String(base.n), 'مواسم')}</div>`;
    html += climateBars(ev.results);
    html += ev.results.map((r, i) => `<div class="note ${i ? '' : 'ok'}"><b>${esc(r.scenario.name)}:</b> ${scenarioSentence(r)}${i && r.agg ? ` الفرق عن الأساس: <b>${r.agg.total - base.total >= 0 ? '+' : ''}${((r.agg.total - base.total) * 100).toFixed(1)}</b> نقطة مئوية.${shiftText(r, base)}` : ''}</div>`).join('');
    const head = ['السيناريو', 'ΔT', 'ΔP%', 'الانخفاض الكلي %', 'حرارة %', 'ماء %', 'صقيع %', 'أدنى %', 'أعلى %', 'طول الموسم يوم', 'أيام الأطوار', 'ETc مم', 'ETc المعدّل مم', 'مطر مم', 'ري إجمالي مم'];
    const fx = v => (v * 100).toFixed(1);
    const rows = ev.results.map(r => { const a = r.agg; return [r.scenario.name, r.scenario.dT, r.scenario.dRain, ...(a ? [fx(a.total), fx(a.attrib.heat), fx(a.attrib.water), fx(a.attrib.frost), fx(a.min), fx(a.max), f(a.len, 0), a.stageLen.map(x => x.toFixed(0)).join('/'), f(a.ETc, 0), f(a.ETcAdj, 0), f(a.P, 0), f(a.Igross, 0)] : Array(12).fill('—'))].map(String); });
    html += table(head, rows.map(c => ({ cells: c })));
    const dh = ['الموسم', 'الأساس %', ...scenarios.slice(1).map(x => x.name + ' %')];
    const drows = ev.seasons.map((sw, i) => [sw, ...ev.results.map(r => r.seasons[i] ? fx(r.seasons[i].total) : '—')]);
    html += `<details><summary>تفصيل المواسم</summary>${table(dh, drows.map(c => ({ cells: c })))}</details><button class="primary" id="export">💾 تصدير النتائج</button>`;
    return { html, exported: { name: 'climate', head, rows, info: [...data.info, ...fieldInfo(fld), ...notes.map(n => ['تنبيه', n])] } };
  }

  const fieldInfo = fld => [['المحصول', crop().name], ['معاملات الماء', G.Crops.CROPS[$('waterKey').value].name], ['تاريخ الزراعة', fld.sowing],
    ['الإحداثيات', `${fld.lat}, ${fld.lon}`], ['التربة', fld.soil.name], ['نقص الرطوبة عند الزراعة %', $('depletion').value], ['نمط الري', $('mode').selectedOptions[0].text]];

  async function runForecast() {
    const fld = field(), cr = crop(), now = today(), notes = [];
    const watch = numberOrNull('frostWatch'), danger = numberOrNull('frostDanger');
    if (watch === null || danger === null) throw new Error('أدخل حدي الصقيع');
    // التاريخ: من الزراعة حتى أمس
    let history = [], info = [];
    if (fld.sowing < now) {
      try {
        let data;
        if (source() === 'nasa') data = await nasaQuery(fld, fld.sowing, C.addDays(now, -1));
        else { refreshStation(); data = stationData(); }
        history = data.days.filter(d => d.date >= fld.sowing && d.date < now); info = data.info; notes.push(...data.notes);
      } catch (e) { notes.push('البيانات التاريخية: ' + e.message); }
    }
    const lastHist = history.length ? history[history.length - 1].date : C.addDays(fld.sowing, -1);
    const gap = Math.round((Date.parse(now) - Date.parse(lastHist)) / 864e5) - 1;
    const got = await G.Sources.forecast(fld.lat, fld.lon, Math.min(92, Math.max(0, gap)));
    const om = got.days;
    if (got.note) notes.push(got.note);
    if (om.length && om[0].date > C.addDays(lastHist, 1) && history.length) notes.push('توجد أيام مفقودة بين البيانات التاريخية والتوقعات: توصية الري قد تكون خاطئة.');
    const future = om.filter(d => d.date >= now);
    if (!future.length) throw new Error('لم تصل أيام توقع');
    const weather = history.concat(om.filter(d => d.date > lastHist));
    if (gap > 0) info.push(['سد الفجوة', `حتى ${Math.min(gap, 92)} يوماً من تحليل النموذج (${got.source})`]);
    info.push(['التوقعات', `${got.source}: ${future[0].date} → ${future[future.length - 1].date}`]);

    const season = C.seasonStatus(cr.calendar, +now.slice(5, 7));
    let wb = null;
    if (fld.sowing > now) notes.push('تاريخ الزراعة في المستقبل: لا موازنة مائية بعد.');
    else if (gap > 92) notes.push('الفجوة بين البيانات التاريخية واليوم تتجاوز 92 يوماً: لا يمكن حساب الموازنة. استخدم بيانات ناسا أو ملفاً أحدث.');
    else wb = balance(weather, fld, notes);

    const w = C.warnings(future, cr, { watch, danger });
    let html = infoBlock(info, notes);
    if (season !== 'in') html += note('warn', season === 'pre' ? `📅 ${esc(cr.name)}: قبل موسم الزراعة. النتائج للتخطيط فقط.`
      : `⛔ ${esc(cr.name)}: خارج الموسم حسب التقويم الزراعي. لا توصية ري؛ إنذارات الطقس معروضة للمعلومة.`);

    // خلاصة الإنذار
    const lines = [];
    if (w.frostDays) lines.push(`❄️ ${w.frostDays} يوم فيه خطر أو احتمال صقيع`);
    if (w.heatDays) lines.push(`🌡️ ${w.heatDays} يوم أعلى من المدى الحراري الأمثل`);
    w.waves.forEach(d => lines.push(`🔥 موجة حر (3 أيام متتالية فأكثر) تبدأ ${d}`));
    const worst = Math.max(...w.list.map(x => x.sev));
    html += note(worst === 2 ? 'bad' : worst === 1 ? 'warn' : 'ok', lines.length ? lines.map(esc).join('<br>') : '✅ لا إنذار صقيع أو حرارة خلال أيام التوقع.');

    // توصية الري
    if (wb && season === 'in') {
      const t = wb.recommendation.today, a = wb.recommendation.alert;
      let text, kind = 'ok';
      if (t.action === 'harvested') text = 'انتهى موسم المحصول حسب مراحل النمو: لا توصية ري.';
      else if (fld.irrigation.mode === 'rainfed') { kind = t.action === 'irrigate' ? 'warn' : 'ok'; text = t.action === 'irrigate' ? '💧 زراعة بعلية: المحصول تحت إجهاد مائي أو على حدّه.' : '💧 زراعة بعلية: رطوبة التربة فوق حد الإجهاد.'; }
      else if (t.action === 'irrigate') { kind = 'bad'; text = `💧 اروِ الآن: صافي ${t.netMm} مم، إجمالي ${t.grossMm} مم (${t.m3PerDunum} م³/دونم).`; }
      else if (a && a.plan.length) { kind = 'warn'; text = '💧 ريات متوقعة: ' + a.plan.map(p => `${p.date}: ${p.grossMm} مم${p.weak ? ' (تقدير ضعيف)' : ''}`).join('، '); }
      else if (a && a.firstNeedDate) { kind = 'warn'; text = `💧 يُتوقع أن تحتاج للري في ${a.firstNeedDate}.`; }
      else if (a && a.weakNeedDate) text = `💧 لا حاجة للري قريباً؛ تقدير ضعيف لحاجة في ${a.weakNeedDate}.`;
      else text = '💧 لا حاجة للري خلال أيام التوقع.';
      html += note(kind, esc(text));
    }

    const byDate = new Map((wb ? wb.days : []).map(d => [d.Date, d]));
    const head = ['التاريخ', 'عظمى', 'صغرى', 'إشعاع', 'مطر', 'احتماله %', 'ET0', 'ETc', 'Ks', 'حراري', 'إشعاعي', 'مائي', 'كلي', 'إنذار الطقس'];
    const rows = future.map((d, i) => {
      const b = byDate.get(d.date), h = C.heatStress(d.tmin, d.tmax, cr), r = Number.isFinite(d.rs) ? C.radStress(d.rs, cr) : 0,
        ws = b && b.Stage < 4 && !b.MissingWeather ? 1 - b.Ks : null, total = C.totalStress(h, r, ws ?? 0);
      return { cls: `fc ${w.list[i].sev ? 'sev' + w.list[i].sev : ''}`, cells: [d.date + (d.weak ? ' *' : ''), f(d.tmax), f(d.tmin), f(d.rs), f(d.rain), f(d.rainProb, 0), f(d.et0, 2),
        b && b.Stage < 4 ? f(b.ETc, 2) : '—', b && b.Stage < 4 ? f(b.Ks, 2) : '—', pct(h), pct(r), pct(ws), pct(total), w.list[i].flags.map(x => x.text).join('، ') || 'آمن'] };
    });
    html += table(head, rows) + '<p class="hint">* تقدير ضعيف الدقة (بعد اليوم الخامس).</p><button class="primary" id="export">💾 تصدير النتائج</button>';
    return { html, exported: { name: 'forecast', head, rows: rows.map(r => r.cells), info: [...info, ...fieldInfo(fld), ...notes.map(n => ['تنبيه', n])] } };
  }

  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  // القيم الرقمية تبقى أرقاماً في Excel
  const typed = v => /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : /^-?\d+(\.\d+)?%$/.test(v) ? Number(v.slice(0, -1)) / 100 : v;
  function doExport() {
    if (!exported) return;
    const name = `gcsar_${exported.name}_${today()}`;
    if (window.XLSX) {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([exported.head, ...exported.rows.map(r => r.map(typed))]), 'النتائج');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(exported.info), 'المصدر');
      XLSX.writeFile(wb, name + '.xlsx');
    } else {
      const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      download(name + '.csv', [exported.head, ...exported.rows, [], ...exported.info].map(r => r.map(q).join(',')).join('\n'));
    }
  }

  // ---------- التهيئة
  options($('crop'), C.CROPS.map((c, i) => [i, c.name]));
  $('location').innerHTML = LOC_GROUPS.map(([g, list]) => (g ? `<optgroup label="${esc(g)}">` : '') + list.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('') + (g ? '</optgroup>' : '')).join('');
  options($('soil'), Object.entries(G.Soils.SOILS).map(([k, v]) => [k, v.name])); $('soil').value = 'loam';
  options($('system'), Object.entries(G.Soils.SYSTEMS).map(([k, v]) => [k, v.name]));
  const setLocation = () => { const l = LOCATIONS.get($('location').value); if (l) { $('lat').value = l[1]; $('lon').value = l[2]; $('elev').value = ''; } };
  $('location').onchange = setLocation; setLocation();
  $('lat').oninput = $('lon').oninput = () => { $('location').value = ''; };
  $('crop').onchange = onCrop; $('waterKey').onchange = onWater; onCrop();
  $('mode').onchange = () => { $('eventsBox').hidden = $('mode').value === 'rainfed'; };
  document.querySelectorAll('input[name=source]').forEach(r => r.onchange = () => { $('nasaBox').hidden = source() !== 'nasa'; $('stationBox').hidden = source() !== 'station'; });
  $('setup').addEventListener('change', e => { if (e.target.id !== 'file') clearResults(); });
  $('file').onchange = e => readFile(e.target.files[0]);
  $('template').onclick = () => download('station_template.csv', 'date,tmin,tmax,rs,rain,u2,rhmin,rhmax,et0\n');
  $('start').value = C.addDays(today(), -120); $('end').value = C.addDays(today(), -7);
  let modeChosen = false;   // لا نغيّر نمط الري إذا اختاره المستخدم
  $('mode').addEventListener('change', () => { modeChosen = true; });
  document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
    document.querySelectorAll('nav button').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', x === b); });
    document.querySelectorAll('.tab').forEach(s => { s.hidden = s.id !== b.dataset.tab; });
    if (!modeChosen) $('mode').value = b.dataset.tab === 'analyzer' || b.dataset.tab === 'climate' ? 'scheduled' : 'actual';
    $('eventsBox').hidden = $('mode').value === 'rainfed';
    $('setup').hidden = b.dataset.tab === 'about'; clearResults();
  });
  $('check').onclick = async () => {
    $('check').disabled = true; $('checkResult').innerHTML = note('', '⏳ جاري الفحص...');
    const list = await G.Sources.check();
    $('checkResult').innerHTML = note(list.every(x => x.ok) ? 'ok' : 'warn',
      list.map(x => `${x.ok ? '✅' : '❌'} <bdi dir="ltr">${esc(x.host)}</bdi>: ${esc(x.message)}`).join('<br>') +
      (list.some(x => x.ok) ? '' : '<br>لا يصل أي خادم: تأكد من الإنترنت، وافتح الملف بعد تنزيله في متصفح Chrome أو Edge أو Firefox، لا داخل نافذة المعاينة.'));
    $('check').disabled = false;
  };
  // حفظ آخر إعدادات (اختياري: يعمل التطبيق بدونه)
  const KEEP = ['crop', 'waterKey', 'sowing', 'location', 'lat', 'lon', 'elev', 'soil', 'depletion', 'mode', 'system', 'siteType', 'windFactor', 'rain', 'frostWatch', 'frostDanger', 'events'];
  try {
    const saved = JSON.parse(localStorage.getItem('gcsar.form.v1') || 'null');
    if (saved) {
      if (saved.crop !== undefined) { $('crop').value = saved.crop; onCrop(); }
      KEEP.forEach(k => { if (saved[k] !== undefined && k !== 'crop' && $(k)) $(k).value = saved[k]; });
      if (saved.mode) { modeChosen = true; $('eventsBox').hidden = $('mode').value === 'rainfed'; }
    }
  } catch (e) { }
  document.addEventListener('change', () => { try { localStorage.setItem('gcsar.form.v1', JSON.stringify(Object.fromEntries(KEEP.map(k => [k, $(k).value])))); } catch (e) { } });
  $('runForecast').onclick = () => run('forecast');
  $('runAnalysis').onclick = () => run('analysis');
  $('runClimate').onclick = () => run('climate');
})();
