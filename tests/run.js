/* node tests/run.js */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
for (const f of ['engine/fao56', 'engine/crops', 'engine/soils', 'engine/waterbalance', 'engine/correction', 'core', 'climate'])
  vm.runInThisContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), { filename: f });
const G = globalThis.GCSAR, { Core: C, Crops, Soils, WaterBalance, Correction } = G;
let n = 0; const test = (name, fn) => { fn(); n++; console.log('PASS ', name); };

test('تصحيح ناسا: 50 حالة مرجعية', () => {
  const eng = Correction.engine(JSON.parse(fs.readFileSync(path.join(__dirname, 'correction_coefficients.json'), 'utf8')));
  for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, 'correction_parity_cases.json'), 'utf8'))) {
    const s = c.site, r = eng.correct({ lat: s.lat, lon: s.lon, elevationM: s.elev, siteType: s.site_type, measuredWindFactor: s.measured }, c.day);
    assert(Math.abs(r.et0 - c.expected.et0) < 1e-9);
  }
});
test('كل محصول مرتبط بمعاملات ماء موجودة وتقويم', () => {
  assert.strictEqual(C.CROPS.length, 20);
  for (const c of C.CROPS) { c.water.forEach(k => assert(Crops.CROPS[k], k)); assert(['in', 'pre', 'out'].includes(C.seasonStatus(c.calendar, 12))); }
});
test('يوم جاف مع تربة رطبة لا يعطي إجهاداً', () => assert.strictEqual(C.totalStress(0, 0, 0), 0));
test('الإنذار يرصد الصقيع وموجة الحر', () => {
  const wheat = C.CROPS[0];
  const d = (i, tmin, tmax) => ({ date: C.addDays('2026-01-01', i), tmin, tmax });
  const w = C.warnings([d(0, -3, 8), d(1, 1.5, 10), d(2, 10, 20), d(3, 10, 21), d(4, 12, 30)], wheat);
  assert.strictEqual(w.frostDays, 2); assert.strictEqual(w.list[0].sev, 2); assert.strictEqual(w.list[1].sev, 1);
  assert.deepStrictEqual(w.waves, ['2026-01-03']); assert.strictEqual(w.list[4].sev, 2);
});
test('قراءة ملف المحطة ترفض الصفوف الخاطئة وتقرأ تاريخ Excel', () => {
  const r = C.parseStation([['date', 'tmin', 'tmax', 'rs', 'rain'], ['2026-01-01', 2, 12, 10, 0], [46024, 3, 13, 11, 5],
    ['2026-01-03', 20, 10, 9, 0], ['2026-01-04', '', 10, 9, 0], ['x', 1, 2, 3, 4], ['2026-02-30', 1, 2, 3, 4], ['2026-01-01', 1, 2, 3, 4]], { lat: 34, elevationM: 500 });
  assert.strictEqual(r.days.length, 2); assert.strictEqual(r.errors.length, 5); assert.strictEqual(r.days[1].date, '2026-01-02'); assert(!r.hasEt0);
});
test('ET0 للمحطة تُحسب من الرياح والرطوبة (مثال FAO-56 رقم 18)', () => {
  const r = C.parseStation([['date', 'tmin', 'tmax', 'rs', 'u2', 'rhmin', 'rhmax'], ['2026-07-06', 12.3, 21.5, 22.07, 2.078, 63, 84]], { lat: 50.8, elevationM: 100 });
  assert(Math.abs(r.days[0].et0 - 3.88) < 0.02);
});
test('التحليل: البعلي الجاف يُجهد، والمجدول أقل إجهاداً', () => {
  const weather = Array.from({ length: 120 }, (_, i) => ({ date: C.addDays('2026-04-01', i), tmin: 16, tmax: 30, rs: 22, rain: 0, et0: 6 }));
  const go = mode => {
    const wb = WaterBalance.run({ crop: Crops.get('tomato'), soil: { ...Soils.SOILS.loam, initialDepletionFrac: 0, subsoilDepletionFrac: 0 },
      irrigation: { mode, efficiency: 0.9, maxNetMm: 20 }, sowingDate: '2026-04-01', endDate: '2026-07-29', weather });
    return C.analyze(weather, C.CROPS[6], wb);
  };
  const dry = go('rainfed'), wet = go('scheduled');
  assert(dry.summary.water > 0.2); assert(wet.summary.water < 0.02); assert.strictEqual(wet.rows[0].water, 0);
});
test('المناخ: السيناريو الصفري هوية، والحصص تجمع الفقد الكلي', () => {
  const Cl = G.Climate, mk = (y, m) => Array.from({ length: 220 }, (_, i) => ({ date: C.addDays(`${y}-${m}`, i), tmin: 12, tmax: 26, rs: 20, rain: i % 9 === 0 ? 8 : 0, et0: 4, u2: 2, tdew: 8 }));
  const days = mk(2023, '11-20'), site = { lat: 35, lon: 38, elevationM: 300 };
  assert.strictEqual(Cl.scenarioDays(days, { dT: 0, dRain: 0 }, site).days, days);
  const ctx = { waterCrop: Crops.get('wheat'), soil: { ...Soils.SOILS.loam, initialDepletionFrac: 0.3, subsoilDepletionFrac: 0.3 }, irrigation: { mode: 'rainfed', efficiency: 0.9, maxNetMm: 20 },
    cropC: C.CROPS[0], params: {}, site };
  const r = Cl.runSeason(days, '2023-11-20', ctx); assert(r.ok, r.skip);
  assert(Math.abs(r.attrib.heat + r.attrib.water + r.attrib.frost - r.total) < 1e-9);
  assert(r.total >= 0 && r.total <= 1);
});
test('المناخ: الاحترار يرفع فقد الحرارة وجفاف المطر يرفع فقد الماء، والري المجدول بلا فقد مائي', () => {
  const Cl = G.Climate, days = Array.from({ length: 220 }, (_, i) => ({ date: C.addDays('2023-11-20', i), tmin: 12, tmax: 26, rs: 20, rain: i % 9 === 0 ? 8 : 0, et0: 4, u2: 2, tdew: 8 }));
  const site = { lat: 35, lon: 38, elevationM: 300 }, soil = { ...Soils.SOILS.loam, initialDepletionFrac: 0.3, subsoilDepletionFrac: 0.3 };
  const ctx = mode => ({ waterCrop: Crops.get('wheat'), soil, irrigation: { mode, efficiency: 0.9, maxNetMm: 20 }, cropC: C.CROPS[0], params: {}, site });
  const ev = Cl.evaluate(days, [{ dT: 0, dRain: 0 }, { dT: 4, dRain: 0 }, { dT: 0, dRain: -50 }], ['2023-11-20'], ctx('rainfed'));
  const [b, w, d] = ev.results.map(x => x.agg); assert(b && w && d);
  assert(w.L.heat > b.L.heat); assert(d.L.water >= b.L.water); assert(w.total >= b.total && d.total >= b.total);
  const sch = Cl.evaluate(days, [{ dT: 0, dRain: 0 }], ['2023-11-20'], ctx('scheduled')).results[0].agg; assert(sch.L.water < 0.02);
});
test('المناخ: الأطوار حرارية — الاحترار يقصّر الموسم، والمحصول ذو الأطوار بالأيام يحافظ على طوله في الأساس', () => {
  const Cl = G.Climate, site = { lat: 35, lon: 38, elevationM: 300 }, soil = { ...Soils.SOILS.loam, initialDepletionFrac: 0.3, subsoilDepletionFrac: 0.3 };
  const days = Array.from({ length: 300 }, (_, i) => ({ date: C.addDays('2023-12-15', i), tmin: 8 + i / 20, tmax: 18 + i / 20, rs: 18, rain: i % 7 === 0 ? 6 : 0, et0: 3, u2: 2, tdew: 5 }));
  const ctx = key => ({ waterCrop: Crops.get(key), soil, irrigation: { mode: 'scheduled', efficiency: 0.9, maxNetMm: 20 }, cropC: C.CROPS[0], params: {}, site });
  const lens = key => Cl.evaluate(days, [{ dT: 0, dRain: 0 }, { dT: 3, dRain: 0 }], ['2023-12-15'], ctx(key)).results.map(r => r.agg.len);
  const days0 = Crops.get('chickpea').stageDays.reduce((a, b) => a + b, 0);
  const [b, w] = lens('chickpea'); assert(Math.abs(b - days0) <= 1, `${b} vs ${days0}`); assert(w < b);
  const [b2, w2] = lens('wheat'); assert(w2 < b2);
  const th = Cl.thermalLimits(Crops.get('chickpea'), days, ['2023-12-15']); assert.strictEqual(th.mode, 'baseline'); assert(th.limits.iniEnd < th.limits.devEnd && th.limits.midEnd < th.limits.lateEnd);
  assert.strictEqual(Cl.thermalLimits(Crops.get('wheat'), days, []).mode, 'crop');
  assert.strictEqual(Cl.thermalLimits(Crops.get('wheat'), days, [], [100, 200, 300, 400]).mode, 'user');
});
test('المناخ: افتراض الرطوبة — الرطوبة النسبية الثابتة ترفع ET0 أقل من نقطة الندى الثابتة، وRHmin تتسق، وKy من جدول المحصول', () => {
  const Cl = G.Climate, site = { lat: 35, lon: 38, elevationM: 300 };
  const days = Array.from({ length: 30 }, (_, i) => ({ date: C.addDays('2023-06-01', i), tmin: 18, tmax: 34, rs: 26, rain: 0, et0: 6, u2: 2, tdew: 10, rhmin: 30 }));
  const et = m => Cl.scenarioDays(days, { dT: 3, dRain: 0 }, site, { humidity: m }).days[0];
  const a = et('rh'), b = et('tdew'); assert(a.et0 > days[0].et0 - 0.5); assert(a.et0 < b.et0, `${a.et0} < ${b.et0}`);
  assert(a.rhmin > b.rhmin && Math.abs(a.rhmin - 30) < 8, `${a.rhmin}/${b.rhmin}`); assert(a.tdew > days[0].tdew);
  assert.strictEqual(Cl.kyFor({ key: 'wheat', ky: 1.05 }).ky, 1.05); assert.strictEqual(Cl.kyFor({ key: 'potato', ky: null }).ky, 1.1); assert.strictEqual(Cl.kyFor({ key: 'olive', ky: null }).ky, 1);
});
test('رقم الإصدار في الصفحة يطابق ملف VERSION وملف dist محدّث', () => {
  const v = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(), h = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert(h.includes(`<span id="ver">الإصدار ${v}</span>`));
  const d = path.join(root, 'dist/GCSAR.html'); if (fs.existsSync(d)) assert(fs.readFileSync(d, 'utf8').includes(`الإصدار ${v}</span>`));
});
test('الواجهة: كل مواقع القائمة داخل سورية وكل معادلة مذكورة موجودة', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const pts = [...ui.matchAll(/\["[\w-]+",\s*"[^"]+",\s*([\d.]+),\s*([\d.]+)\]/g)].map(m => [+m[1], +m[2]]);
  assert.strictEqual(pts.length, 20);
  pts.forEach(([la, lo]) => assert(la >= 32 && la <= 37.5 && lo >= 35.5 && lo <= 42.5));
  assert.strictEqual((html.match(/<summary>/g) || []).length, 13);
});
console.log(`${n} tests passed`);
