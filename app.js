/* Aves campo: captura por voz para monitoreo biológico. Todo se guarda en el teléfono. */
(() => {
'use strict';
const VERSION = '1.0.0';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
const phon = s => norm(s).replace(/ph/g, 'f').replace(/v/g, 'b').replace(/z/g, 's').replace(/c([ei])/g, 's$1').replace(/qu([ei])/g, 'k$1').replace(/c/g, 'k').replace(/ll/g, 'y').replace(/(^|[^ks])h/g, '$1').replace(/x/g, 'ks').replace(/gu([ei])/g, 'g$1').replace(/ñ/g, 'n').replace(/([a-z])\1+/g, '$1').replace(/y\b/g, 'i').replace(/us\b/g, 'os');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const VEG_DEF = ['Bosque tropical perennifolio', 'Bosque tropical subcaducifolio', 'Bosque tropical caducifolio', 'Bosque espinoso', 'Pastizal', 'Matorral xerófilo', 'Bosque de Quercus', 'Bosque de coníferas', 'Bosque mesófilo de montaña', 'Vegetación acuática y subacuática', 'Manglar', 'Palmar', 'Vegetación de dunas costeras'].join('\n');
const LK = 'avescampo-v1';
const ALIAS_DEF = "pichichi = Pijije Alas Blancas\npijije = Pijije Alas Blancas\nzanate = Zanate Mayor\nclarinero = Zanate Mayor\nzopilote = Zopilote Común\naura = Zopilote Aura\ntucán = Tucán Pico Canoa\npea = Chara Pea\ncheje = Carpintero Cheje\nguaco = Halcón Guaco\npijuy = Garrapatero Pijuy\npucuyo = Chotacabras Pauraque\ncojolita = Pava Cojolita\nhuilota = Huilota Común\ngarza garrapatera = Garza Ganadera\ngavilán caminero = Aguililla Caminera\nquebrantahuesos = Caracara Quebrantahuesos\nluis = Luis Bienteveo\npájaro reloj = Momoto Cejas Azules\ntoh = Momoto Cejas Azules\ncardenalito = Papamoscas Cardenalito";

/* ---------- estado ---------- */
let S = { recs: [], cfg: { anp: '', muni: '', loc: '', transecto: '', obsr: '', tipoT: 'Terrestre', utmx: '', utmy: '', veg: '', treg: 'V', auto: true }, alias: ALIAS_DEF, veg: VEG_DEF, base: null, tpl: null };
try { const o = JSON.parse(localStorage.getItem(LK) || 'null'); if (o) { S = Object.assign(S, o); S.cfg = Object.assign({}, { tipoT: 'Terrestre', treg: 'V', auto: true }, o.cfg); } } catch (e) { }
let saveFail = false;
const save = () => { try { localStorage.setItem(LK, JSON.stringify(S)); saveFail = false; } catch (e) { if (!saveFail) toast('¡No se pudo guardar en el teléfono! Descarga el Excel ya.'); saveFail = true; } };
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { }

const toast = m => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600); };
const ask = msg => new Promise(res => { const d = $('dlg'); $('dlgT').textContent = msg; d.returnValue = ''; d.onclose = () => res(d.returnValue === 'si'); d.showModal(); });

/* ---------- base de especies ---------- */
let BC, B, OUTC, SP = [], WORDS = new Map(), ALIAS = new Map();
const iC = n => BC.findIndex(c => norm(c) === norm(n));
function loadBase() {
  BC = (S.base && S.base.cols) || self.BASE_COLS; B = (S.base && S.base.rows) || self.BASE; OUTC = (S.tpl && S.tpl.cols) || self.SALIDA_COLS;
  const ic = iC('Nombre común'), is = iC('Nombre científico');
  SP = B.map((r, i) => { const names = [r[ic], r[is]].filter(Boolean).map(phon); return { i, c: String(r[ic] || '').trim(), s: String(r[is] || '').trim(), names, cmp: names.map(n => n.replace(/ /g, '')) }; });
  const cnt = new Map();
  SP.forEach(sp => new Set(phon(sp.c).split(' ').filter(w => w.length >= 4)).forEach(w => cnt.set(w, (cnt.get(w) || []).concat(sp.i))));
  WORDS = new Map([...cnt].filter(([, v]) => v.length === 1).map(([w, v]) => [w, v[0]]));
  ALIAS = new Map();
  for (const l of String(S.alias || '').split('\n')) {
    const [a, b] = l.split('='); if (!a || !b) continue;
    const t = norm(b), sp = SP.find(x => norm(x.c) === t || norm(x.s) === t) || (rank(t.split(' '))[0] || {}).sp;
    if (sp) ALIAS.set(phon(a), sp.i);
  }
  $('baseInfo').textContent = `${SP.length} especies${S.base ? ' (cargada por ti: ' + S.base.name + ')' : ' (original)'}`;
  $('tplInfo').textContent = `${OUTC.length} columnas${S.tpl ? ' (' + S.tpl.name + ')' : ' (Base_PARA_LLENAR original)'}`;
}

