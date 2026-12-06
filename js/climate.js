/* GCSAR.Climate — سيناريوهات التغير المناخي ونسبة الانخفاض المحتمل في الإنتاجية عن الغلة المحتملة.
 * الغلة المحتملة = غلة موسم بلا إجهاد. الناتج نسبة فقد، لا رقم غلة.
 *
 * السيناريو (طريقة الفروق Delta): تُعاد حسابات موسم مرصود بعد إضافة ΔT إلى Tmin وTmax وضرب المطر في (1 + ΔP).
 *   ET0 يُعاد بنمان–مونتيث بالحرارة الجديدة مع ثبات ضغط البخار الفعلي ea (Tdew ثابتة)؛ وإذا غابت المركّبات: نسبة (T̄+ΔT+17.8)/(T̄+17.8).
 * الفقد بكل عامل (مضروباً لا مجموعاً):
 *   حرارة عالية:  L_h = β · Σ w_s·S_hot / Σ w_s          S_hot = (T̄ − Topt,high)/(Tmax − Topt,high) محصورة في [0,1]
 *   إجهاد مائي:   L_w = Ky · (1 − ETc,adj/ETc)           (FAO-33، موسمي)
 *   صقيع:         L_f = Σ_أيام sev · γ_s                  sev = 1 إذا Tmin ≤ حد الضرر (افتراضي −2°م)، وإلا وزن المراقبة (صفر افتراضياً)
 *   RY = (1−L_h)(1−L_w)(1−L_f)    الفقد الكلي = 1 − RY
 *   حصة كل عامل = الفقد الكلي × ln(1−L_i) / Σ ln(1−L_j)   (مجموع الحصص = الفقد الكلي تماماً)
 * معاملات الحساسية قيم أولية تحتاج معايرة حقلية. */
