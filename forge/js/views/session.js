// Écran « Séance » : saisie des séries, minuteur, changement d'exercice, validation.
import { state, save, saveSoon, uid, num, fmt, fmtDate, fmtDuration, esc } from '../store.js';
import { EXERCISES, MUSCLES } from '../data/exercises.js';
import { suggestion, lastPerformance, exerciseHistory, setScore, workingSets, workoutStats, sessionPRs, bestRecords, scoreLabel, latestWeight, setsSummary } from '../calc.js';
import { barbell } from '../charts.js';
import { openSheet, refresh, go, toast, icon } from '../ui.js';
import { startRest, stopRest, unlockAudio, keepAwake } from '../timer.js';

let tick = null;
let onScroll = null;
// Exercice et série affichés en grand (gardés d'un rafraîchissement à l'autre)
let focusW = null, focusI = 0, focusJ = null;
export function leave() {
  clearInterval(tick);
  tick = null;
  keepAwake(false);
  if (onScroll) window.removeEventListener('scroll', onScroll);
}

const restLabel = (s) => (!s ? 'enchaîner' : s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ' ' + (s % 60) : ''}` : `${s} s`);
const inVal = (v) => (v === null || v === undefined || isNaN(v) ? '' : String(Math.round(v * 100) / 100).replace('.', ','));
const range = (T) => (T.min === T.max ? `${T.min}` : `${T.min} à ${T.max}`);
const firstOpen = (it) => it.sets.findIndex((s) => !s.ok);
const tagOf = (it, i) => (it.tag && it.tag !== '+' ? it.tag : String(i + 1));

// Valeurs proposées quand une case est vide : série précédente, objectif, ou dernière séance
function defaults(w, i, j) {
  const it = w.items[i];
  const ex = EXERCISES[it.ex] || {};
  const T = it.target;
  const sug = w.done ? null : suggestion(T, it.ex, w, w.deload);
  const last = lastPerformance(it.ex, w);
  const ps = last ? last.sets[j] : null;
  const prevHere = j > 0 ? it.sets[j - 1].kg : '';
  const kg = prevHere !== '' ? prevHere : sug && sug.kg != null ? inVal(sug.kg) : ps ? inVal(num(ps.kg)) : ex.bw ? '0' : '';
  const reps = ps ? String(ps.reps) : String(T.max);
  const rir = T.rir !== '—' ? String(T.rir).split('-')[0] : '';
  return { kg, reps, rir };
}

function pickFocus(w) {
  if (focusW !== w.id) {
    focusW = w.id;
    const k = w.items.findIndex((it) => firstOpen(it) >= 0);
    focusI = k >= 0 ? k : 0;
    focusJ = null;
  }
  focusI = Math.max(0, Math.min(focusI, w.items.length - 1));
  const it = w.items[focusI];
  if (!it) return { i: 0, j: null };
  let j = focusJ;
  if (j === null || j >= it.sets.length) { j = firstOpen(it); if (j < 0) j = null; }
  return { i: focusI, j };
}

function focusHTML(w, i, j) {
  const it = w.items[i];
  const ex = EXERCISES[it.ex] || { name: it.ex, m: [], unit: 'kg', type: 'iso' };
  const T = it.target;
  const sug = w.done ? null : suggestion(T, it.ex, w, w.deload);
  const last = lastPerformance(it.ex, w);
  const unit = ex.unit === 'cm' ? 'cm' : ex.bw ? 'kg de lest' : 'kg';
  const showRir = T.rir !== '—';
  const bodyKg = latestWeight();
  const hist = exerciseHistory(it.ex, w);
  const prevBest = hist.length ? Math.max(...hist.map((h) => h.best)) : null;
  const cur = workingSets(it);
  const curBest = cur.length ? Math.max(...cur.map((s) => setScore(it.ex, s, bodyKg))) : 0;
  const isPR = prevBest !== null && curBest > prevBest + 0.01;
  const next = T.ss && !T.rest ? w.items[i + 1] : null;
  const step = ex.unit === 'cm' ? 5 : ex.inc || 2.5;

  const targetBits = [`${T.sets} × ${range(T)}${ex.uni ? ' par côté' : ''}`];
  targetBits.push(showRir ? `${T.rir} en réserve` : 'vitesse maximale');
  targetBits.push(next ? `enchaîner avec ${EXERCISES[next.ex]?.name || 'le suivant'}` : `repos ${restLabel(T.rest)}`);

  let note = '';
  const clean = (t) => esc(t.replace(/^Dernière fois[^:]*: [^.]*\. ?/, ''));
  if (sug && ex.type === 'explo' && ex.unit !== 'cm') {
    if (sug.kg) note = `<p class="ex-note">Objectif <b>${inVal(sug.kg)} kg</b>, comme la dernière fois.</p>`;
  } else if (sug) {
    if (sug.kg != null && ex.unit !== 'cm') note = `<p class="ex-note ${sug.up ? 'up' : ''}">Objectif <b>${inVal(sug.kg)} ${unit}</b>. ${clean(sug.text)}</p>`;
    else note = `<p class="ex-note">${clean(sug.text)}</p>`;
  }

  let curHTML;
  if (j !== null) {
    const s = it.sets[j];
    const ph = defaults(w, i, j);
    const rirNow = s.rir !== '' ? String(s.rir) : '';
    curHTML = `<p class="cur-label">Série ${j + 1} sur ${it.sets.length}${s.ok ? '<span>validée, modifiable</span>' : ''}</p>
      <div class="cur">
        <div>
          <label class="cur-val"><input data-f="kg" data-i="${i}" data-j="${j}" inputmode="decimal" enterkeyhint="next" value="${esc(s.kg !== '' ? s.kg : ph.kg)}" placeholder="0" aria-label="Charge en ${unit}"><span class="cur-unit">${ex.unit === 'cm' ? 'cm' : 'kg'}</span></label>
          <div class="cur-steps"><button data-act="step" data-f="kg" data-d="${-step}" aria-label="Retirer ${inVal(step)}">−${inVal(step)}</button><button data-act="step" data-f="kg" data-d="${step}" aria-label="Ajouter ${inVal(step)}">+${inVal(step)}</button></div>
        </div>
        <div>
          <label class="cur-val"><input data-f="reps" data-i="${i}" data-j="${j}" inputmode="numeric" enterkeyhint="done" value="${esc(s.reps !== '' ? s.reps : ph.reps)}" placeholder="0" aria-label="Répétitions"><span class="cur-unit">reps</span></label>
          <div class="cur-steps"><button data-act="step" data-f="reps" data-d="-1" aria-label="Une répétition de moins">−1</button><button data-act="step" data-f="reps" data-d="1" aria-label="Une répétition de plus">+1</button></div>
        </div>
      </div>
      ${showRir ? `<div class="rir" role="group" aria-label="Répétitions en réserve"><span class="rir-l">En réserve</span>${[0, 1, 2, 3, 4].map((v) => `<button data-act="rir" data-v="${v}" class="${rirNow === String(v) ? 'on' : !rirNow && ph.rir === String(v) ? 'ph' : ''}" aria-pressed="${rirNow === String(v)}">${v}${v === 4 ? '+' : ''}</button>`).join('')}</div>` : ''}
      <button class="btn primary wide validate" data-act="check" data-i="${i}" data-j="${j}">${s.ok ? 'Enregistrer' : `Valider la série ${j + 1}`}</button>`;
  } else {
    const nextOpen = w.items.findIndex((x, k) => k !== i && firstOpen(x) >= 0);
    curHTML = `<p class="cur-label">Toutes les séries sont faites</p>
      ${w.done ? '' : nextOpen >= 0
        ? `<button class="btn primary wide validate" data-act="goto" data-i="${nextOpen}">Exercice suivant : ${esc(EXERCISES[w.items[nextOpen].ex]?.name || '')}</button>`
        : `<button class="btn primary wide validate" data-act="finish">Terminer la séance</button>`}`;
  }

  const rows = it.sets.map((s, k) => {
    const ph = defaults(w, i, k);
    const kg = s.kg !== '' ? s.kg : ph.kg;
    const reps = s.reps !== '' ? s.reps : ph.reps;
    const val = ex.unit === 'cm' ? `${kg || '–'} cm` : `${kg || '–'} ${ex.bw ? 'kg de lest' : 'kg'} × ${reps}`;
    const isPh = !s.ok && s.kg === '' && s.reps === '';
    return `<div class="setrow ${s.ok ? 'done' : ''} ${k === j ? 'on' : ''}">
      <button class="s-sel" data-act="sel" data-j="${k}"><span class="s-n">Série ${k + 1}</span><span class="s-v ${isPh ? 'ph' : ''}">${esc(val)}${s.ok && s.rir !== '' && showRir ? `, ${esc(s.rir)} en réserve` : ''}</span></button>
      <button class="s-chk" data-act="check" data-i="${i}" data-j="${k}" aria-label="${s.ok ? 'Annuler' : 'Valider'} la série ${k + 1}">${icon('check')}</button>
    </div>`;
  }).join('');

  return `<section class="focus" id="ex-${i}">
    <div class="focus-hd"><h1>${esc(ex.name)}${isPR ? ' <span class="record">record</span>' : ''}</h1>
      <button class="icon-btn" data-act="menu-ex" data-i="${i}" aria-label="Options de ${esc(ex.name)}">${icon('more')}</button></div>
    <p class="focus-target">Exercice ${i + 1} sur ${w.items.length}. ${targetBits.join(', ')}.</p>
    ${note}
    ${last ? `<p class="ex-note">La dernière fois : ${esc(setsSummary(last.sets, it.ex))}.</p>` : ''}
    ${curHTML}
    <div class="setlist">${rows}</div>
    <button class="link add-set" data-act="addset" data-i="${i}">Ajouter une série</button>
    <div class="focus-nav">
      ${i > 0 ? `<button class="link" data-act="goto" data-i="${i - 1}">Exercice précédent</button>` : '<span></span>'}
      ${i < w.items.length - 1 ? `<button class="link" data-act="goto" data-i="${i + 1}">Exercice suivant</button>` : ''}
    </div>
  </section>`;
}

export function render(root, id) {
  clearInterval(tick);
  const w = state.workouts.find((x) => x.id === id);
  if (!w) { go('#/week'); return; }
  if (!w.done) keepAwake(true);
  const st = workoutStats(w);
  const code = state.templates[w.tpl]?.code;
  const { i, j } = pickFocus(w);

  const strip = w.items.map((it, k) => {
    const done = it.sets.length && it.sets.every((s) => s.ok);
    return `<button class="ex-pill ${k === i ? 'on' : ''} ${done ? 'done' : ''}" data-act="goto" data-i="${k}" aria-label="Exercice ${k + 1}, ${esc(EXERCISES[it.ex]?.name || it.ex)}${done ? ', fait' : ''}">${done && k !== i ? icon('check') : ''}${esc(tagOf(it, k))}</button>`;
  }).join('');

  root.innerHTML = `
    <div class="bar" id="bar">
      <button class="bar-back" data-act="back" aria-label="Revenir à la semaine">${icon('close')}</button>
      <span class="bar-title">${code ? `Séance ${esc(code)}, ` : ''}${w.done ? fmtDate(w.date, { weekday: 'long', day: 'numeric', month: 'long' }) : `<span id="elapsed">0</span> min`}</span>
      <span class="bar-end">${w.done ? '' : `<button class="link" data-act="finish">Terminer</button>`}<button class="icon-btn" data-act="menu" aria-label="Options de la séance">${icon('more')}</button></span>
    </div>
    <nav class="ex-strip" aria-label="Exercices">${strip}<button class="ex-pill all" data-act="overview">Tout voir</button></nav>
    ${w.done ? `<p class="note ses-done-note">Séance validée${w.feel ? `, ressenti ${w.feel} sur 10` : ''}, ${st.sets} séries, ${fmt(st.volume / 1000, 1)} t. Tes corrections sont enregistrées.</p>` : ''}
    ${w.deload && !w.done ? `<p class="note ses-done-note">Semaine de décharge : moitié des séries, mêmes charges.</p>` : ''}
    ${w.items.length ? focusHTML(w, i, j) : '<p class="note" style="margin-top:20px">Aucun exercice. Ajoute-en un depuis le menu de la séance.</p>'}
    ${w.notes ? `<div class="section"><div class="section-hd"><h2>Notes</h2></div><p class="note">${esc(w.notes)}</p></div>` : ''}
    <div class="ses-end">${w.done
      ? `<button class="btn wide" data-act="back">Fermer</button>`
      : `<button class="btn wide" data-act="finish">Terminer la séance</button>`}</div>`;

  if (!w.done) {
    const el = root.querySelector('#elapsed');
    const upd = () => { el.textContent = Math.max(0, Math.round((Date.now() - w.start) / 60000)); };
    upd();
    tick = setInterval(upd, 15000);
  }
  root.querySelector('.ex-pill.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const inputs = root.querySelectorAll('.cur-val input');
  inputs.forEach(fitInput);
  if (document.fonts) document.fonts.ready.then(() => inputs.forEach(fitInput));

  if (onScroll) window.removeEventListener('scroll', onScroll);
  onScroll = null;

  root.addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (!f || f === 'date') return;
    const s = w.items[+e.target.dataset.i].sets[+e.target.dataset.j];
    s[f] = e.target.value.trim();
    if (e.target.matches('.cur-val input')) fitInput(e.target);
    saveSoon();
  });
  root.addEventListener('focusin', (e) => { if (e.target.matches('.cur-val input')) e.target.select(); });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.cur-val input')) { e.preventDefault(); e.target.blur(); }
  });

  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const a = t.dataset.act;
    const ti = t.dataset.i !== undefined ? +t.dataset.i : i;
    const it = w.items[ti];
    if (a === 'back') { if (w.done) stopRest(); go('#/week'); }
    else if (a === 'goto') { focusI = ti; focusJ = null; refresh(); window.scrollTo(0, 0); }
    else if (a === 'sel') { focusJ = +t.dataset.j; refresh(); }
    else if (a === 'overview') overviewSheet(w);
    else if (a === 'check') check(w, ti, +t.dataset.j);
    else if (a === 'step') {
      const s = w.items[i].sets[j];
      const f = t.dataset.f;
      const ph = defaults(w, i, j);
      const base = s[f] !== '' ? num(s[f]) : num(ph[f]);
      const v = Math.max(0, (isNaN(base) ? 0 : base) + +t.dataset.d);
      s[f] = f === 'reps' ? String(Math.round(v)) : inVal(v);
      save(); refresh();
    } else if (a === 'rir') {
      w.items[i].sets[j].rir = t.dataset.v;
      save(); refresh();
    } else if (a === 'addset') {
      const lastSet = it.sets[it.sets.length - 1];
      it.sets.push({ kg: lastSet ? lastSet.kg : '', reps: '', rir: '', ok: false });
      it.target.sets = it.sets.length;
      focusI = ti; focusJ = it.sets.length - 1;
      save(); refresh();
    } else if (a === 'menu-ex') exMenu(w, ti);
    else if (a === 'finish') finishSheet(w);
    else if (a === 'menu') menuSheet(w);
  });
}

// Le champ prend la largeur du chiffre, pour que « kg » reste collé au nombre
let mirror = null;
function fitInput(el) {
  if (!mirror) {
    mirror = document.createElement('span');
    mirror.setAttribute('aria-hidden', 'true');
    mirror.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre';
    document.body.appendChild(mirror);
  }
  const cs = getComputedStyle(el);
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.fontVariantNumeric = cs.fontVariantNumeric;
  mirror.textContent = el.value || el.placeholder || '0';
  el.style.width = Math.ceil(mirror.getBoundingClientRect().width + 6) + 'px';
}

function check(w, i, j) {
  const it = w.items[i];
  const s = it.sets[j];
  const ex = EXERCISES[it.ex] || {};
  const before = focusI;
  if (!s.ok) {
    const ph = defaults(w, i, j);
    for (const f of ['kg', 'reps', 'rir']) if (s[f] === '' && ph[f] !== '') s[f] = ph[f];
    if (isNaN(num(s.reps)) || num(s.reps) <= 0) { toast('Indique le nombre de répétitions'); return; }
    s.ok = true;
    unlockAudio();
    if (!w.done) {
      const allDone = w.items.every((x) => x.sets.every((y) => y.ok));
      const prev = w.items[i - 1];
      if (allDone) { stopRest(); toast('Toutes les séries sont faites'); focusI = i; focusJ = null; }
      else if (it.target.ss && !it.target.rest && w.items[i + 1] && firstOpen(w.items[i + 1]) >= 0) {
        // superset : on passe tout de suite à l'exercice suivant
        focusI = i + 1; focusJ = null;
        toast(`Enchaîne avec ${EXERCISES[w.items[i + 1].ex]?.name || 'l’exercice suivant'}`);
      } else {
        if (it.target.rest) startRest(it.target.rest, ex.name || 'Repos');
        if (prev && prev.target.ss && !prev.target.rest && firstOpen(prev) >= 0) { focusI = i - 1; focusJ = null; }
        else if (firstOpen(it) >= 0) { focusI = i; focusJ = null; }
        else {
          const after = [...w.items.keys()].map((k) => (i + 1 + k) % w.items.length).find((k) => firstOpen(w.items[k]) >= 0);
          focusI = after ?? i; focusJ = null;
        }
      }
    } else { focusJ = null; }
  } else {
    s.ok = false;
    focusI = i; focusJ = j;
  }
  save();
  refresh();
  if (focusI !== before) window.scrollTo(0, 0);
  else if (document.body.classList.contains('has-rest')) {
    // garder la série suivante visible au-dessus de l'eau
    const el = document.querySelector('.cur-label');
    if (el) window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 64));
  }
}

function overviewSheet(w) {
  openSheet({
    title: 'Exercices',
    html: `<div class="rows">${w.items.map((it, k) => {
      const ok = it.sets.filter((s) => s.ok).length;
      const done = ok === it.sets.length && it.sets.length > 0;
      return `<button class="row tap ov-row ${done ? 'done' : ''}" style="width:100%;text-align:left" data-act="goto" data-i="${k}">
        <span class="ov-tag">${esc(tagOf(it, k))}</span>
        <span class="row-main"><span class="row-title">${esc(EXERCISES[it.ex]?.name || it.ex)}</span><span class="row-sub">${ok} série${ok > 1 ? 's' : ''} sur ${it.sets.length}</span></span>
        ${done ? icon('check').replace('class="ic"', 'class="ic" style="color:var(--accent-ink)"') : ''}</button>`;
    }).join('')}</div>`,
    onAction(act, el, e, sheet) {
      if (act !== 'goto') return;
      focusI = +el.dataset.i; focusJ = null;
      sheet.close(); refresh(); window.scrollTo(0, 0);
    },
  });
}

function exMenu(w, i) {
  const it = w.items[i];
  const ex = EXERCISES[it.ex];
  openSheet({
    title: ex.name,
    html: `<div class="rows">
      <button class="row tap" style="width:100%;text-align:left" data-act="swap"><span class="row-main"><span class="row-title">Changer d’exercice</span><span class="row-sub">3 ou 4 équivalents proposés</span></span>${icon('next').replace('class="ic"', 'class="ic chev"')}</button>
      <button class="row tap" style="width:100%;text-align:left" data-act="info"><span class="row-main"><span class="row-title">Conseils et échauffement</span><span class="row-sub">Technique, séries de chauffe, disques</span></span>${icon('next').replace('class="ic"', 'class="ic chev"')}</button>
      <button class="row tap" style="width:100%;text-align:left" data-act="targets"><span class="row-main"><span class="row-title">Modifier l’objectif</span><span class="row-sub">Séries, répétitions, repos</span></span>${icon('next').replace('class="ic"', 'class="ic chev"')}</button>
      <button class="row tap" style="width:100%;text-align:left" data-act="delset"><span class="row-main"><span class="row-title">Retirer la dernière série</span></span></button>
    </div>`,
    onAction(act, el, e, sheet) {
      if (act === 'delset') {
        if (it.sets.length <= 1) return toast('Il faut garder au moins une série');
        const last = it.sets[it.sets.length - 1];
        if (last.ok && !confirm('Cette série est validée. La retirer quand même ?')) return;
        it.sets.pop();
        it.target.sets = it.sets.length;
        save(); sheet.close(); refresh();
        return;
      }
      sheet.close();
      if (act === 'swap') swapSheet(w, i);
      else if (act === 'info') infoSheet(w, i);
      else if (act === 'targets') targetsSheet(w, i);
    },
  });
}

function swapSheet(w, i) {
  const it = w.items[i];
  const tpl = state.templates[w.tpl];
  const tItem = tpl?.items.find((x) => x.slot === it.slot);
  const pool = tItem ? [tItem.ex, ...tItem.alts] : [];
  const props = [...new Set(pool)].filter((x) => x !== it.ex && EXERCISES[x]);
  const prim = EXERCISES[it.ex]?.m[0];
  const more = Object.keys(EXERCISES).filter((k) => k !== it.ex && !props.includes(k) && EXERCISES[k].m[0] === prim);
  const line = (k) => {
    const ex = EXERCISES[k];
    const last = lastPerformance(k, w);
    return `<button class="row tap" style="width:100%;text-align:left" data-act="pick" data-ex="${k}"><span class="row-main">
      <span class="row-title">${esc(ex.name)}</span>
      <span class="row-sub">${last ? `Dernière fois ${esc(setsSummary(last.sets, k))}` : ex.m.map((m) => MUSCLES[m]).join(', ')}</span></span></button>`;
  };
  openSheet({
    title: 'Changer d’exercice',
    tall: true,
    html: `<p class="muted">À la place de ${esc(EXERCISES[it.ex]?.name)}.</p>
      ${tItem ? `<label class="row" style="margin-top:8px"><span class="row-main"><span class="row-title">Garder pour les prochaines séances</span></span><span class="switch"><input type="checkbox" id="perm" checked><span></span></span></label>` : ''}
      <p class="label">Équivalents</p>
      <div class="rows">${props.map(line).join('') || '<p class="caption" style="padding:12px 0">Aucun équivalent défini.</p>'}</div>
      ${more.length ? `<details><summary>Autres exercices pour ce muscle (${more.length})</summary><div class="rows">${more.map(line).join('')}</div></details>` : ''}`,
    onAction(act, el, e, sheet) {
      if (act !== 'pick') return;
      const nx = el.dataset.ex;
      if (it.sets.some((s) => s.ok) && !confirm('Des séries sont déjà validées pour cet exercice. Les effacer ?')) return;
      const perm = sheet.body.querySelector('#perm')?.checked;
      it.ex = nx;
      it.sets = it.sets.map(() => ({ kg: '', reps: '', rir: '', ok: false }));
      if (perm && tItem) {
        const old = tItem.ex;
        tItem.ex = nx;
        tItem.alts = [old, ...tItem.alts.filter((a) => a !== nx && a !== old)];
      }
      save(); sheet.close(); refresh();
      toast(perm ? 'Remplacé aussi dans le programme' : 'Remplacé pour cette séance');
    },
  });
}

function platesFor(total, bar, list) {
  let side = (total - bar) / 2;
  if (side < 0) return null;
  const out = [];
  for (const p of list) while (side >= p - 1e-9) { out.push(p); side -= p; }
  return { out, rest: side };
}
const r25 = (x) => Math.round(x / 2.5) * 2.5;

function infoSheet(w, i) {
  const it = w.items[i];
  const ex = EXERCISES[it.ex];
  const rec = bestRecords()[it.ex];
  const sug = suggestion(it.target, it.ex, w, w.deload);
  const working = num(it.sets.find((s) => s.kg !== '')?.kg) || sug.kg || null;
  let warm = '';
  if (ex.type === 'compound' && ex.unit === 'kg' && !ex.bw && working) {
    const bar = state.settings.barKg;
    const steps = [];
    if (ex.bar) steps.push([bar, 10]);
    for (const [p, r] of [[0.5, 8], [0.7, 4], [0.85, 2]]) {
      const kg = r25(working * p);
      if (!ex.bar || kg > bar) steps.push([kg, r]);
    }
    warm = `<div class="section"><div class="section-hd"><h2>Échauffement</h2><span class="caption">pour ${fmt(working, 1)} kg</span></div>
      <div class="rows">${steps.map(([kg, r], k) => `<div class="row"><span class="row-title">Série ${k + 1}</span><span class="row-end"><span class="num">${fmt(kg, 1)}</span> kg × ${r}</span></div>`).join('')}</div>
      <p class="caption" style="margin-top:8px">Repos court entre ces séries. Elles ne comptent pas dans le travail.</p></div>`;
  }
  let plates = '';
  if (ex.bar && working) {
    const r = platesFor(working, state.settings.barKg, state.settings.plates);
    if (r) plates = `<div class="section"><div class="section-hd"><h2>Disques par côté</h2><span class="caption">barre de ${state.settings.barKg} kg</span></div>
      ${r.out.length ? barbell(r.out) + `<p class="note" style="margin-top:6px">${r.out.map((p) => fmt(p, 2)).join(' + ')} kg de chaque côté.</p>` : '<p class="note">Barre seule.</p>'}
      ${r.rest > 0.01 ? `<p class="caption">Il manque ${fmt(r.rest, 2)} kg par côté avec tes disques.</p>` : ''}</div>`;
  }
  openSheet({
    title: ex.name,
    tall: !!(warm || plates),
    html: `<p style="font-size:17px;line-height:1.5">${esc(ex.cues)}</p>
      <p class="caption" style="margin-top:10px">${ex.m.map((m) => MUSCLES[m]).join(', ')}${ex.uni ? '. Répétitions comptées par côté' : ''}${ex.bw ? '. La charge saisie est le lest ajouté' : ''}.</p>
      ${warm}${plates}
      ${rec ? `<div class="section"><div class="section-hd"><h2>Record</h2></div><p class="note">${esc(scoreLabel(it.ex))} : <b class="num" style="font-size:22px;color:var(--ink)">${fmt(rec.best, 1)}</b>, avec ${fmt(rec.setKg, 1)} × ${rec.setReps} le ${rec.date.split('-').reverse().join('/')}.</p></div>` : ''}`,
  });
}

function targetsSheet(w, i) {
  const it = w.items[i];
  const T = it.target;
  const tpl = state.templates[w.tpl];
  const tItem = tpl?.items.find((x) => x.slot === it.slot);
  const rests = [0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300];
  openSheet({
    title: 'Objectif',
    html: `<div class="grid2">
        <div><label class="label" for="t-sets">Séries</label><input class="field" id="t-sets" inputmode="numeric" value="${T.sets}"></div>
        <div><label class="label" for="t-rir">Reps en réserve</label><input class="field" id="t-rir" value="${esc(T.rir)}"></div>
        <div><label class="label" for="t-min">Reps minimum</label><input class="field" id="t-min" inputmode="numeric" value="${T.min}"></div>
        <div><label class="label" for="t-max">Reps maximum</label><input class="field" id="t-max" inputmode="numeric" value="${T.max}"></div>
      </div>
      <label class="label" for="t-rest">Repos</label>
      <select class="field" id="t-rest">${rests.map((r) => `<option value="${r}" ${r === T.rest ? 'selected' : ''}>${restLabel(r)}</option>`).join('')}</select>
      ${tItem ? `<label class="row" style="margin-top:10px"><span class="row-main"><span class="row-title">Appliquer au programme</span></span><span class="switch"><input type="checkbox" id="t-perm" checked><span></span></span></label>` : ''}
      <div class="actions"><button class="btn primary" data-act="ok">Enregistrer</button></div>
      <div class="link-row" style="margin-top:16px"><button class="link danger" data-act="remove">Retirer cet exercice</button></div>`,
    onAction(act, el, e, sheet) {
      const b = sheet.body;
      const perm = b.querySelector('#t-perm')?.checked;
      if (act === 'remove') {
        if (!confirm(perm ? 'Retirer cet exercice de la séance et du programme ?' : 'Retirer cet exercice de cette séance ?')) return;
        w.items.splice(i, 1);
        if (perm && tItem) tpl.items = tpl.items.filter((x) => x !== tItem);
        save(); sheet.close(); refresh();
        return;
      }
      if (act !== 'ok') return;
      const sets = Math.max(1, Math.min(10, parseInt(b.querySelector('#t-sets').value) || T.sets));
      let min = parseInt(b.querySelector('#t-min').value) || T.min;
      let max = parseInt(b.querySelector('#t-max').value) || T.max;
      if (max < min) [min, max] = [max, min];
      const rir = b.querySelector('#t-rir').value.trim() || T.rir;
      const rest = +b.querySelector('#t-rest').value;
      Object.assign(T, { sets, min, max, rir, rest });
      while (it.sets.length < sets) it.sets.push({ kg: it.sets[it.sets.length - 1]?.kg || '', reps: '', rir: '', ok: false });
      while (it.sets.length > sets && !it.sets[it.sets.length - 1].ok) it.sets.pop();
      if (perm && tItem) Object.assign(tItem, { sets: w.deload ? tItem.sets : sets, min, max, rir: rir === '3-4' && w.deload ? tItem.rir : rir, rest });
      save(); sheet.close(); refresh();
    },
  });
}

function menuSheet(w) {
  openSheet({
    title: 'Séance',
    html: `<div class="rows">
      <label class="row"><span class="row-main"><span class="row-title">Date</span></span><input type="date" class="field sm" data-f="date" value="${w.date}" aria-label="Date de la séance"></label>
      <button class="row tap" style="width:100%;text-align:left" data-act="add"><span class="row-main"><span class="row-title">Ajouter un exercice</span></span>${icon('next').replace('class="ic"', 'class="ic chev"')}</button>
      <button class="row tap" style="width:100%;text-align:left" data-act="del"><span class="row-main"><span class="row-title" style="color:var(--red)">Supprimer cette séance</span></span></button>
    </div>`,
    onAction(act, el, e, sheet) {
      if (act === 'del') {
        if (!confirm('Supprimer définitivement cette séance et ses séries ?')) return;
        state.workouts = state.workouts.filter((x) => x !== w);
        save(); stopRest(); sheet.close(); go('#/week');
        toast('Séance supprimée');
      } else if (act === 'add') { sheet.close(); addExerciseSheet(w); }
    },
    onInput(el) {
      if (el.dataset.f === 'date' && el.value && el.value !== w.date) { w.date = el.value; save(); refresh(); toast('Date changée'); }
    },
  });
}

function addExerciseSheet(w) {
  const groups = {};
  for (const [k, ex] of Object.entries(EXERCISES)) (groups[ex.m[0]] ||= []).push(k);
  const html = `<label class="row"><span class="row-main"><span class="row-title">Ajouter aussi au programme</span></span><span class="switch"><input type="checkbox" id="a-perm"><span></span></span></label>` +
    Object.entries(groups).map(([m, list]) => `<details class="cat"><summary>${MUSCLES[m]}<span>${list.length}</span></summary><div class="rows">${list.map((k) => `<button class="row tap" style="width:100%;text-align:left" data-act="pick" data-ex="${k}"><span class="row-title">${esc(EXERCISES[k].name)}</span></button>`).join('')}</div></details>`).join('');
  openSheet({
    title: 'Ajouter un exercice',
    tall: true,
    html,
    onAction(act, el, e, sheet) {
      if (act !== 'pick') return;
      const k = el.dataset.ex;
      const ex = EXERCISES[k];
      const target = ex.type === 'explo'
        ? { sets: 3, min: 3, max: 5, rir: '—', rest: 60, ss: false }
        : { sets: 3, min: 8, max: 12, rir: '1', rest: 90, ss: false };
      const slot = 'x_' + uid();
      w.items.push({ slot, tag: '+', ex: k, target, sets: Array.from({ length: 3 }, () => ({ kg: '', reps: '', rir: '', ok: false })) });
      if (sheet.body.querySelector('#a-perm')?.checked) {
        const tpl = state.templates[w.tpl];
        const alts = Object.keys(EXERCISES).filter((x) => x !== k && EXERCISES[x].m[0] === ex.m[0]).slice(0, 4);
        tpl.items.push({ slot, tag: String(tpl.items.length), ex: k, alts, sets: 3, min: target.min, max: target.max, rir: target.rir, rest: target.rest });
      }
      focusI = w.items.length - 1; focusJ = null;
      save(); sheet.close(); refresh(); window.scrollTo(0, 0);
    },
  });
}

function finishSheet(w) {
  const st = workoutStats(w);
  const total = w.items.reduce((s, it) => s + it.sets.length, 0);
  const prs = sessionPRs(w);
  const missing = total - st.sets;
  const dur = Date.now() - w.start;
  let feel = 7;
  openSheet({
    title: 'Terminer la séance',
    html: `<div class="rows">
        <div class="row"><span class="row-title">Durée</span><span class="row-end"><span class="num">${Math.round(dur / 60000)}</span> min</span></div>
        <div class="row"><span class="row-title">Séries</span><span class="row-end"><span class="num">${st.sets}</span> sur ${total}</span></div>
        <div class="row"><span class="row-title">Tonnage</span><span class="row-end"><span class="num">${fmt(st.volume / 1000, 2)}</span> t</span></div>
        ${prs.map((p) => `<div class="row"><span class="row-main"><span class="row-title">${esc(EXERCISES[p.ex]?.name)}</span><span class="row-sub" style="color:var(--yellow-ink)">Nouveau record</span></span><span class="row-end">${fmt(p.prev, 1)} → <span class="num">${fmt(p.best, 1)}</span></span></div>`).join('')}
      </div>
      ${missing > 0 ? `<p class="warn" style="margin-top:12px">${missing} série${missing > 1 ? 's' : ''} non cochée${missing > 1 ? 's ne seront pas comptées' : ' ne sera pas comptée'}.</p>` : ''}
      <p class="label">Difficulté ressentie</p>
      <div class="scale">${Array.from({ length: 10 }, (_, k) => `<button data-act="feel" data-v="${k + 1}" class="${k + 1 === feel ? 'on' : ''}">${k + 1}</button>`).join('')}</div>
      <div class="scale-legend"><span>facile</span><span>dur mais propre</span><span>à fond</span></div>
      <label class="label" for="notes">Notes</label>
      <textarea class="field" id="notes" rows="3" placeholder="Sommeil, douleur, sensations"></textarea>
      <div class="actions"><button class="btn primary" data-act="ok">Valider la séance</button></div>`,
    onAction(act, el, e, sheet) {
      if (act === 'feel') {
        feel = +el.dataset.v;
        sheet.body.querySelectorAll('.scale button').forEach((b) => b.classList.toggle('on', +b.dataset.v === feel));
        return;
      }
      if (act !== 'ok') return;
      w.feel = feel;
      w.notes = sheet.body.querySelector('#notes').value.trim();
      w.done = true;
      w.end = Date.now();
      save(); stopRest(); keepAwake(false); sheet.close();
      go('#/week');
      toast(prs.length ? `Séance validée, ${prs.length} record${prs.length > 1 ? 's' : ''}` : 'Séance validée');
    },
  });
}