/* ---------- reconocimiento ---------- */
const lev = (a, b) => { const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n); let p = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[n]; };
const sim = (a, b) => { if (!a || !b) return 0; const M = Math.max(a.length, b.length); if (Math.abs(a.length - b.length) > M * .45) return 0; return 1 - lev(a, b) / M; };
function rank(tok) {
  const by = new Map();
  for (let k = Math.min(tok.length, 6); k >= 1; k--) {
    const t = phon(tok.slice(0, k).join(' ')), tc = t.replace(/ /g, ''); if (!t) continue;
    const put = (sp, sc) => { const b = by.get(sp.i); if (!b || sc > b.sc + .001) by.set(sp.i, { sp, sc, k }); };
    if (ALIAS.has(t)) put(SP[ALIAS.get(t)], 1);
    if (k === 1 && WORDS.has(t)) put(SP[WORDS.get(t)], .82);
    for (const sp of SP) {
      let sc = 0;
      sp.names.forEach((n, j) => { let v = Math.max(sim(t, n), sim(tc, sp.cmp[j])); if (v < .78 && t.length >= 4 && n.startsWith(t + ' ')) v = Math.max(v, .7); if (v > sc) sc = v; });
      if (sc > .4) put(sp, sc);
    }
  }
  return [...by.values()].sort((a, b) => b.sc - a.sc);
}
function matchSp(tok) {
  const r = rank(tok); if (!r.length) return null; const [a, b] = r;
  const tie = b && a.sc - b.sc < .03;
  if (a.sc >= .8 && !tie) return { ...a, sug: [] };
  return { ...a, low: true, sug: r.filter(x => x.sc >= .45).slice(0, 4).map(x => x.sp.i) };
}
const W = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintiun: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, quinientos: 500, mil: 1000 };
const numAt = (t, i) => { const a = t[i]; if (/^\d+$/.test(a)) return [+a, 1]; if (W[a] == null) return null; let v = W[a], k = 1; if (v >= 20 && v < 100 && v % 10 === 0 && t[i + 1] === 'y' && W[t[i + 2]] != null && W[t[i + 2]] < 10) { v += W[t[i + 2]]; k = 3; } return [v, k]; };
const FILL = new Set(['individuo', 'individuos', 'ind', 'ejemplar', 'ejemplares', 'aves', 'pajaros', 'de', 'y', 'registro']);
const VIS = /^(visual|visuales|vist[oa]s?)$/, AUD = /^(auditiv[oa]s?|escuchad[oa]s?|oid[oa]s?)$/;
function parse(raw) {
  let words = raw.trim().split(/\s+/), nt = words.map(norm), treg = null;
  const keep = []; nt.forEach((w, i) => { if (VIS.test(w)) treg = 'V'; else if (AUD.test(w)) treg = 'A'; else keep.push(i); });
  words = keep.map(i => words[i]); nt = keep.map(i => nt[i]);
  let ni = -1, nv = null, nk = 0;
  for (let i = 0; i < nt.length; i++) { const r = numAt(nt, i); if (r && !((nt[i] === 'un' || nt[i] === 'una') && i > 0 && !FILL.has(nt[i + 1] || ''))) { ni = i; [nv, nk] = r; break; } }
  let spTok, spW, rest;
  if (ni > 0) { spTok = nt.slice(0, ni); spW = words.slice(0, ni); rest = words.slice(ni + nk); }
  else if (ni === 0) { spTok = nt.slice(nk); spW = words.slice(nk); rest = []; }
  else { spTok = nt; spW = words; rest = []; }
  const m = matchSp(spTok);
  let sp = null, sug = [], extra = [], text = spW.join(' ');
  if (m && !m.low) { sp = m.sp.i; extra = spW.slice(m.k); if (ni === 0) { rest = extra; extra = []; } }
  else if (m) sug = m.sug;
  let obs = [...extra, ...rest]; while (obs.length && FILL.has(norm(obs[0]))) obs.shift();
  return { sp, sug, text, total: nv ?? 1, obs: obs.join(' '), treg };
}