(function (root) {
  'use strict';
  const G = root.GCSAR = root.GCSAR || {};
  const DEFAULTS = { heatBeta: 1, heatW: [0.5, 1, 2, 1], frostDanger: -2, frostWatch: 0, watchWeight: 0, frostLoss: [0, 0.005, 0.05, 0.02], ky: 1 };
  const clamp01 = x => Math.max(0, Math.min(1, x));
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

  const hotStress = (tmin, tmax, c) => { const t = (tmin + tmax) / 2; if (t <= c.toptHigh) return 0; if (t >= c.tmax) return 1; const r = c.tmax - c.toptHigh; return r <= 0 ? 1 : (t - c.toptHigh) / r; };

  /** ET0 بنمان–مونتيث لمركّبات يوم (tdew, rs, u2) عند حرارة معينة؛ ea ثابتة = e°(Tdew) */
  function pmEt0(d, tmin, tmax, site) {
    const F = G.Correction.fao, ra = F.extraterrestrial(G.Correction.doyOf(d.date), site.lat).ra, rso = F.clearSky(ra, site.elevationM);
    const t = F.pmTerms(tmax, tmin, F.es(Math.min(d.tdew, tmin)), d.rs, d.u2, rso, site.elevationM);
    return t.radiative + t.aerodynamic;
  }

  /** sc = { dT (°م), dRain (%) }  → { days, approx } */
  function scenarioDays(days, sc, site) {
    const dT = +sc.dT || 0, dR = +sc.dRain || 0; if (!dT && !dR) return { days, approx: 0 };
    let approx = 0;
    const out = days.map(d => {
      const tmin = d.tmin + dT, tmax = d.tmax + dT, rain = Number.isFinite(d.rain) ? Math.max(0, d.rain * (1 + dR / 100)) : d.rain;
      let et0 = d.et0;
      if (dT && Number.isFinite(d.et0)) {
        if ([d.tdew, d.rs, d.u2].every(Number.isFinite)) et0 = Math.max(0, pmEt0(d, tmin, tmax, site));
        else { const t = (d.tmin + d.tmax) / 2; et0 = d.et0 * (t + dT + 17.8) / (t + 17.8); approx++; }
      }
      return { ...d, tmin, tmax, rain, et0, et0Unc: undefined };
    });
    return { days: out, approx };
  }

  /** ctx = { waterCrop, soil, irrigation, cropC (حدود الحرارة), params, site } */
  function runSeason(days, sowing, ctx) {
    const w = days.filter(d => d.date >= sowing);
    if (!w.length || w[0].date > addDays(sowing, 5)) return { ok: false, skip: 'لا بيانات عند الزراعة' };
    const out = G.WaterBalance.run({ crop: ctx.waterCrop, soil: ctx.soil, irrigation: ctx.irrigation, sowingDate: w[0].date, endDate: w[w.length - 1].date, weather: w });
    const last = out.days[out.days.length - 1];
    if (!last || last.Stage < 4) return { ok: false, skip: 'الموسم لم ينتهِ في البيانات' };
    const gaps = out.summary.missing + out.forecast.missing; if (gaps > 2) return { ok: false, skip: `${gaps} يوماً مفقوداً` };
    const P = { ...DEFAULTS, ...ctx.params }, byDate = new Map(w.map(d => [d.date, d])), sd = out.days.filter(d => d.Stage < 4);
    let sw = 0, hs = 0, lf = 0; const hSt = [0, 0, 0, 0], fSt = [0, 0, 0, 0], wSt = [0, 0, 0, 0]; let deficit = 0;
    for (const b of sd) {
      const d = byDate.get(b.Date); if (!d) continue; const st = b.Stage;
      const s = hotStress(d.tmin, d.tmax, ctx.cropC), ww = P.heatW[st]; sw += ww; hs += ww * s; hSt[st] += ww * s;
      const sev = d.tmin <= P.frostDanger ? 1 : d.tmin <= P.frostWatch ? P.watchWeight : 0, l = sev * P.frostLoss[st]; lf += l; fSt[st] += l;
      const def = Math.max(0, b.ETc - b.ETcAdj); deficit += def; wSt[st] += def;
    }
    const L = { heat: clamp01(P.heatBeta * (sw ? hs / sw : 0)), water: clamp01(P.ky * (1 - out.summary.ETcAdjOverETc)), frost: clamp01(lf) };
    const keep = (1 - L.heat) * (1 - L.water) * (1 - L.frost), total = 1 - keep, lg = x => -Math.log(1 - Math.min(x, 0.999999));
    const sum = lg(L.heat) + lg(L.water) + lg(L.frost);
    const attrib = sum > 0 ? { heat: total * lg(L.heat) / sum, water: total * lg(L.water) / sum, frost: total * lg(L.frost) / sum } : { heat: 0, water: 0, frost: 0 };
    const share = a => { const t = a.reduce((x, y) => x + y, 0); return t > 0 ? a.map(x => x / t) : [0, 0, 0, 0]; };
    return { ok: true, sowing: w[0].date, end: sd.length ? sd[sd.length - 1].Date : last.Date, len: sd.length, ETc: out.summary.ETc, ETcAdj: out.summary.ETcAdj, P: out.summary.P, Igross: out.summary.Igross,
      L, total, attrib, stages: { heat: share(hSt), water: share(wSt), frost: share(fSt) } };
  }

  function aggregate(seasons) {
    if (!seasons.length) return null;
    const m = f => mean(seasons.map(f)), shares = k => [0, 1, 2, 3].map(i => mean(seasons.filter(s => s.attrib[k] > 0).map(s => s.stages[k][i])));
    const totals = seasons.map(s => s.total);
    return { n: seasons.length, total: m(s => s.total), min: Math.min(...totals), max: Math.max(...totals), L: { heat: m(s => s.L.heat), water: m(s => s.L.water), frost: m(s => s.L.frost) },
      attrib: { heat: m(s => s.attrib.heat), water: m(s => s.attrib.water), frost: m(s => s.attrib.frost) },
      stages: { heat: shares('heat'), water: shares('water'), frost: shares('frost') }, len: m(s => s.len), ETc: m(s => s.ETc), ETcAdj: m(s => s.ETcAdj), P: m(s => s.P), Igross: m(s => s.Igross) };
  }

  /** scenarios[0] هو الأساس (0,0). المواسم الصالحة تُحدَّد على الأساس وتُستخدم لكل السيناريوهات. */
  function evaluate(days, scenarios, sowings, ctx, maxSeasons = 10) {
    const valid = [], skipped = [];
    for (const s of sowings) { const r = runSeason(days, s, ctx); if (r.ok) valid.push(s); else skipped.push({ sowing: s, reason: r.skip }); }
    const use = valid.slice(-maxSeasons);
    const results = scenarios.map(sc => {
      const { days: sd, approx } = scenarioDays(days, sc, ctx.site);
      const seasons = use.map(s => runSeason(sd, s, ctx)).filter(r => r.ok);
      return { scenario: sc, approx, seasons, agg: aggregate(seasons) };
    });
    return { results, skipped, seasons: use };
  }

  G.Climate = { DEFAULTS, hotStress, pmEt0, scenarioDays, runSeason, aggregate, evaluate };
})(typeof window !== 'undefined' ? window : globalThis);
