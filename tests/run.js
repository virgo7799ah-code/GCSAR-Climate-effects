/* node tests/run.js */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
for (const f of ['engine/fao56', 'engine/crops', 'engine/soils', 'engine/waterbalance', 'engine/correction', 'core'])
  vm.runInThisContext(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'), { filename: f });
const { Core: C, Crops, Soils, WaterBalance, Correction } = globalThis.GCSAR;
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
test('الواجهة: كل مواقع القائمة داخل سورية وكل معادلة مذكورة موجودة', () => {
  const ui = fs.readFileSync(path.join(root, 'js/ui.js'), 'utf8'), html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const pts = [...ui.matchAll(/\["[\w-]+",\s*"[^"]+",\s*([\d.]+),\s*([\d.]+)\]/g)].map(m => [+m[1], +m[2]]);
  assert.strictEqual(pts.length, 20);
  pts.forEach(([la, lo]) => assert(la >= 32 && la <= 37.5 && lo >= 35.5 && lo <= 42.5));
  assert.strictEqual((html.match(/<summary>/g) || []).length, 11);
});
console.log(`${n} tests passed`);