/* ---------- registros ---------- */
let undoStack = [];
function handle(text) {
  const parts = String(text).split(/\s*(?:[.;]|\bsiguiente\b)\s*/i).filter(x => x.trim());
  parts.forEach(handle1);
}
function handle1(text) {
  const raw = text.trim(); if (!raw) return; const n = norm(raw); let m;
  if (/^(borrar|borra|eliminar) (el )?ultimo|^deshacer/.test(n)) { undo(); return; }
  if ((m = raw.match(/^\s*nota[:,]?\s+(.+)/i))) { const r = S.recs[S.recs.length - 1]; if (!r) { toast('No hay registro para la nota'); return; } r.obs = (r.obs ? r.obs + '; ' : '') + m[1]; commitEdit(r); toast('Nota agregada'); return; }
  if ((m = n.match(/^vegetacion (.+)$/))) { const v = bestVeg(m[1]); if (v) { setCfg('veg', v); toast('Vegetación: ' + v); } else toast('No reconocí ese tipo de vegetación'); return; }
  if ((m = n.match(/^transecto (.+)$/))) { setCfg('transecto', raw.replace(/^\s*\S+\s+/, '')); toast('Transecto ' + S.cfg.transecto); return; }
  if (/^(auditivo|visual)$/.test(n)) { setCfg('treg', n === 'auditivo' ? 'A' : 'V'); return; }
  const p = parse(raw), d = new Date(), c = S.cfg;
  const r = { id: 'r' + d.getTime().toString(36) + Math.random().toString(36).slice(2, 5), t: d.getTime(), sp: p.sp, row: p.sp != null ? B[p.sp].slice() : null, text: p.text, sug: p.sug,
    anp: c.anp, muni: c.muni, loc: c.loc, utmx: c.utmx, utmy: c.utmy, tipoT: c.tipoT, transecto: c.transecto, obsr: c.obsr,
    dia: d.getDate(), mes: MESES[d.getMonth()], anio: d.getFullYear(), treg: p.treg || c.treg, total: p.total, veg: c.veg, obs: p.obs, dictado: raw };
  S.recs.push(r); undoStack.push(r.id); save(); render();
  if (!c.utmx || !c.utmy) toast('Ojo: falta la UTM del punto');
}
function bestVeg(t) { const L = vegList(); let b = null, bs = 0; const pt = phon(t); for (const v of L) { const pv = phon(v); let s = Math.max(sim(pt, pv), pv.includes(pt) && pt.length >= 5 ? .85 : 0); if (s > bs) { bs = s; b = v; } } return bs >= .6 ? b : null; }
const vegList = () => String(S.veg || '').split('\n').map(x => x.trim()).filter(Boolean);
function commitEdit(r) { save(); render(); }
function undo() { let i = -1; while (undoStack.length && i < 0) { const id = undoStack.pop(); i = S.recs.findIndex(x => x.id === id); } if (i < 0) i = S.recs.length - 1; if (i < 0) { toast('Nada que deshacer'); return; } const [r] = S.recs.splice(i, 1); save(); render(); toast('Borrado: ' + nameOf(r)); }
const nameOf = r => r.row ? r.row[iC('Nombre común')] : r.text;
const sciOf = r => r.row ? r.row[iC('Nombre científico')] : '';
function setSpecies(r, i) { r.sp = i; r.row = B[i].slice(); r.sug = []; }

/* ---------- interfaz ---------- */
function setCfg(k, v) { S.cfg[k] = v; save(); syncCfg(); }
function syncCfg() {
  document.querySelectorAll('[data-c]').forEach(el => { if (document.activeElement !== el) el.value = S.cfg[el.dataset.c] || ''; });
  document.querySelectorAll('#tipoT button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.cfg.tipoT));
  document.querySelectorAll('#treg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S.cfg.treg));
  $('c-x').classList.toggle('warn', !S.cfg.utmx); $('c-y').classList.toggle('warn', !S.cfg.utmy);
  $('hdr').textContent = [S.cfg.anp, S.cfg.transecto && 'Transecto ' + S.cfg.transecto].filter(Boolean).join(' · ') || 'Monitoreo biológico';
}
function fillVeg() { const L = vegList(), cur = S.cfg.veg; $('c-veg').innerHTML = '<option value="">— elegir —</option>' + L.map(v => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('') + (cur && !L.includes(cur) ? `<option selected>${esc(cur)}</option>` : ''); }
document.querySelectorAll('[data-c]').forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { S.cfg[el.dataset.c] = el.value.trim(); save(); syncCfg(); }));
$('tipoT').onclick = e => { const b = e.target.closest('button'); if (b) setCfg('tipoT', b.dataset.v); };
$('treg').onclick = e => { const b = e.target.closest('button'); if (b) setCfg('treg', b.dataset.v); };
$('nuevoPunto').onclick = () => { S.cfg.utmx = ''; S.cfg.utmy = ''; save(); syncCfg(); $('c-x').focus(); };

const fkey = r => `${r.anio}-${String(MESES.indexOf(r.mes) + 1).padStart(2, '0')}-${String(r.dia).padStart(2, '0')}`;
const flabel = k => { const [y, m, d] = k.split('-'); return `${+d} ${MESES[+m - 1]} ${y}`; };
function fillFilters() {
  const ds = [...new Set(S.recs.map(fkey))].sort().reverse(), trs = [...new Set(S.recs.map(r => r.transecto || ''))].filter(Boolean).sort();
  const cd = $('fDia').value, ct = $('fTr').value;
  $('fDia').innerHTML = '<option value="">Todas</option>' + ds.map(k => `<option value="${esc(k)}"${k === cd ? ' selected' : ''}>${esc(flabel(k))}</option>`).join('');
  $('fTr').innerHTML = '<option value="">Todos</option>' + trs.map(k => `<option${k === ct ? ' selected' : ''}>${esc(k)}</option>`).join('');
  if (cd && !ds.includes(cd)) $('fDia').value = ''; if (ct && !trs.includes(ct)) $('fTr').value = '';
}
const vis = () => S.recs.filter(r => (!$('fDia').value || fkey(r) === $('fDia').value) && (!$('fTr').value || (r.transecto || '') === $('fTr').value));
const hhmm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
function render() {
  fillFilters();
  const r = S.recs[S.recs.length - 1];
  $('last').innerHTML = r ? `<div class="help" style="margin:0 0 4px">Último registro · ${hhmm(r.t)}${r.transecto ? ' · Transecto ' + esc(r.transecto) : ''}</div>
    <div style="display:flex;gap:14px;align-items:center"><div class="n">${esc(r.total)}</div><div><div class="sp">${esc(nameOf(r))}</div><div class="sc">${esc(sciOf(r))}</div></div></div>
    <div style="margin-top:6px"><span class="tag">${r.treg === 'A' ? 'Auditivo' : 'Visual'}</span>${r.veg ? `<span class="tag">${esc(r.veg)}</span>` : ''}${r.utmx && r.utmy ? `<span class="tag">${esc(r.utmx)} / ${esc(r.utmy)}</span>` : '<span class="tag r">Sin UTM</span>'}${r.row ? '' : '<span class="tag r">Especie por revisar</span>'}</div>
    ${r.obs ? `<div style="margin-top:6px">${esc(r.obs)}</div>` : ''}
    ${!r.row && r.sug && r.sug.length ? `<div class="sug"><span class="help" style="margin:0">¿Cuál era?</span>${r.sug.map(i => `<button class="btn" data-sp="${i}" data-id="${esc(r.id)}">${esc(SP[i].c)} <i>${esc(SP[i].s)}</i></button>`).join('')}</div>` : ''}
    <div class="help">Escuchado: “${esc(r.dictado)}”</div>`
    : `<div class="sp" style="font:800 20px system-ui">Dicta tu primera observación</div><p class="help">Ejemplo: <b>“Chachalaca Vetula cuatro forrajeando”</b> o <b>“tres Ortalis vetula auditivo”</b>. Fecha, punto, vegetación y estatus se llenan solos.</p>`;
  const l = vis(), rev = l.filter(x => !x.row).length;
  $('sum').innerHTML = l.length ? `<span><b>${l.length}</b> registros</span><span><b>${new Set(l.filter(x => x.row).map(x => x.sp)).size}</b> especies</span><span><b>${l.reduce((a, x) => a + (+x.total || 0), 0)}</b> individuos</span>${rev ? `<span style="color:var(--bad)"><b style="color:var(--bad)">${rev}</b> por revisar</span>` : ''}` : '';
  $('recs').innerHTML = l.length ? l.slice().reverse().map((x, i) => `<li data-id="${esc(x.id)}" class="${x.row ? '' : 'bad'}"><span class="k">${l.length - i}</span>
    <div><div class="t">${esc(x.total)} · ${esc(nameOf(x))}</div>${x.row ? `<div class="s">${esc(sciOf(x))}</div>` : ''}
    <div class="m">${esc(x.dia)} ${esc(x.mes)} ${hhmm(x.t)} · ${x.treg === 'A' ? 'A' : 'V'} · ${x.utmx && x.utmy ? esc(x.utmx) + ' / ' + esc(x.utmy) : 'sin UTM'}${x.veg ? ' · ' + esc(x.veg) : ''}</div>${x.obs ? `<div class="m">${esc(x.obs)}</div>` : ''}</div>
    <div style="display:flex;flex-direction:column"><button class="x" data-ed aria-label="Editar">✎</button><button class="x" data-del aria-label="Borrar">×</button></div></li>`).join('')
    : `<li class="empty" style="display:block">${S.recs.length ? 'Ningún registro con esos filtros.' : 'Aún no hay registros.'}</li>`;
}
$('fDia').onchange = render; $('fTr').onchange = render;
$('last').addEventListener('click', e => { const b = e.target.closest('[data-sp]'); if (!b) return; const r = S.recs.find(x => x.id === b.dataset.id); if (!r) return; setSpecies(r, +b.dataset.sp); save(); render(); toast('Corregido: ' + nameOf(r)); });
$('recs').addEventListener('click', async e => {
  const li = e.target.closest('li[data-id]'); if (!li) return; const r = S.recs.find(x => x.id === li.dataset.id); if (!r) return;
  if (e.target.closest('[data-del]')) { if (await ask(`¿Borrar el registro de ${nameOf(r)}?`)) { S.recs = S.recs.filter(x => x !== r); save(); render(); } }
  else if (e.target.closest('[data-ed]')) edit(r);
});
$('undo').onclick = undo;

/* edición de un registro */
function edit(r) {
  const d = document.createElement('dialog');
  d.innerHTML = `<form method="dialog"><h3 style="margin-top:0">Editar registro</h3><div class="grid">
    <div style="grid-column:1/-1"><label>Especie (común o científico)</label><input name="sp" value="${esc(nameOf(r))}" autocomplete="off"></div>
    <div><label>Total individuos</label><input name="total" inputmode="numeric" value="${esc(r.total)}"></div>
    <div><label>Tipo registro</label><select name="treg"><option${r.treg === 'V' ? ' selected' : ''}>V</option><option${r.treg === 'A' ? ' selected' : ''}>A</option></select></div>
    <div><label>UTM X</label><input name="utmx" inputmode="decimal" value="${esc(r.utmx)}"></div>
    <div><label>UTM Y</label><input name="utmy" inputmode="decimal" value="${esc(r.utmy)}"></div>
    <div><label>Transecto</label><input name="transecto" value="${esc(r.transecto)}"></div>
    <div><label>Vegetación</label><select name="veg"><option value=""></option>${[...new Set([...vegList(), r.veg].filter(Boolean))].map(v => `<option${v === r.veg ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
    <div style="grid-column:1/-1"><label>Observaciones</label><input name="obs" value="${esc(r.obs)}"></div></div>
    <p class="help" data-m></p><div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" value="no">Cancelar</button><button class="btn p" value="si">Guardar</button></div></form>`;
  document.body.appendChild(d); d.showModal();
  const f = d.querySelector('form'), msg = d.querySelector('[data-m]');
  f.sp.addEventListener('input', () => { const m = matchSp(norm(f.sp.value).split(' ')); msg.textContent = m && !m.low ? '✓ ' + m.sp.c + ' — ' + m.sp.s : m && m.sug.length ? 'Parecidas: ' + m.sug.map(i => SP[i].c).join(' · ') : 'No está en la base'; });
  d.onclose = () => {
    if (d.returnValue === 'si') {
      const v = f.sp.value.trim();
      if (v !== nameOf(r)) { const m = matchSp(norm(v).split(' ')); if (m && !m.low) setSpecies(r, m.sp.i); else { r.sp = null; r.row = null; r.text = v; r.sug = m ? m.sug : []; } }
      r.total = +f.total.value || 0; r.treg = f.treg.value; r.utmx = f.utmx.value.trim(); r.utmy = f.utmy.value.trim(); r.transecto = f.transecto.value.trim(); r.veg = f.veg.value; r.obs = f.obs.value.trim();
      save(); render();
    }
    d.remove();
  };
}

/* ---------- entrada de texto y teclado ---------- */
let autoT; const ti = $('ti');
const commit = () => { clearTimeout(autoT); ti.classList.remove('wait'); const v = ti.value; ti.value = ''; if (v.trim()) handle(v); };
$('tf').addEventListener('submit', e => { e.preventDefault(); commit(); ti.focus(); });
ti.addEventListener('input', () => { clearTimeout(autoT); const on = $('auto').checked && !!ti.value.trim(); ti.classList.toggle('wait', on); if (on) autoT = setTimeout(commit, 3000); });
$('auto').checked = S.cfg.auto !== false; $('auto').onchange = e => { S.cfg.auto = e.target.checked; save(); };

/* ---------- dictado ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition; let rec = null, want = false;
const KB = '<b>Toca el micrófono de tu teclado</b> y dicta en el cuadro de abajo.';
function micState(on) { $('mic').dataset.on = on ? '1' : '0'; $('micmsg').innerHTML = on ? '<b>Escuchando…</b> Pausa entre especies. Toca para detener.' : (SR && navigator.onLine ? '<b>Toca para dictar.</b> Sin señal: usa el micrófono del teclado.' : KB); if (!on) $('live').textContent = ''; }
$('mic').onclick = () => {
  if (want) { want = false; try { rec && rec.stop(); } catch (e) { } micState(false); return; }
  if (!SR || !navigator.onLine) { ti.focus(); ti.scrollIntoView({ block: 'center' }); $('micmsg').innerHTML = KB; return; }
  rec = new SR(); rec.lang = 'es-MX'; rec.continuous = true; rec.interimResults = true;
  rec.onresult = e => { let live = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const tr = e.results[i][0].transcript; if (e.results[i].isFinal) handle(tr); else live += tr; } $('live').textContent = live; };
  rec.onerror = e => { if (e.error === 'network' || e.error === 'service-not-allowed') { want = false; micState(false); $('micmsg').innerHTML = '<b>Sin conexión para el dictado.</b> ' + KB; ti.focus(); } else if (e.error === 'not-allowed') { want = false; micState(false); $('micmsg').innerHTML = '<b>Permiso de micrófono negado.</b> Actívalo en el navegador o usa el teclado.'; } };
  rec.onend = () => { if (want) { try { rec.start(); } catch (e) { want = false; micState(false); } } else micState(false); };
  want = true; try { rec.start(); micState(true); } catch (e) { want = false; micState(false); }
};

/* ---------- exportar ---------- */
const MAP = { 'anp propuesta': 'anp', 'anp': 'anp', 'municipio': 'muni', 'localidad': 'loc', 'utm x': 'utmx', 'utm_x': 'utmx', 'utm y': 'utmy', 'utm_y': 'utmy', 'tipo transecto': 'tipoT', 'transecto': 'transecto', 'observador colector': 'obsr', 'observador': 'obsr', 'dia': 'dia', 'mes': 'mes', 'ano': 'anio', 'anio': 'anio', 'tipo registro': 'treg', 'total individuos': 'total', 'vegetacion rzedowski': 'veg', 'vegetacion': 'veg', 'observaciones': 'obs' };
const keyOf = c => { const n = norm(String(c).replace(/_/g, ' ')); return MAP[n] || MAP[n.replace(/ /g, '_')] || null; };
const asNum = v => (v !== '' && v != null && !isNaN(+v)) ? +v : v;
function rowsOut(list) {
  return [OUTC.slice(), ...list.map(r => OUTC.map(c => {
    const bi = iC(c);
    if (bi >= 0) return r.row ? r.row[bi] : (norm(c) === 'nombre comun' ? r.text : '');
    const k = keyOf(c); if (!k) return '';
    const v = r[k]; return (k === 'utmx' || k === 'utmy' || k === 'total') ? asNum(v) : v;
  }))];
}
function makeFile() {
  const l = vis(); if (!l.length) { toast('No hay registros para exportar'); return null; }
  const widths = OUTC.map(c => ({ 'Nombre científico': 26, 'Nombre común': 26, 'Observaciones': 34, 'Vegetación Rzedowski': 28, 'Autoridad año': 18, 'Familia': 16, 'Observador colector': 20 }[c] || 12));
  const data = XLSXMini.write(rowsOut(l), { sheet: 'Hoja1', widths });
  const k = $('fDia').value || fkey(l[l.length - 1]);
  const name = `Base_LLENA_${(S.cfg.anp || 'campo').replace(/[^\wáéíóúñÁÉÍÓÚÑ-]+/g, '_')}_${k}${$('fTr').value ? '_T' + $('fTr').value.replace(/[^\w-]+/g, '') : ''}.xlsx`;
  const rev = l.filter(x => !x.row).length; if (rev) toast(`Ojo: ${rev} registro(s) con especie por revisar`);
  return new File([data], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
$('xls').onclick = () => { const f = makeFile(); if (!f) return; const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); };
if (navigator.canShare && navigator.canShare({ files: [new File(['x'], 'p.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })] })) $('share').hidden = false;
$('share').onclick = async () => { const f = makeFile(); if (!f) return; try { await navigator.share({ files: [f], title: f.name }); } catch (e) { if (e.name !== 'AbortError') toast('No se pudo compartir'); } };

/* ---------- ajustes ---------- */
$('alias').value = S.alias || ''; $('vegl').value = S.veg || '';
$('saveSet').onclick = () => { S.alias = $('alias').value; S.veg = $('vegl').value; save(); loadBase(); fillVeg(); toast('Ajustes guardados'); };
async function readX(input) { const f = input.files[0]; input.value = ''; if (!f) return null; try { return { name: f.name, rows: await XLSXMini.read(await f.arrayBuffer()) }; } catch (e) { toast('No pude leer ese Excel'); return null; } }
$('fBase').onchange = async e => {
  const x = await readX(e.target); if (!x) return; const [h, ...rs] = x.rows; const cols = (h || []).map(v => String(v ?? '').trim());
  const ic = cols.findIndex(c => norm(c) === 'nombre comun'), is = cols.findIndex(c => norm(c) === 'nombre cientifico');
  if (ic < 0 || is < 0) { toast('La base necesita columnas “Nombre común” y “Nombre científico”'); return; }
  const rows = rs.filter(r => r && r[is] && String(r[is]).trim() && r[ic]).map(r => cols.map((_, j) => typeof r[j] === 'string' ? r[j].trim() : (r[j] ?? '')));
  S.base = { name: x.name, cols, rows }; save(); loadBase(); toast(`Base cargada: ${rows.length} especies`);
};
$('fTpl').onchange = async e => { const x = await readX(e.target); if (!x) return; const cols = (x.rows[0] || []).map(v => String(v ?? '').trim()).filter(Boolean); if (!cols.length) { toast('La plantilla no tiene encabezados'); return; } S.tpl = { name: x.name, cols }; save(); loadBase(); const unk = cols.filter(c => iC(c) < 0 && !keyOf(c)); toast(unk.length ? `Plantilla cargada. Sin dato para: ${unk.join(', ')}` : 'Plantilla cargada'); };
$('resetBase').onclick = () => { S.base = null; save(); loadBase(); toast('Base original'); };
$('resetTpl').onclick = () => { S.tpl = null; save(); loadBase(); toast('Plantilla original'); };
$('wipe').onclick = async () => { if (!S.recs.length) return; if (await ask(`¿Borrar los ${S.recs.length} registros? Descarga antes el Excel. No se puede deshacer.`)) { S.recs = []; undoStack = []; save(); render(); toast('Registros borrados'); } };

/* ---------- instalación y conexión ---------- */
let deferred = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('inst').hidden = false; });
$('inst').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('inst').hidden = true; };
if (/iphone|ipad/i.test(navigator.userAgent)) $('iosHelp').innerHTML = 'En iPhone: abre en Safari, toca <b>Compartir</b> y luego <b>Agregar a inicio</b>.';
const net = () => { $('net').textContent = navigator.onLine ? 'En línea' : 'Sin señal'; if (!want) micState(false); };
window.addEventListener('online', net); window.addEventListener('offline', net);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
$('ver').textContent = 'Versión ' + VERSION + ' · los registros se guardan solo en este teléfono hasta que descargues o compartas el Excel.';

loadBase(); fillVeg(); syncCfg(); net(); render();
if (S.recs.length || S.cfg.anp) $('salida').open = false;
self.__app = { parse, handle, rowsOut, S, matchSp, SP: () => SP };
})();
