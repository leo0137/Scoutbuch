(() => {
  const PINS = { pyodide: "314.0.7", fmsave: "0.15.0" };
  const CACHE_VERSION = 9;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nf = new Intl.NumberFormat("de-DE");
  const num = (v, d = 0) => (v == null || Number.isNaN(v) ? "–" : v.toLocaleString("de-DE", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const money = (v) => v == null || Number.isNaN(v) ? "–" : v >= 1e6 ? num(v / 1e6, v >= 1e7 ? 0 : 1) + " Mio." : v >= 1e3 ? num(Math.round(v / 1e3)) + " Tsd." : num(v);
  const dayStr = (d) => (d <= -32768 ? "–" : new Date(d * 864e5).toLocaleDateString("de-DE", { timeZone: "UTC" }));
  const isoStr = (s) => (s ? new Date(s + "T00:00:00Z").toLocaleDateString("de-DE", { timeZone: "UTC" }) : "–");
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* Speicher gesperrt */ } } };

  let D = null, P, S, T, C, W, CL, N, G = null, TB = null, R = null;         // aufbereitete Daten
  let shortlist = store.get("scoutbuch.shortlist", {});

  /* ---------- Zwischenspeicher: Browser und, über den lokalen Server, der Ordner ---------- */
  function idb() {
    return new Promise((ok, no) => {
      const r = indexedDB.open("scoutbuch", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("save");
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
  }
  async function cacheGet() { try { const db = await idb(); return await new Promise((ok) => { const q = db.transaction("save").objectStore("save").get("last"); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch { return null; } }
  async function cachePut(v) { try { const db = await idb(); const t = db.transaction("save", "readwrite"); v ? t.objectStore("save").put(v, "last") : t.objectStore("save").delete("last"); } catch { /* ohne Zwischenspeicher */ } }
  const SERVER = location.protocol === "http:" && location.hostname === "localhost" && "CompressionStream" in window;
  async function serverMeta() { if (!SERVER) return undefined; try { const r = await fetch("/cache/meta", { cache: "no-store" }); if (r.status === 204) return null; return r.ok ? await r.json() : undefined; } catch { return undefined; } }
  async function pack(entry) {
    const buffers = []; let at = 0;
    const json = JSON.stringify(entry.data, (k, v) => { if (v instanceof ArrayBuffer) { const o = { $b: at, $n: v.byteLength }; buffers.push(v); at += v.byteLength; return o; } return v; });
    const enc = new TextEncoder(), body = enc.encode(json), len = new Uint32Array([body.length]);
    const gz = await new Response(new Blob([len, body, ...buffers]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
    const meta = enc.encode(JSON.stringify({ v: entry.v, readAt: entry.readAt, date: entry.data.meta.date, club: entry.data.meta.club }));
    return new Blob([enc.encode("SCB1"), new Uint32Array([meta.length]), meta, gz]);
  }
  async function unpack(buf) {
    const dv = new DataView(buf), dec = new TextDecoder();
    if (dec.decode(new Uint8Array(buf, 0, 4)) !== "SCB1") throw new Error("Format");
    const n = dv.getUint32(4, true), meta = JSON.parse(dec.decode(new Uint8Array(buf, 8, n)));
    const raw = await new Response(new Blob([new Uint8Array(buf, 8 + n)]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    const jl = new DataView(raw).getUint32(0, true), base = 4 + jl;
    const data = JSON.parse(dec.decode(new Uint8Array(raw, 4, jl)), (k, v) => (v && typeof v === "object" && v.$n !== undefined ? raw.slice(base + v.$b, base + v.$b + v.$n) : v));
    return { v: meta.v, readAt: meta.readAt, data };
  }
  async function serverPut(entry) {
    if (!SERVER) return false;
    try { return (await fetch("/cache", { method: "PUT", headers: { "X-Scoutbuch": "1" }, body: await pack(entry) })).status === 204; } catch { return false; }
  }

  /* ---------- Laden: bis zu zwei Worker, Teile erscheinen nach und nach ---------- */
  const PARTS = { players: "Spieler", fixtures: "Spiele", staff: "Mitarbeiter", stats: "Statistiken", competitions: "Trophäen", awards: "Awards", reports: "Spielberichte" };
  const GROUP = { a: ["players", "stats"], b: ["fixtures", "staff", "reports", "competitions", "awards"], all: Object.keys(PARTS) };
  let run = null, stale = false;
  const spare = [];
  function makeWorker() {
    const code = `(${window.workerMain})()`;
    // Aus einer Datei geöffnet (file://) erlaubt der Browser blob:-Module nicht, data:-Module schon.
    const url = location.protocol === "file:" ? "data:text/javascript;charset=utf-8," + encodeURIComponent(code) : URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    const w = new Worker(url, { type: "module" });
    w.postMessage({ type: "boot", ...PINS, source: window.READER_PY });
    return w;
  }
  const fast = () => $("fast").checked;
  // Den Leser schon laden, während der Startbildschirm zu sehen ist
  function prepare() { if (run) return; while (spare.length < (fast() ? 2 : 1)) { const w = makeWorker(); w.onerror = () => { const i = spare.indexOf(w); if (i >= 0) spare.splice(i, 1); }; spare.push(w); } }
  function showError(t) { $("progress").hidden = true; $("drop").hidden = false; $("error").hidden = false; $("error").textContent = t; }
  // Für den Zähler der Online-Version: nur feste Angaben, nie Inhalte oder Fehlertexte
  const tell = (detail) => window.dispatchEvent(new CustomEvent("scoutbuch", { detail }));
  const kindOf = (t) => /Fehler ist aufgetreten|Fehler aufgetreten/.test(t) ? /\(([A-Za-z]{2,40})\)\.$/.exec(t)?.[1] || "sonstiges" : /kein Football/.test(t) ? "kein-save" : /Spielversion/.test(t) ? "version" : /beschädigt/.test(t) ? "beschaedigt" : /zu wenig Speicher/.test(t) ? "speicher" : /geändert/.test(t) ? "geaendert" : /geladen werden/.test(t) ? "leser-offline" : /abgestürzt/.test(t) ? "absturz" : "sonstiges";
  const clock = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const pending = (p) => !!run && run.want.has(p);
  function stopRun() { if (!run) return; clearInterval(run.timer); run.workers.forEach((w) => w.terminate()); run = null; $("pill").hidden = true; }
  function load(file) {
    if (!/\.fm$/i.test(file.name)) return showError("Das ist keine .fm-Datei. Wähle einen Spielstand aus deinem games-Ordner.");
    stopRun();
    $("error").hidden = true; $("drop").hidden = true; $("progress").hidden = false;
    const me = (run = { file, data: {}, want: new Set(Object.keys(PARTS)), failed: new Set(), workers: new Set(), tried: {}, queue: [], opened: false, started: Date.now(), step: "Spielstand wird geöffnet" });
    me.timer = setInterval(() => tickRun(me), 500);
    if (fast()) { startGroup(me, "a"); startGroup(me, "b"); } else startGroup(me, "all");
    tickRun(me);
  }
  function tickRun(me) {
    if (run !== me) return;
    const t = clock(Date.now() - me.started), n = Object.keys(PARTS).length;
    $("barFill").style.width = Math.min(95, 6 + (Date.now() - me.started) / 280 / Math.max(0.5, (me.file.size / 240e6) ** 2)) + "%";
    $("progressText").textContent = `${me.step} … ${t} min. Die ersten Ansichten erscheinen, sobald die Spieler gelesen sind.`;
    $("pill").hidden = !me.opened; if (me.opened) $("pill").textContent = `Lädt noch (${n - me.want.size} von ${n}): ${[...me.want].map((p) => PARTS[p]).join(", ")} · ${t}`;
  }
  function startGroup(me, group) {
    const w = spare.shift() || makeWorker(); me.workers.add(w); me.tried[group] = (me.tried[group] || 0) + 1;
    const leave = () => { w.terminate(); me.workers.delete(w); };
    const fail = (text) => {
      if (run !== me) return; leave();
      const open = GROUP[group].filter((p) => me.want.has(p));
      // Zu wenig Speicher für zwei Worker: später allein noch einmal
      if (me.tried[group] < 2 && (me.workers.size || me.want.size < Object.keys(PARTS).length)) me.queue.push(group);
      else if (open.includes("players")) { stopRun(); tell({ type: "fehler", kind: kindOf(text) }); return showError(text); }
      else open.forEach((p) => { me.want.delete(p); me.failed.add(p); });
      next(me);
    };
    w.onerror = (e) => { e.preventDefault?.(); fail("Der Leser ist abgestürzt. " + (e.message || "Lade die Seite neu und versuche es noch einmal.")); };
    w.onmessage = ({ data }) => {
      if (run !== me) return;
      if (data.type === "progress") { if (group !== "b") me.step = "Wird gelesen: " + data.text; }
      else if (data.type === "part") addPart(me, data.name, data.data);
      else if (data.type === "failed") { if (PARTS[data.name]) { me.want.delete(data.name); me.failed.add(data.name); changed(data.name); next(me); } }
      else if (data.type === "error") fail(data.text);
      else if (data.type === "done") { leave(); next(me); }
      tickRun(me);
    };
    w.postMessage({ type: "open", file: me.file, group });
  }
  function next(me) {
    if (run !== me || me.workers.size) return;
    if (me.queue.length) return startGroup(me, me.queue.shift());
    if (!me.opened) { stopRun(); return showError("Die Spieler konnten aus diesem Spielstand nicht gelesen werden."); }
    const failed = me.failed; stopRun(); lastFailed = failed;
    const entry = { v: CACHE_VERSION, readAt: Date.now(), data: D };
    tell({ type: "fertig", game: D.meta.game, build: String(D.meta.build || "").split("+")[0], seconds: (Date.now() - me.started) / 1000, failed: failed.size });
    cachePut(entry); if (!failed.size) serverPut(entry).then((ok) => ok && note("Ergebnis im Ordner gespeichert. Auf deinen anderen Geräten öffnet es sich ohne Einlesen."));
    changed("ende");
  }
  let lastFailed = new Set();
  function addPart(me, name, data) {
    if (name === "clubs") { if (!me.data.clubs) Object.assign(me.data, data); }
    else { Object.assign(me.data, data); me.want.delete(name); }
    if (!me.opened) {
      if (!me.data.clubs || !me.data.players) return;
      me.opened = true; lastFailed = new Set(); $("progress").hidden = true; $("drop").hidden = false; open(me.data);
    } else if (PARTS[name]) { prep(name); changed(name); }
  }
  // Welche Ansicht muss neu gezeichnet werden, wenn ein Teil eintrifft?
  const USES = { home: ["fixtures", "staff", "stats", "competitions", "reports", "ende"], kader: ["fixtures", "competitions", "reports"], statistik: ["stats", "fixtures", "competitions"], titel: ["competitions", "stats"], awards: ["awards", "stats", "staff"], staff: ["staff"], verein: ["fixtures", "staff", "stats", "competitions", "reports"] };
  function changed(name) {
    if (!D || $("app").hidden || !USES[current]?.includes(name)) return;
    const busy = $("app").contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if (!$("drawer").hidden || busy) stale = true; else refreshView();
  }
  function refreshView() { stale = false; const y = scrollY; const el = $("app"); el.innerHTML = `<div class="view still"></div>`; views[current](el.firstChild); scrollTo(0, y); }
  const missing = (part) => pending(part) ? `<div class="empty">${PARTS[part]} werden noch gelesen. Die Ansicht erscheint von selbst.</div>` : `<div class="empty">${PARTS[part]} konnten aus diesem Spielstand nicht gelesen werden.</div>`;
  let noteTimer = 0;
  function note(text) { const n = $("note"); n.textContent = text; n.hidden = false; clearTimeout(noteTimer); noteTimer = setTimeout(() => (n.hidden = true), 7000); }
  window.scoutbuchLoad = load;

  $("file").onchange = (e) => e.target.files[0] && load(e.target.files[0]);
  $("fast").checked = store.get("scoutbuch.fast", (navigator.deviceMemory ?? 8) >= 8);
  $("fast").onchange = () => { store.set("scoutbuch.fast", fast()); while (spare.length > (fast() ? 2 : 1)) spare.pop().terminate(); prepare(); };
  for (const t of ["dragover", "dragleave", "drop"]) $("drop").addEventListener(t, (e) => { e.preventDefault(); $("drop").classList.toggle("over", t === "dragover"); if (t === "drop" && e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); });
  const screen = (app) => { for (const i of ["app", "tabs", "newSave", "findBtn"]) $(i).hidden = !app; $("start").hidden = app; };
  $("newSave").onclick = () => { closeDrawer(); screen(false); $("tray").hidden = true; $("back").hidden = !D; $("file").value = ""; prepare(); };
  $("back").onclick = () => { screen(true); tray(); };

  /* ---------- Aufbereiten ---------- */
  const U8 = (b) => new Uint8Array(b), I16 = (b) => new Int16Array(b), I32 = (b) => new Int32Array(b), F32 = (b) => new Float32Array(b), F64 = (b) => new Float64Array(b);
  const slice = (buf, A, n, names) => Object.fromEntries(names.map((k, i) => [k, new A(buf, i * n * A.BYTES_PER_ELEMENT, n)]));

  const PREP = {
    players() {
      const c = D.clubs, p = D.players; N = D.nations;
      CL = { ...c, uid: F64(c.uid), uq: F64(c.uq), nation: I16(c.nation), gender: U8(c.gender), rep: I16(c.rep) };
      P = { ...p, uid: F64(p.uid), uniqueId: F64(p.uniqueId), club: I32(p.club), slot: I16(p.slot), age: U8(p.age), birth: I32(p.birth), nation: I16(p.nation), height: U8(p.height), ca: U8(p.ca), pa: U8(p.pa), rep: I16(p.rep), left: U8(p.left), right: U8(p.right), value: F64(p.value), wage: F64(p.wage), end: I32(p.end), loan: U8(p.loan), loanClub: I32(p.loanClub), loanEnd: I32(p.loanEnd), gender: U8(D.gender || p.gender) };
      P.pos = slice(p.pos, Uint8Array, p.count, p.posNames); P.attr = slice(p.attr, Uint8Array, p.count, p.attrNames); P.pers = slice(p.pers, Uint8Array, p.count, p.persNames);
      P.lname = P.name.map(fold); MK = VM = null; rosterKey = "";
      const q = p.clause, qp = I32(q.p), qk = U8(q.k), qv = F64(q.v), qc = U8(q.c); P.clauses = new Map();
      for (let n = 0; n < qp.length; n++) { const l = P.clauses.get(qp[n]), x = [qk[n], qv[n], qc[n]]; l ? l.push(x) : P.clauses.set(qp[n], [x]); }
      P.byId = new Map(); P.uniqueId.forEach((u, i) => P.byId.set(u, i));
      P.byUid = new Map(); P.uid.forEach((u, i) => P.byUid.set(u, i));
      P.main = P.lname.map((_, i) => POS.filter(([k]) => P.pos[k][i] >= 18).map(([, s]) => s).join(", "));
    },
    stats() {
      const s = D.stats; S = null; if (!s) return;
      if (D.gender) P.gender = U8(D.gender);
      S = { count: s.count, current: s.current, p: I32(s.p), season: I16(s.season), kind: U8(s.kind), club: I32(s.club) };
      for (const k of ["starts", "substitute_appearances", "minutes", "goals", "assists", "player_of_the_match", "yellow_cards", "red_cards", "clean_sheets", "key_passes", "goals_allowed"]) S[k] = I16(s[k]);
      for (const k of ["rating", "xg", "xa"]) S[k] = F32(s[k]);
      S.seasons = [...new Set(S.season)].filter((y) => y >= S.current - 30).sort((a, b) => b - a);
      const cnt = {}; for (let i = 0; i < S.count; i++) cnt[S.season[i]] = (cnt[S.season[i]] || 0) + 1;
      S.seasons = S.seasons.filter((y) => cnt[y] > 1000);
      S.byP = new Map(); for (let i = 0; i < S.count; i++) { const a = S.byP.get(S.p[i]); a ? a.push(i) : S.byP.set(S.p[i], [i]); }
    },
    staff() {
      const t = D.staff; T = null; if (!t) return;
      T = { ...t, uid: F64(t.uid), age: U8(t.age), nation: I16(t.nation), club: I32(t.club), slot: I16(t.slot), human: U8(t.human), ca: U8(t.ca), pa: U8(t.pa), wage: F64(t.wage), start: I32(t.start), end: I32(t.end) };
      T.rec = slice(t.rec, Int16Array, t.count, ["w", "d", "l", "gf", "ga"]); T.now = slice(t.now, Int16Array, t.count, ["w", "d", "l", "gf", "ga"]); T.official = U8(t.official); T.attr = slice(t.attr, Uint8Array, t.count, t.attrNames); T.lname = T.name.map(fold);
      T.byUid = new Map(); T.uid.forEach((u, i) => T.byUid.set(u, i));
    },
    awards() { W = null; if (D.awards) buildAwards(D.awards); },
    competitions() { C = null; rosterKey = ""; leagueCache.clear(); profCache.clear(); if (D.comps) buildComps(D.comps); },
    fixtures() { prepGames(); profCache.clear(); },
    reports() { MK = null; prepReports(); profCache.clear(); },
  };
  // Der Karrierebeginn kommt aus den Statistiken, Awards brauchen zusätzlich die Mitarbeiter.
  const ALSO = { stats: ["competitions", "awards"], staff: ["awards"] };
  function prep(name) { PREP[name](); (ALSO[name] || []).forEach((n) => PREP[n]()); }

  function open(data) {
    D = data; kp = { slot: 0, h: 0, age: 32 }; S = T = C = W = G = TB = R = null; trail = []; lt = { comp: null, y: null };
    for (const n of ["players", "stats", "staff", "competitions", "awards", "fixtures", "reports"]) PREP[n]();
    $("dlClubs").innerHTML = [...new Set(CL.name)].filter(Boolean).map((i) => `<option value="${esc(i)}">`).slice(0, 30000).join("");
    screen(true); compare = []; tray();
    $("saveInfo").textContent = [D.meta.manager, D.meta.club, isoStr(D.meta.date), D.meta.game + " " + (D.meta.build || "").split("+")[0]].filter(Boolean).join(" · ") + ".";
    const names = [["home", "Zentrale"], ["kader", "Kaderplaner"], ["talente", "Talente"], ["spieler", "Spieler"], ["statistik", "Statistiken"], ["titel", "Trophäen"], ["awards", "Awards"], ["staff", "Mitarbeiter"], ["liste", "Shortlist"]];
    $("tabs").innerHTML = names.map(([k, n]) => `<button data-v="${k}">${n}</button>`).join("");
    $("tabs").onclick = (e) => e.target.dataset.v && go(e.target.dataset.v);
    for (const f of [sf, kf, af, mf]) { delete f.first; delete f.preset; } sf.season = null;
    nations = null; go(names.some(([k]) => "#" + k === location.hash) ? location.hash.slice(1) : "home");
  }
  function fold(s) { return String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ø/g, "o").replace(/ł/g, "l").replace(/ß/g, "ss").replace(/ı/g, "i").replace(/æ/g, "ae").replace(/đ/g, "d"); }
  const nat = (id) => (id < 0 ? "–" : NATION_NAMES[N[id]] || "Nation " + id);
  const club = (i) => (i < 0 ? "Vereinslos" : CL.name[i]);
  const own = () => D.meta.clubIndex;
  const seasonName = (y) => `${y}/${String((y + 1) % 100).padStart(2, "0")}`;
  let nations = null;
  function nationOptions(sel) {
    if (!nations) { const cnt = new Map(); for (const n of P.nation) cnt.set(n, (cnt.get(n) || 0) + 1); nations = [...cnt].filter(([id]) => id >= 0 && NATION_NAMES[N[id]]).map(([id]) => [id, nat(id)]).sort((a, b) => a[1].localeCompare(b[1], "de")); }
    return `<option value="">Alle</option>` + nations.map(([id, n]) => `<option value="${id}" ${String(id) === String(sel) ? "selected" : ""}>${esc(n)}</option>`).join("");
  }
  const opt = (list, sel) => list.map(([v, n]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(n)}</option>`).join("");
  const GENDER = [["0", "Nur Männer"], ["1", "Nur Frauen"], ["", "Alle"], ["2", "Unbekannt (vereinslos)"]];

  const views = {};
  const mode = (k) => store.get("scoutbuch.mode." + k, "karten");
  let current = "";
  function go(v) {
    stale = false; closeDrawer(); hideTip(); current = v; try { history.replaceState(null, "", "#" + v); } catch { /* file:// */ }
    for (const b of $("tabs").children) b.dataset.v === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
    const el = $("app"); el.innerHTML = `<div class="view"></div>`; views[v](el.firstChild); window.scrollTo(0, 0);
  }
  const SHIRT = `<svg viewBox="0 0 46 44" aria-hidden="true"><path d="M15 2 2 9l5 11 5-2v24h22V18l5 2 5-11L31 2c-2 5-14 5-16 0Z"/></svg>`;
  const CUP = `<svg viewBox="0 0 44 44" aria-hidden="true"><path d="M12 4h20v4h7v5c0 6-4 9-9 10-1 3-3 5-6 6v5h7v6H13v-6h7v-5c-3-1-5-3-6-6-5-1-9-4-9-10V8h7V4Zm-3 8v1c0 3 2 5 4 5-1-2-1-4-1-6H9Zm23 0c0 2 0 4-1 6 2 0 4-2 4-5v-1h-3Z"/></svg>`;
  const bestPos = (i) => { let b = POS[0], v = -1; for (const p of POS) if (P.pos[p[0]][i] > v) { v = P.pos[p[0]][i]; b = p; } return b; };
  // Bilder aus dem FM-Grafikordner (gfx.js): ohne Paket bleiben Trikot und Text
  const gimg = window.gfxImg, logo = (i) => (i >= 0 && CL.uq[i] > 0 ? gimg("club", CL.uq[i], "lg") : ""), flag = (id) => (id >= 0 && N?.[id] > 0 ? gimg("flag", N[id], "fl") : ""), compImg = (c, cls) => gimg("comp", C?.key.get(c), cls);
  const shirt = (i, text) => `<span class="shirt ${own() >= 0 && P.club[i] === own() ? "own" : ""}">${SHIRT}<b>${text || bestPos(i)[1]}</b>${gimg("face", P.uniqueId[i])}</span>`;
  const ring = (i) => `<span class="ring" style="--c:${P.ca[i] / 2};--p:${P.pa[i] / 2}" data-tip="Fähigkeit ${P.ca[i]} von 200&#10;Potenzial ${P.pa[i]} von 200"><span>${P.ca[i]}<small>${P.pa[i]}</small></span></span>`;
  const pctRing = (v, sub) => `<span class="ring" style="--c:${v || 0};--p:${v || 0}"><span>${num(v)}<small>${sub}</small></span></span>`;
  const star = (i) => { const on = !!shortlist[P.uniqueId[i]]; return `<button class="star ${on ? "on" : ""}" data-star="${i}" aria-pressed="${on}" aria-label="${esc(P.name[i])} ${on ? "von der Shortlist nehmen" : "auf die Shortlist setzen"}">${on ? "★" : "☆"}</button>`; };
  const cmpBtn = (i) => `<button class="cmp" data-cmp="${i}" aria-pressed="${compare.includes(i)}">Vergleichen</button>`;
  const plink = (i) => `<button class="link" data-player="${i}">${esc(P.name[i])}</button>`;
  const sline = (i) => `${P.age[i]} J. · ${flag(P.nation[i])}${esc(nat(P.nation[i]))} · ${logo(P.club[i])}${esc(club(P.club[i]))}`;
  // Sieben Achsen, je Mittel aus wenigen Attributen
  const AX = { f: [["Tempo", ["acceleration", "pace"]], ["Abschluss", ["finishing", "composure", "long_shots"]], ["Passen", ["passing", "vision", "technique"]], ["Dribbling", ["dribbling", "first_touch", "agility"]], ["Defensive", ["tackling", "marking", "positioning"]], ["Physis", ["strength", "stamina", "jumping_reach"]], ["Kopf", ["decisions", "anticipation", "determination"]]],
    g: [["Reflexe", ["reflexes"]], ["Fangen", ["handling", "throwing"]], ["Stellung", ["positioning", "one_on_ones"]], ["Luft", ["aerial_reach", "command_of_area", "jumping_reach"]], ["Aufbau", ["kicking", "passing", "first_touch"]], ["Physis", ["strength", "agility", "acceleration"]], ["Kopf", ["decisions", "anticipation", "concentration"]]] };
  const axes = (i) => AX[P.pos.gk[i] >= 15 ? "g" : "f"].map(([n, l]) => [n, l.reduce((s, k) => s + P.attr[k][i], 0) / l.length]);
  const mini = (i) => `<div class="mini">${axes(i).map(([n, v]) => `<span data-tip="${n}: ${num(v, 1)} von 20"><i style="--v:${v}"></i>${n.slice(0, 3).toUpperCase()}</span>`).join("")}</div>`;
  const pcard = (i, extra = "") => `<div class="pc" data-player="${i}"><div class="r">${shirt(i)}<div class="who">${plink(i)}<div class="sub">${sline(i)}</div></div>${ring(i)}</div>${mini(i)}<div class="ft"><span>${Number.isNaN(P.value[i]) ? "" : money(P.value[i]) + " · "}${P.main[i] || bestPos(i)[1]}</span><span class="acts">${cmpBtn(i)}${star(i)}</span></div>${extra}</div>`;
  const prow = (i, n, val) => `<li data-player="${i}">${n ? `<span class="no">${n}</span>` : ""}${shirt(i)}<div class="who">${plink(i)}<div class="sub">${sline(i)}</div></div>${val ?? ring(i)}</li>`;
  const seg = (id, list, sel, label) => `<div class="seg" id="${id}" role="group" aria-label="${label}">${list.map(([v, n]) => `<button data-s="${esc(v)}" aria-pressed="${String(v) === String(sel)}">${esc(n)}</button>`).join("")}</div>`;
  const onSeg = (id, fn) => ($(id).onclick = (e) => { const b = e.target.closest("[data-s]"); if (!b) return; for (const x of $(id).children) x.setAttribute("aria-pressed", x === b); fn(b.dataset.s); });
  const MODE = [["karten", "Karten"], ["tabelle", "Tabelle"]];

  /* Vergleich, Suche, Hinweise */
  let compare = [];
  function tray() {
    const t = $("tray"); t.hidden = !compare.length;
    t.innerHTML = compare.map((i) => `<span class="acts">${shirt(i)}<b>${esc(P.name[i])}</b><button class="cmp" data-cmp="${i}" aria-label="${esc(P.name[i])} entfernen">×</button></span>`).join("") + (compare.length === 2 ? `<button class="btn primary" data-showcmp>Vergleich ansehen</button>` : `<span class="sub">Wähle einen zweiten Spieler</span>`);
    document.querySelectorAll("[data-cmp][aria-pressed]").forEach((b) => b.setAttribute("aria-pressed", compare.includes(+b.dataset.cmp)));
  }
  function toggleCmp(i) { const at = compare.indexOf(i); if (at >= 0) compare.splice(at, 1); else { if (compare.length === 2) compare.shift(); compare.push(i); } tray(); }
  function toggleStar(i) {
    const id = P.uniqueId[i];
    if (shortlist[id]) delete shortlist[id];
    else shortlist[id] = { note: "", stage: "0", date: D.meta.date, ca: P.ca[i], pa: P.pa[i], name: P.name[i], club: club(P.club[i]) };
    store.set("scoutbuch.shortlist", shortlist);
    document.querySelectorAll(`[data-star="${i}"]`).forEach((b) => (b.outerHTML = star(i)));
    if (current === "liste" && $("drawer").hidden) go("liste");
  }
  document.addEventListener("click", (e) => {
    const c = (s) => e.target.closest(s);
    if (c("[data-star]")) return toggleStar(+c("[data-star]").dataset.star);
    if (c("[data-cmp]")) return toggleCmp(+c("[data-cmp]").dataset.cmp);
    if (c("[data-showcmp]")) return compareView();
    if (c("[data-vs]")) { compare = c("[data-vs]").dataset.vs.split(",").map(Number); tray(); return compareView(); }
    if (c("[data-sim]")) return playerDrawer(+c("[data-sim]").dataset.sim, "aehnlich");
    if (c("[data-plan]")) { kp.slot = +c("[data-plan]").dataset.plan; kp.h = 0; return go("kader"); }
    if (c("textarea, select, input, summary")) return;
    if (c("[data-club]") && !c("[data-club]").matches("[data-player]")) { const b = c("[data-club]"); return closePalette(), openClub(+b.dataset.club, b.dataset.ctab); }
    if (c("[data-player]")) return closePalette(), playerDrawer(+c("[data-player]").dataset.player);
    if (c("[data-staff]")) return closePalette(), staffDrawer(+c("[data-staff]").dataset.staff);
    if (c("[data-comp]")) return compDrawer(+c("[data-comp]").dataset.comp);
    if (c("[data-award]")) return awardDrawer(+c("[data-award]").dataset.award);
    if (c("[data-go]")) return go(c("[data-go]").dataset.go);
    if (e.target.id === "drawer") closeDrawer();
    if (e.target.id === "palette") closePalette();
  });
  function hideTip() { $("tip").hidden = true; }
  function showTip(el, x, y) { const t = $("tip"); t.textContent = el.dataset.tip; t.hidden = false; const r = t.getBoundingClientRect(); t.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + "px"; t.style.top = (y - r.height - 14 < 8 ? y + 18 : y - r.height - 14) + "px"; }
  document.addEventListener("pointermove", (e) => { const el = e.target.closest?.("[data-tip]"); el ? showTip(el, e.clientX, e.clientY) : hideTip(); });
  document.addEventListener("focusin", (e) => { const el = e.target.closest?.("[data-tip]"); if (el && e.target === el) { const r = el.getBoundingClientRect(); showTip(el, r.left + r.width / 2, r.top); } else hideTip(); });
  function closePalette() { $("palette").hidden = true; }
  function openPalette() {
    if (!D) return;
    const p = $("palette"); p.hidden = false; let hits = [], at = 0;
    p.innerHTML = `<div class="pal" role="dialog" aria-label="Suche"><input id="palQ" placeholder="Spieler, Verein oder Mitarbeiter suchen" autocomplete="off" aria-label="Suche"><ul class="list" id="palL"></ul></div>`;
    const draw = () => {
      const q = fold($("palQ").value.trim()); hits = [];
      if (q.length > 1) {
        const a = []; for (let i = 0; i < P.count; i++) if (P.lname[i].includes(q)) a.push(i);
        a.sort((x, y) => P.rep[y] - P.rep[x]); hits = a.slice(0, 8).map((i) => ["p", i]);
        const v = []; for (let i = 0; i < CL.name.length; i++) if (fold(CL.name[i]).includes(q) || fold(CL.full[i]).includes(q)) v.push(i);
        v.sort((x, y) => CL.rep[y] - CL.rep[x]); hits.push(...v.slice(0, 5).map((i) => ["c", i]));
        if (T) { const b = []; for (let i = 0; i < T.count; i++) if (T.lname[i].includes(q)) b.push(i); b.sort((x, y) => T.ca[y] - T.ca[x]); hits.push(...b.slice(0, 5).map((i) => ["s", i])); }
      }
      at = 0;
      $("palL").innerHTML = hits.map(([k, i], n) => k === "p" ? `<li data-player="${i}" aria-selected="${!n}">${shirt(i)}<div class="who"><b>${esc(P.name[i])}</b><div class="sub">${sline(i)}</div></div>${ring(i)}</li>` : k === "c" ? `<li data-club="${i}" aria-selected="${!n}"><div class="who"><b>${esc(CL.full[i] || CL.name[i])}</b><div class="sub">Verein · ${esc(nat(CL.nation[i]))}${CL.gender[i] === 1 ? " · Frauen" : ""}</div></div></li>` : `<li data-staff="${i}" aria-selected="${!n}"><div class="who"><b>${esc(T.name[i])}</b><div class="sub">${esc(jobName(i))} · ${esc(club(T.club[i]))}</div></div></li>`).join("") || `<li class="sub">${q.length > 1 ? "Keine Treffer" : "Tippe mindestens zwei Buchstaben"}</li>`;
    };
    $("palQ").oninput = draw;
    $("palQ").onkeydown = (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, Math.min(hits.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))); [...$("palL").children].forEach((l, n) => { l.setAttribute("aria-selected", n === at); if (n === at) l.scrollIntoView({ block: "nearest" }); }); }
      if (e.key === "Enter" && hits[at]) { const [k, i] = hits[at]; closePalette(); k === "p" ? playerDrawer(i) : k === "c" ? openClub(i) : staffDrawer(i); }
    };
    draw(); $("palQ").focus();
  }
  $("findBtn").onclick = openPalette;
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
    if (e.key === "Escape") { if (!$("palette").hidden) closePalette(); else closeDrawer(); }
  });
  $("theme").onclick = () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; document.documentElement.dataset.theme = t; try { localStorage.setItem("scoutbuch.theme", t); } catch { /* gesperrt */ } };

  /* ---------- Zentrale ---------- */
  const seasonOf = (d) => (+d.slice(5, 7) >= 7 ? +d.slice(0, 4) : +d.slice(0, 4) - 1);
  function pointsChart(series) {
    const w = 720, h = 250, L = 34, R = 92, B = 26, Tp = 10, n = Math.max(...series.map((s) => s.v.length), 2), max = Math.ceil(Math.max(...series.map((s) => s.v.at(-1)?.p || 0), 10) / 10) * 10;
    const x = (i) => L + ((w - L - R) * i) / (n - 1), y = (v) => h - B - ((h - B - Tp) * v) / max;
    const ticks = [0, max / 2, max];
    return `<div class="legend">${series.map((s) => `<span><i style="background:${s.col}"></i>${s.name}</span>`).join("")}</div><svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Punkte je Spieltag">${ticks.map((t) => `<line class="g" x1="${L}" x2="${w - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${t}</text>`).join("")}<text x="${L}" y="${h - 4}">Spieltag 1</text><text x="${x(n - 1)}" y="${h - 4}" text-anchor="end">${n}</text>` +
      series.map((s) => { const e = s.v.at(-1); return `<path d="${s.v.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.p)}`).join("")}" fill="none" stroke="${s.col}" stroke-width="2"/><circle cx="${x(s.v.length - 1)}" cy="${y(e.p)}" r="5" fill="${s.col}" stroke="var(--card)" stroke-width="2"/><text x="${x(s.v.length - 1) + 10}" y="${y(e.p) + 4}" style="fill:var(--fg);font-weight:600">${e.p} Pkt.</text>`; }).join("") +
      Array.from({ length: n }, (_, i) => `<rect x="${x(i) - (w - L - R) / (n - 1) / 2}" y="${Tp}" width="${(w - L - R) / (n - 1)}" height="${h - B - Tp}" fill="transparent" data-tip="${esc(`Spieltag ${i + 1}\n` + series.filter((s) => s.v[i]).map((s) => `${s.name}: ${s.v[i].p} Punkte (${s.v[i].t})`).join("\n"))}"/>`).join("") + `</svg>`;
  }
  views.home = (el) => {
    const o = own(), M = (D.matches || []).filter((m) => m.o), now = S?.current ?? seasonOf(D.meta.date);
    const squad = []; if (o >= 0) for (let i = 0; i < P.count; i++) if (P.club[i] === o) squad.push(i);
    const cur = M.filter((m) => seasonOf(m.d) === now), w = cur.filter((m) => m.f > m.a).length, d = cur.filter((m) => m.f === m.a).length;
    const lg = o >= 0 ? leagueOf(o, now) : null, tr = lg !== null ? TB.by.get(`${lg}|${now}`) : null, old = (D.tables || []).find((t) => t.year === now) || (D.tables || []).at(-1), tb = tr ? { comp: lg, year: now } : old, at = tr ? tr.findIndex((i) => TB.club[i] === o) : -1, place = tr ? (at >= 0 && TB.p[tr[at]] ? at + 1 : 0) : old ? old.rows.findIndex((r) => r[7]) + 1 : 0;
    const me = T ? T.name.findIndex((_, i) => T.human[i]) : -1;
    const last = M.slice(-14), mx = Math.max(1, ...last.map((m) => Math.abs(m.f - m.a)));
    const seasonPts = (y) => { const t = (D.tables || []).find((q) => q.year === y); if (!t) return null; let p = 0; return M.filter((m) => m.c === t.comp && m.y === y).map((m) => { p += m.f > m.a ? 3 : m.f === m.a ? 1 : 0; return { p, t: `${m.f}:${m.a} ${m.opp}` }; }); };
    const ser = [[now, "var(--s1)"], [now - 1, "var(--s2)"]].map(([y, col]) => ({ name: seasonName(y), col, v: seasonPts(y) })).filter((s) => s.v?.length);
    const scor = new Map(); if (S && o >= 0) for (let i = 0; i < S.count; i++) if (S.season[i] === now && S.club[i] === o && S.kind[i] !== 3) { const r = scor.get(S.p[i]) || { p: S.p[i], g: 0, a: 0 }; r.g += S.goals[i]; r.a += S.assists[i]; scor.set(S.p[i], r); }
    const top = [...scor.values()].sort((a, b) => b.g + b.a - a.g - a.a).slice(0, 6);
    const gems = squad.filter((i) => P.age[i] <= 21).sort((a, b) => P.pa[b] - P.pa[a]).slice(0, 6);
    const pl = squad.length ? squadPlan(0) : null, needs = pl ? squadNeeds(pl).slice(0, 4) : [], exp = pl ? squadContracts().filter((x) => x.keep).slice(0, 3) : [];
    const big = C ? [1301394, 1301396, 22, 1301410, 11, 67, 32, 16].map((k) => C.idOf.get(String(k))).map((c) => [c, C.by.get(c)?.[0]]).filter((x) => x[1] && compInfo(x[0])).slice(0, 6) : [];
    const best = (() => { const r = []; for (let i = 0; i < P.count; i++) if (P.age[i] && P.age[i] <= 19 && P.gender[i] === 0 && P.club[i] !== o) r.push(i); return r.sort((a, b) => P.pa[b] - P.pa[a]).slice(0, 4); })();
    el.innerHTML = `<section class="hero turf">${own() >= 0 ? logo(own()).replace('class="g lg"', 'class="g crest"') : ""}<div><p>${esc(D.meta.manager || "Karriere")} · ${isoStr(D.meta.date)}</p><h1>${own() >= 0 ? `<button class="link inv" data-club="${own()}">${esc(D.meta.club)}</button>` : "Ohne Verein"}</h1>${tb && place ? `<p>Platz ${place}, ${esc(compLabel(tb.comp))} ${seasonName(tb.year)}</p>` : ""}</div><div class="nums">${cur.length ? `<div><b>${w}–${d}–${cur.length - w - d}</b>Siege, Remis, Niederlagen</div><div><b>${num((100 * w) / cur.length)} %</b>Siegquote Saison</div>` : ""}${me >= 0 && games(me) ? `<div><b>${num(winPct(me), 1)} %</b>Siegquote gesamt</div>` : ""}${squad.length ? `<div><b>${squad.filter((i) => P.slot[i] === 0).length}</b>Spieler im Kader</div>` : ""}</div></section>
      <div class="grid">
      ${ser.length ? `<section class="panel c8"><div class="ph"><h3>Punkteverlauf in der Liga</h3><button class="btn" data-go="statistik">Alle Statistiken</button></div>${pointsChart(ser)}</section>` : ""}
      ${last.length ? `<section class="panel c4"><h3>Letzte ${last.length} Pflichtspiele</h3><div class="form">${last.map((m) => { const x = m.f - m.a, k = x > 0 ? "w" : x < 0 ? "l" : "d"; return `<div class="${k}" tabindex="0" data-tip="${esc(`${isoStr(m.d)} · ${compLabel(m.c)}\n${m.h ? "gegen" : "bei"} ${m.opp}: ${m.f}:${m.a}`)}">${x ? `<i style="height:${Math.max(10, (Math.abs(x) / mx) * 100)}%"></i>` : ""}<b>${x > 0 ? "S" : x < 0 ? "N" : "U"}</b></div>`; }).join("")}</div><p class="sub">Balkenhöhe zeigt die Tordifferenz. Fahre darüber für das Ergebnis.</p></section>` : ""}
      ${D.next?.length ? `<section class="panel c4"><h3>Nächste Gegner</h3><ul class="list">${D.next.slice(0, 5).map((m) => `<li><div class="who">${m.oi >= 0 ? clink(m.oi) : esc(m.opp)}<div class="sub">${isoStr(m.d)} · ${m.h ? "Heim" : "Auswärts"} · ${esc(compLabel(m.c))}</div></div>${m.oi >= 0 ? `<button class="btn" data-club="${m.oi}" data-ctab="plan">Gegnerplan</button>` : ""}</li>`).join("")}</ul></section>` : ""}
      ${top.length ? `<section class="panel c4"><h3>Scorer der Saison</h3><ul class="list">${top.map((r, n) => prow(r.p, n + 1, `<span class="val" data-tip="${r.g} Tore, ${r.a} Vorlagen">${r.g + r.a}</span>`)).join("")}</ul></section>` : ""}
      ${gems.length ? `<section class="panel c4"><h3>Juwelen im eigenen Verein</h3><ul class="list">${gems.map((i, n) => prow(i, n + 1)).join("")}</ul></section>` : ""}
      ${needs.length || exp.length ? `<section class="panel c4"><div class="ph"><h3>Handlungsbedarf im Kader</h3><button class="btn" data-go="kader">Kaderplaner</button></div><ul class="list">${needs.map((x) => `<li data-plan="${x.k}"><div class="who"><button class="link" data-plan="${x.k}">${esc(x.t)}</button><div class="sub">${esc(x.w)}</div></div></li>`).join("")}${exp.map((x) => prow(x.i, 0, `<span class="sub">Vertrag bis ${dayStr(P.end[x.i])}</span>`)).join("")}</ul></section>` : ""}
      ${big.length ? `<section class="panel c4"><div class="ph"><h3>Amtierende Titelträger</h3><button class="btn" data-go="titel">Alle</button></div><ul class="list">${big.map(([c, r]) => `<li data-comp="${c}">${compImg(c, "cl")}<div class="who"><button class="link" data-comp="${c}">${((w) => (w.club >= 0 ? logo(w.club) : ""))(teamInfo(r.w))}${esc(teamInfo(r.w).name)}</button><div class="sub">${esc(compInfo(c).name)} ${r.y}</div></div></li>`).join("")}</ul></section>` : ""}
      <section class="panel c8"><div class="ph"><h3>Die größten Talente der Welt bis 19</h3><button class="btn" data-go="talente">Je Position</button></div><div class="cards">${best.map((i) => pcard(i)).join("")}</div></section></div>`;
  };

  /* ---------- Talente ---------- */
  const tf = { age: 21, g: "0", min: 18, sort: "pa", pos: "stc", nation: "", value: "", noown: false };
  const SPOTS = { stc: [50, 9], aml: [18, 20], amc: [50, 25], amr: [82, 20], ml: [13, 38], mc: [50, 42], mr: [87, 38], dm: [50, 58], wbl: [12, 59], wbr: [88, 59], dl: [18, 76], dc: [50, 76], dr: [82, 76], gk: [50, 92] };
  function bestFor(pos, n) {
    const r = [], a = P.pos[pos];
    for (let i = 0; i < P.count; i++) {
      if (a[i] < tf.min || P.age[i] > tf.age || !P.age[i]) continue;
      if (tf.g !== "" && P.gender[i] !== +tf.g) continue;
      if (tf.nation !== "" && P.nation[i] !== +tf.nation) continue;
      if (tf.value && !(P.value[i] <= tf.value * 1e6)) continue;
      if (tf.noown && P.club[i] === own()) continue;
      r.push(i);
    }
    const key = tf.sort === "pa" ? (i) => P.pa[i] * 1000 + P.ca[i] : tf.sort === "ca" ? (i) => P.ca[i] * 1000 + P.pa[i] : (i) => P.pa[i] + P.ca[i];
    return { total: r.length, list: r.sort((x, y) => key(y) - key(x)).slice(0, n) };
  }
  views.talente = (el) => {
    el.innerHTML = `<div class="head"><div><h2>Die besten Talente je Position</h2><p>Klicke auf eine Position auf dem Feld.</p></div></div>
      <div class="panel"><div class="tools">
        <div class="rng" style="min-width:210px"><span class="lb">Höchstalter <b id="tAgeV">${tf.age}</b></span><input type="range" id="tAge" min="15" max="25" value="${tf.age}" aria-label="Höchstalter" style="accent-color:var(--accent)"></div>
        <label class="f">Geschlecht<select id="tG">${opt(GENDER.slice(0, 3), tf.g)}</select></label>
        <label class="f">Nationalität<select id="tNat">${nationOptions(tf.nation)}</select></label>
        <label class="f">Marktwert bis (Mio.)<input type="number" id="tVal" min="0" value="${tf.value}" placeholder="egal"></label>
        <div class="f">Sortiert nach${seg("tSort", [["pa", "Potenzial"], ["ca", "Fähigkeit"], ["sum", "Beides"]], tf.sort, "Sortierung")}</div>
        <label class="chk"><input type="checkbox" id="tOwn" ${tf.noown ? "checked" : ""}>Ohne eigene Spieler</label>
      </div></div>
      <div class="talent"><div class="pitch" id="pitch"></div><div class="panel"><h3 id="tTitle"></h3><ol class="list" id="tList"></ol></div></div>`;
    const draw = () => {
      $("tAgeV").textContent = tf.age;
      $("pitch").innerHTML = `<span class="mid-line"></span>` + POS.map(([k, s, full]) => {
        const b = bestFor(k, 1).list[0];
        return `<button class="spot" style="left:${SPOTS[k][0]}%;top:${SPOTS[k][1]}%" data-pos="${k}" aria-pressed="${k === tf.pos}" aria-label="${full}">${b == null ? "" : gimg("face", P.uniqueId[b], "sf")}<b>${s}</b>${b == null ? `<span class="pl">–</span>` : `<span class="pa">${P.pa[b]}</span><span class="pl">${esc(P.name[b])}</span>`}</button>`;
      }).join("");
      const { total, list } = bestFor(tf.pos, 20);
      $("tTitle").textContent = `${POS.find((p) => p[0] === tf.pos)[2]}: Top ${list.length} von ${nf.format(total)}`;
      $("tList").innerHTML = list.map((i, n) => `<li data-player="${i}"><span class="no">${n + 1}</span>${shirt(i, POS.find((p) => p[0] === tf.pos)[1])}<div class="who">${plink(i)}<div class="sub">${sline(i)} · ${money(P.value[i])}</div></div>${ring(i)}<span class="acts">${cmpBtn(i)}${star(i)}</span></li>`).join("") || `<li>Keine Talente mit diesen Filtern. Erhöhe das Höchstalter oder den Marktwert.</li>`;
    };
    el.oninput = (e) => { if (!e.target.id) return; tf.age = +$("tAge").value; tf.g = $("tG").value; tf.nation = $("tNat").value; tf.value = +$("tVal").value || ""; tf.noown = $("tOwn").checked; draw(); };
    onSeg("tSort", (v) => { tf.sort = v; draw(); });
    $("pitch").onclick = (e) => { const b = e.target.closest("[data-pos]"); if (b) { tf.pos = b.dataset.pos; draw(); document.querySelector(`#pitch [data-pos="${tf.pos}"]`).focus({ preventScroll: true }); } };
    draw();
  };

  /* ---------- Rollen, Prognose, Markt: gemeinsame Grundlage für Profil, Spielersuche, Schnäppchen und Kaderplaner ---------- */
  const ROLE = new Map(ROLES.map((r) => [r.key, r])), rolesAt = (pos) => ROLES.filter((r) => r.pos.includes(pos));
  const posShort = (k) => POS.find((p) => p[0] === k)[1], posFull = (k) => POS.find((p) => p[0] === k)[2];
  const familiar = (v) => (v >= 18 ? 1 : 1 - (18 - v) * 0.012);
  // Eignung in Prozent: gewichtetes Mittel der Attribute, auf fremder Position mit Abzug
  function fit(i, role, pos) {
    const r = ROLE.get(role); let s = 0, w = 3 * r.main.length + r.side.length;
    for (const a of r.main) s += 3 * P.attr[a][i];
    for (const a of r.side) s += P.attr[a][i];
    if (r.foot && /[rl]$/.test(pos)) { s += 2 * (pos.endsWith("r") === (r.foot === "out") ? P.right : P.left)[i]; w += 2; }
    return (5 * s / w) * familiar(P.pos[pos][i]);
  }
  const fitAny = (i, role, only) => { let b = 0; for (const k of ROLE.get(role).pos) if (!only?.length || only.includes(k)) b = Math.max(b, fit(i, role, k)); return b; };
  function bestRoles(i, n) {
    const bp = bestPos(i)[0], ps = POS.map((p) => p[0]).filter((k) => P.pos[k][i] >= 15 || k === bp), m = new Map();
    for (const k of ps) for (const r of rolesAt(k)) { const v = fit(i, r.key, k), o = m.get(r.key); if (!o || v > o.v) m.set(r.key, { r, v, pos: k }); }
    return [...m.values()].sort((a, b) => b.v - a.v).slice(0, n);
  }
  const fitBar = (name, v) => `<div class="ab"><span>${name}</span><i style="--v:${v}"></i><b>${num(v)}</b></div>`;
  const ageAt = (i) => (P.birth[i] > -32768 ? (yearDays() - P.birth[i]) / 365.25 : P.age[i] + 0.5);
  // Erwartete Fähigkeit in einigen Jahren, siehe GROWTH in roles.js
  function project(i, years) {
    const g = GROWTH[P.pos.gk[i] >= 15 ? "gk" : "field"], lastDown = Math.max(...Object.keys(g.down)); let ca = P.ca[i], a = ageAt(i), left = years;
    while (left > 0.001) {
      const st = Math.min(1, left), y = Math.max(16, Math.min(lastDown, Math.floor(a + st / 2)));
      if (g.up[y] !== undefined) ca += Math.max(0, P.pa[i] - ca) * (1 - (1 - g.up[y]) ** st); else ca -= g.down[y] * st;
      a += st; left -= st;
    }
    return ca;
  }
  const FIT_PER_CA = 0.27; // so viel steigt die Eignung je Punkt Fähigkeit, über alle Rollen gemessen
  const lift = (i, years) => (years > 0 ? FIT_PER_CA * (project(i, years) - P.ca[i]) : 0);

  const mine = (i) => own() >= 0 && (P.club[i] === own() || P.loanClub[i] === own());
  const CLAUSE = { 0: "Ausstiegsklausel", 16: "Klausel für Vereine im Ausland", 17: "Klausel für höhere Ligen im Inland", 18: "Klausel für Vereine im Inland", 1: "Klausel bei Abstieg", 2: "Klausel ohne Aufstieg" };
  // Klausel, die für den eigenen Verein gilt. Solche mit Bedingung zählen nicht.
  function clauseFor(i) {
    let v = NaN; const from = P.loanClub[i] >= 0 ? P.loanClub[i] : P.club[i], home = own() >= 0 && from >= 0 && CL.nation[from] === CL.nation[own()];
    for (const [k, x, cond] of P.clauses.get(i) || []) if (!cond && (k === 0 || (own() >= 0 && (k === 16 && !home || k === 18 && home))) && !(x >= v)) v = x;
    return v;
  }
  const price = (i) => { if (P.club[i] < 0) return 0; const c = clauseFor(i), v = P.value[i]; return Number.isNaN(v) ? c : c < v ? c : v; };
  const priceText = (i) => { const v = price(i); return P.club[i] < 0 ? "ablösefrei" : Number.isNaN(v) ? "Wert unbekannt" : money(v); };
  let MK = null, VM = null;
  // Was der eigene Verein bekommen kann und was ihm hilft, beides aus Vereinen mit ähnlichem Ruf und dem eigenen Kader
  function market() {
    if (MK) return MK; const o = own(); if (o < 0) return (MK = { rep: Infinity, clubRep: Infinity, now: 0, later: 0, budget: "" });
    const reps = [], ca = []; let span = 300;
    for (; span <= 1500 && reps.length < 300; span += 300) { reps.length = 0; for (let i = 0; i < P.count; i++) if (P.club[i] >= 0 && P.slot[i] === 0 && P.gender[i] === CL.gender[o] && Math.abs(CL.rep[P.club[i]] - CL.rep[o]) <= span) reps.push(P.rep[i]); }
    for (let i = 0; i < P.count; i++) if (P.club[i] === o && P.slot[i] === 0) ca.push(P.ca[i]);
    reps.sort((a, b) => a - b); ca.sort((a, b) => b - a);
    const left = D.finance?.budget;
    return (MK = { rep: reps[Math.floor(reps.length * 0.9)] ?? Infinity, clubRep: CL.rep[o] + 400, now: (ca[Math.min(17, ca.length - 1)] ?? 0), later: (ca[Math.min(7, ca.length - 1)] ?? 0), budget: left > 0 ? Math.round(left / 1e5) / 10 || 0.1 : "" });
  }
  const daysLeft = (i) => (P.end[i] > -32768 ? P.end[i] - yearDays() : NaN);
  const reach = (i) => { const m = market(); return P.rep[i] <= m.rep && (P.club[i] < 0 || CL.rep[P.club[i]] <= m.clubRep || daysLeft(i) < 200); };
  const helps = (i) => { const m = market(); return P.ca[i] >= m.now || (P.age[i] <= 21 && P.pa[i] >= m.later + 5); };
  const lineOf = (i) => { const k = bestPos(i)[0]; return k === "gk" ? 0 : /^(d[clr]|wb)/.test(k) ? 1 : /^(dm|m)/.test(k) ? 2 : 3; };
  const cell = (g, l, a, c, p) => (((g * 4 + l) * 64 + a) * 64 + c) * 64 + p;
  // Üblicher Marktwert: geometrisches Mittel von Spielern gleicher Art mit ähnlichem Alter, Können und Potenzial
  function fair(i) {
    if (!VM) { VM = { m: new Map(), memo: new Map() }; for (let k = 0; k < P.count; k++) { if (!(P.value[k] > 0) || P.club[k] < 0 || P.ca[k] < 40) continue; const key = cell(P.gender[k], lineOf(k), P.age[k], P.ca[k] >> 2, (P.pa[k] / 6) | 0), e = VM.m.get(key); if (e) { e[0] += Math.log(P.value[k]); e[1]++; } else VM.m.set(key, [Math.log(P.value[k]), 1]); } }
    if (VM.memo.has(i)) return VM.memo.get(i);
    const g = P.gender[i] === 2 ? 0 : P.gender[i], l = lineOf(i), c = P.ca[i] >> 2, p = (P.pa[i] / 6) | 0; let s = 0, n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let d = -1; d <= 1; d++) { const e = VM.m.get(cell(g, l, P.age[i] + a, c + b, p + d)); if (e) { s += e[0]; n += e[1]; } }
    const out = n >= 12 ? Math.exp(s / n) : NaN; VM.memo.set(i, out); return out;
  }
  function dealReasons(i) {
    const r = [], d = daysLeft(i), c = clauseFor(i);
    if (P.club[i] < 0) r.push("Vereinslos"); else if (c < P.value[i] || (Number.isNaN(P.value[i]) && c > 0)) r.push("Ausstiegsklausel");
    if (P.club[i] >= 0 && d < 400) r.push(`Vertrag bis ${dayStr(P.end[i])}`);
    if (P.loan[i]) r.push("! Verliehen, evtl. Kaufoption");
    if (P.club[i] >= 0 && own() >= 0 && CL.rep[P.club[i]] < CL.rep[own()] - 1200) r.push("Kleinerer Verein");
    if (P.age[i] < 18 && P.club[i] >= 0 && own() >= 0 && CL.nation[P.club[i]] !== CL.nation[own()]) r.push("! Unter 18, Wechsel evtl. gesperrt");
    if (P.attr.injury_proneness[i] >= 15) r.push("! Verletzungsanfällig");
    return r;
  }

  /* Ähnliche Spieler: Abstand der Attribute, gewichtet nach den besten Rollen des Vorbilds */
  function similar(i, o) {
    const gk = P.pos.gk[i] >= 15, w = new Map(), keys = Object.entries(ATTR).filter(([g]) => g !== "Verborgen" && (g === "Torwart") <= gk).flatMap(([, x]) => Object.keys(x)).filter((k) => P.attr[k] && k !== "eccentricity");
    keys.forEach((k) => w.set(k, gk && ATTR.Technisch[k] ? 0.15 : 0.4)); for (const { r } of bestRoles(i, 3)) { r.main.forEach((k) => w.set(k, (w.get(k) || 0) + 1)); r.side.forEach((k) => w.set(k, (w.get(k) || 0) + 0.35)); }
    const W2 = keys.map((k) => w.get(k)), A = keys.map((k) => P.attr[k]), sum = W2.reduce((a, b) => a + b, 0), nat0 = POS.map((p) => p[0]).filter((k) => P.pos[k][i] >= 18), ps = nat0.length ? nat0 : [bestPos(i)[0]], mine0 = A.map((a) => a[i]), pi = price(i), out = [];
    for (let j = 0; j < P.count; j++) {
      if (j === i || (P.gender[j] !== P.gender[i] && P.gender[j] !== 2 && P.gender[i] !== 2) || !ps.some((k) => P.pos[k][j] >= 15) || (P.pos.gk[j] >= 15) !== gk) continue;
      if (o.mode === "jung" ? P.age[j] > 22 || P.age[j] >= P.age[i] || P.pa[j] < P.ca[i] - 6 : Math.abs(P.ca[j] - P.ca[i]) > 12) continue;
      if (o.cheap && !(price(j) < pi) || o.reach && !reach(j) || o.ends && !(P.club[j] < 0 || daysLeft(j) < 400) || o.other && mine(j)) continue;
      let m = 0, q = 0; for (let k = 0; k < A.length; k++) { const d = A[k][j] - mine0[k]; m += W2[k] * d; q += W2[k] * d * d; }
      // Nachfolger: nur die Form des Profils zählt, nicht das heutige Niveau
      const v = q / sum - (o.mode === "jung" ? (m / sum) ** 2 : 0); out.push([Math.sqrt(Math.max(0, v)), j]);
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.slice(0, 20).map(([d, j]) => { const df = keys.map((k, n) => [k, (A[n][j] - mine0[n]) * W2[n], A[n][j] - mine0[n]]).filter((x) => Math.abs(x[2]) >= 2).sort((a, b) => b[1] - a[1]), nm = (x) => attrName(x[0]); return { j, s: Math.max(0, 100 - 11 * d), plus: df.filter((x) => x[1] > 0).slice(0, 2).map(nm), minus: df.filter((x) => x[1] < 0).slice(-2).reverse().map(nm) }; });
  }
  const attrName = (k) => { for (const g of Object.values(ATTR)) if (g[k]) return g[k]; return k; };
  let so = { mode: "gleich", cheap: false, reach: false, ends: false, other: true };
  function similarTab(box, i) {
    const tg = [["cheap", "Günstiger"], ["ends", "Vertrag endet bald"], ...(own() >= 0 ? [["reach", "Für mich erreichbar"], ["other", "Ohne eigene Spieler"]] : [])];
    const l = similar(i, so);
    box.innerHTML = `<div class="tools">${seg("simMode", [["gleich", "Gleich stark"], ["jung", "Nachfolger bis 22"]], so.mode, "Art")}<div class="chips">${tg.map(([k, n]) => `<button class="chip" data-st="${k}" aria-pressed="${so[k]}">${n}</button>`).join("")}</div></div>
      <p class="sub">${so.mode === "jung" ? `Junge Spieler mit ähnlicher Verteilung der Stärken, deren Potenzial an die Fähigkeit von ${esc(P.name[i])} heranreicht.` : "Spieler auf denselben Positionen mit ähnlichen Werten. Wichtige Attribute der besten Rollen zählen stärker."}</p>
      <ol class="list">${l.map((x, n) => `<li data-player="${x.j}"><span class="no">${n + 1}</span>${shirt(x.j)}<div class="who">${plink(x.j)}<div class="sub">${sline(x.j)} · ${priceText(x.j)}</div><div class="sub">${x.plus.length ? `<span class="good">besser: ${x.plus.join(", ")}</span>` : ""}${x.plus.length && x.minus.length ? " · " : ""}${x.minus.length ? `<span class="bad">schwächer: ${x.minus.join(", ")}</span>` : ""}</div></div><span class="sub">${P.ca[x.j]} / ${P.pa[x.j]}</span><span class="val" data-tip="Ähnlichkeit">${num(x.s)} %</span><span class="acts"><button class="cmp" data-vs="${i},${x.j}">Vergleichen</button>${star(x.j)}</span></li>`).join("") || `<li class="sub">Keine Treffer. Schalte oben einen Filter aus.</li>`}</ol>`;
    onSeg("simMode", (v) => { so.mode = v; similarTab(box, i); });
    box.querySelectorAll("[data-st]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); so[b.dataset.st] = !so[b.dataset.st]; similarTab(box, i); }));
  }

  /* ---------- Spieler ---------- */
  const F0 = () => ({ q: "", g: "0", ageA: "", ageB: "", caA: "", caB: "", paA: "", paB: "", nat: "", nat2: true, club: "", cn: "", pos: [], posMin: 15, valA: "", valB: "", wageB: "", endB: "", hA: "", hB: "", foot: "", status: "", attrs: [], preset: "alle", frei: "saison", role: "", fitA: "", reach: false, helps: false, usePrice: false, sort: "pa", dir: -1, page: 0 });
  let pf = F0();
  const yearDays = () => Math.round(new Date(D.meta.date + "T00:00:00Z") / 864e5);
  const fixSort = () => { if (!psort().some((x) => x[0] === pf.sort) && !PCOLS.some((x) => x[0] === pf.sort)) { pf.sort = "pa"; pf.dir = -1; } };
  // Letzter Vertragstag, bis zu dem ein Spieler noch als bald ablösefrei gilt (0 = nur schon Vereinslose)
  const freeUntil = (w) => (w === "jetzt" ? 0 : w === "jahr" ? yearDays() + 365 : cutDay(summers()[0]) - 1);
  const freeLine = (i) => { const d = daysLeft(i), m = Math.max(1, Math.round(d / 30.4)), inj = P.attr.injury_proneness[i] >= 15; return `<div class="deal"><span>${P.club[i] < 0 ? "<b>Vereinslos</b> · sofort verpflichtbar" : `<b>Ablösefrei ab ${dayStr(P.end[i] + 1)}</b> · noch ${m} ${m === 1 ? "Monat" : "Monate"}`}</span><span class="chips">${P.club[i] >= 0 ? `<span class="tag">Gehalt jetzt ${money(P.wage[i])}/Woche</span>` : ""}${d <= 183 ? `<span class="tag">Gespräche meist schon möglich</span>` : ""}${inj ? `<span class="tag t-mid">! Verletzungsanfällig</span>` : ""}</span></div>`; };
  function filterPlayers() {
    const f = pf, q = fold(f.q.trim()), cq = fold(f.club.trim()), o = own(), now = yearDays();
    const n = (v) => (v === "" ? null : +v);
    const [aA, aB, cA, cB, pA, pB, vA, vB, wB, hA, hB] = [f.ageA, f.ageB, f.caA, f.caB, f.paA, f.paB, f.valA, f.valB, f.wageB, f.hA, f.hB].map(n);
    const clubOk = cq ? new Set(CL.name.map((x, i) => (fold(x).includes(cq) || fold(CL.full[i]).includes(cq) ? i : -1)).filter((i) => i >= 0)) : null;
    const endMax = f.endB === "" ? null : now + +f.endB * 30.4, deal = f.preset === "deal", free = f.preset === "frei" ? freeUntil(f.frei) : null, worth = deal || f.usePrice ? price : (i) => P.value[i], role = f.role ? ROLE.get(f.role) : null, rolePos = role ? role.pos.filter((k) => !f.pos.length || f.pos.includes(k)) : [], fA = n(f.fitA);
    const r = []; FIT.clear();
    for (let i = 0; i < P.count; i++) {
      if (f.g !== "" && P.gender[i] !== +f.g) continue;
      if (aA != null && P.age[i] < aA || aB != null && P.age[i] > aB) continue;
      if (cA != null && P.ca[i] < cA || cB != null && P.ca[i] > cB) continue;
      if (pA != null && P.pa[i] < pA || pB != null && P.pa[i] > pB) continue;
      if (f.nat !== "" && P.nation[i] !== +f.nat && !(f.nat2 && P.nation2[i]?.includes(+f.nat))) continue;
      if (f.cn !== "" && (P.club[i] < 0 || CL.nation[P.club[i]] !== +f.cn)) continue;
      if (clubOk && !clubOk.has(P.club[i])) continue;
      if (f.pos.length && !f.pos.some((k) => P.pos[k][i] >= f.posMin)) continue;
      if (vA != null && !(worth(i) >= vA * 1e6) || vB != null && !(worth(i) <= vB * 1e6)) continue;
      if (wB != null && !(P.wage[i] <= wB)) continue;
      if (endMax != null && !(P.end[i] > -32768 && P.end[i] <= endMax)) continue;
      if (hA != null && P.height[i] < hA || hB != null && P.height[i] > hB) continue;
      if (f.foot === "l" && P.left[i] < 15 || f.foot === "r" && P.right[i] < 15 || f.foot === "b" && (P.left[i] < 15 || P.right[i] < 15)) continue;
      if (f.status === "free" && P.club[i] >= 0 || f.status === "loan" && !P.loan[i] || f.status === "own" && P.club[i] !== o || f.status === "other" && P.club[i] === o || f.status === "short" && !shortlist[P.uniqueId[i]]) continue;
      if (q && !P.lname[i].includes(q)) continue;
      if (f.attrs.some(([k, v]) => k && v && (P.attr[k] || P.pers[k])[i] < v)) continue;
      if (role && !rolePos.some((k) => P.pos[k][i] >= f.posMin)) continue;
      if (f.reach && !reach(i) || f.helps && !helps(i)) continue;
      if (role) { const v = fitAny(i, f.role, f.pos); if (fA != null && v < fA) continue; FIT.set(i, v); }
      // Ablösefrei: schon vereinslos oder Vertragsende bis zur gewählten Grenze
      if (free !== null) { if (f.status !== "own" && mine(i)) continue; if (P.club[i] >= 0 && !(free > 0 && P.end[i] > -32768 && P.end[i] <= free)) continue; }
      if (deal) { if (f.status !== "own" && mine(i)) continue; const x = fair(i); if (!(x - price(i) >= Math.max(0.3 * x, 2e5))) continue; }
      r.push(i);
    }
    return sortBy(r, pcols(), f);
  }
  const PCOLS = [
    ["name", "Name", (i) => P.lname[i], plink], ["age", "Alter", (i) => P.age[i], (i) => P.age[i] || "–", 1], ["nat", "Nation", (i) => nat(P.nation[i]), (i) => esc(nat(P.nation[i]))],
    ["club", "Verein", (i) => club(P.club[i]), (i) => clink(P.club[i]) + (P.loan[i] ? ` <span class="tag">Leihe</span>` : "")], ["pos", "Position", (i) => P.main[i], (i) => P.main[i] || "–"],
    ["ca", "Fähigkeit", (i) => P.ca[i], (i) => P.ca[i], 1], ["pa", "Potenzial", (i) => P.pa[i], (i) => `<b>${P.pa[i]}</b>`, 1], ["gap", "Luft nach oben", (i) => P.pa[i] - P.ca[i], (i) => P.pa[i] - P.ca[i], 1],
    ["value", "Marktwert", (i) => P.value[i], (i) => money(P.value[i]), 1], ["wage", "Gehalt/Woche", (i) => P.wage[i], (i) => money(P.wage[i]), 1], ["end", "Vertrag bis", (i) => P.end[i], (i) => dayStr(P.end[i]), 1], ["height", "Größe", (i) => P.height[i], (i) => (P.height[i] ? P.height[i] + " cm" : "–"), 1],
  ];
  const FIT = new Map(), saving = (i) => fair(i) - price(i);
  // Zusätzliche Spalten nur, wenn eine Rolle oder die Schnäppchen-Liste gewählt ist
  const pcols = () => [...PCOLS.slice(0, 5), ...(pf.role ? [["fit", `Eignung ${ROLE.get(pf.role).name}`, (i) => FIT.get(i), (i) => `<b>${num(FIT.get(i))} %</b>`, 1]] : []), ...(pf.preset === "deal" ? [["cost", "Preis", price, (i) => priceText(i), 1], ["fair", "Üblich", fair, (i) => money(fair(i)), 1], ["save", "Ersparnis", saving, (i) => `<b>${money(saving(i))}</b>`, 1]] : []), ...PCOLS.slice(5)];
  function sortBy(list, cols, f) {
    const c = cols.find((x) => x[0] === f.sort) || cols[0], g = c[2], d = f.dir;
    const keys = new Map(list.map((i) => [i, g(i)]));
    const text = list.length && typeof keys.get(list[0]) === "string";
    if (text) { if (list.length > 20000) return list.sort((a, b) => { const x = keys.get(a), y = keys.get(b); return x < y ? -d : x > y ? d : 0; }); const coll = new Intl.Collator("de"); return list.sort((a, b) => d * coll.compare(keys.get(a), keys.get(b))); }
    const bad = (v) => v == null || Number.isNaN(v) || v <= -32768;
    return list.sort((a, b) => { const x = keys.get(a), y = keys.get(b); return bad(x) ? (bad(y) ? 0 : 1) : bad(y) ? -1 : d * (x - y); });
  }
  const pager = (f, pages) => pages > 1 ? `<div class="pager"><button class="btn" data-page="-1" ${f.page ? "" : "disabled"}>Zurück</button><span>Seite ${f.page + 1} von ${nf.format(pages)}</span><button class="btn" data-page="1" ${f.page < pages - 1 ? "" : "disabled"}>Weiter</button></div>` : "";
  function table(cols, rows, f, opts = {}) {
    const size = opts.size || 100, pages = Math.max(1, Math.ceil(rows.length / size)); f.page = Math.min(f.page || 0, pages - 1);
    const part = rows.slice(f.page * size, (f.page + 1) * size);
    const head = (opts.star ? "<th></th>" : "") + (opts.rank ? `<th class="n">#</th>` : "") + cols.map((c) => `<th class="s ${c[4] ? "n" : ""}" data-sort="${c[0]}" tabindex="0" ${f.sort === c[0] ? `aria-sort="${f.dir < 0 ? "descending" : "ascending"}"` : ""}>${c[1]}${f.sort === c[0] ? (f.dir < 0 ? " ↓" : " ↑") : ""}</th>`).join("");
    const body = part.map((i, n) => `<tr class="${opts.own?.(i) ? "own" : ""}">` + (opts.star ? `<td>${star(opts.star(i))}</td>` : "") + (opts.rank ? `<td class="n">${f.page * size + n + 1}</td>` : "") + cols.map((c) => `<td class="${c[4] ? "n" : ""}">${c[3](i)}</td>`).join("") + "</tr>").join("");
    if (!rows.length) return `<div class="empty">${opts.empty || "Keine Treffer. Lockere einen Filter."}</div>`;
    return `<div class="tablebox"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>` +
      pager(f, pages);
  }
  function bindTable(box, f, draw) {
    const sort = (th) => { const k = th.dataset.sort; if (f.sort === k) f.dir *= -1; else { f.sort = k; f.dir = th.classList.contains("n") ? -1 : 1; } f.page = 0; draw(true); };
    box.onclick = (e) => { const th = e.target.closest("[data-sort]"), pg = e.target.closest("[data-page]"); if (th) sort(th); else if (pg) { f.page += +pg.dataset.page; draw(true); box.scrollIntoView({ block: "start" }); } };
    box.onkeydown = (e) => { const th = e.target.closest?.("[data-sort]"); if (th && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); sort(th); } };
  }
  function csv(name, cols, rows) {
    const cell = (v) => { v = v == null || Number.isNaN(v) ? "" : String(v); if (/^[=+@\t\r]|^-(?!\d)/.test(v)) v = "'" + v; return /[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const t = "﻿" + [cols.map((c) => cell(c[0])).join(";"), ...rows.map((i) => cols.map((c) => cell(typeof c[1](i) === "number" ? String(c[1](i)).replace(".", ",") : c[1](i))).join(";"))].join("\r\n");
    download(name, t, "text/csv");
  }
  function download(name, text, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
  const CSVP = [["Name", (i) => P.name[i]], ["Alter", (i) => P.age[i]], ["Nation", (i) => nat(P.nation[i])], ["Verein", (i) => club(P.club[i])], ["Position", (i) => P.main[i]], ["Fähigkeit", (i) => P.ca[i]], ["Potenzial", (i) => P.pa[i]], ["Marktwert", (i) => P.value[i]], ["Gehalt", (i) => P.wage[i]], ["Vertrag bis", (i) => dayStr(P.end[i])], ["Größe", (i) => P.height[i]]];
  const attrOptions = (sel) => `<option value="">Attribut …</option>` + Object.entries({ ...ATTR, Charakter: PERS }).map(([g, o]) => `<optgroup label="${g}">${Object.entries(o).map(([k, n]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${n}</option>`).join("")}</optgroup>`).join("");
  const RANGES = [["ageA", "ageB", "Alter", 14, 45], ["caA", "caB", "Aktuelle Fähigkeit", 0, 200], ["paA", "paB", "Potenzial", 0, 200], ["hA", "hB", "Größe (cm)", 150, 210]];
  const PSORT = [["pa", "Potenzial"], ["ca", "Fähigkeit (Stärke)"], ["gap", "Luft nach oben"], ["value", "Marktwert"], ["age", "Alter"], ["end", "Vertragsende"], ["wage", "Gehalt"], ["name", "Name"]];
  const psort = () => [...(pf.preset === "deal" ? [["save", "Ersparnis"]] : []), ...(pf.role ? [["fit", "Eignung"]] : []), ...PSORT];
  const roleOptions = (sel) => `<option value="">Alle</option>` + [["Tor", ["gk"]], ["Abwehr", ["dc", "dr"]], ["Mittelfeld", ["dm", "mc", "mr"]], ["Offensive", ["amc", "amr"]], ["Sturm", ["stc"]]].map(([g, ps], n, all) => { const before = all.slice(0, n).flatMap((x) => x[1]), l = ROLES.filter((r) => r.pos.some((k) => ps.includes(k)) && !r.pos.some((k) => before.includes(k))); return `<optgroup label="${g}">${l.map((r) => `<option value="${r.key}" ${r.key === sel ? "selected" : ""}>${r.name}</option>`).join("")}</optgroup>`; }).join("");
  const pextra = (i) => (pf.role ? fitBar(ROLE.get(pf.role).name, FIT.get(i)) : "") + (pf.preset === "deal" ? `<div class="deal"><span><b>${priceText(i)}</b> statt etwa ${money(fair(i))}</span><span class="chips">${dealReasons(i).map((x) => `<span class="tag ${x[0] === "!" ? "t-mid" : ""}">${esc(x)}</span>`).join("")}</span></div>` : pf.preset === "frei" ? freeLine(i) : "");
  views.spieler = (el) => {
    const dual = ([a, b, n, lo, hi]) => `<div class="rng"><span class="lb">${n}<b data-out="${a}"></b></span><div class="dual"><input type="range" min="${lo}" max="${hi}" value="${pf[a] === "" ? lo : pf[a]}" data-lo="${a}" aria-label="${n} von"><input type="range" min="${lo}" max="${hi}" value="${pf[b] === "" ? hi : pf[b]}" data-hi="${b}" aria-label="${n} bis"></div></div>`;
    el.innerHTML = `<div class="head"><div><h2>Spieler</h2><p id="pCount"></p></div><div class="tools"><label class="f">Sortieren<select id="pSort">${opt(psort(), pf.sort)}</select></label><button class="btn" id="pDir" aria-label="Reihenfolge umkehren"></button>${seg("pMode", MODE, mode("spieler"), "Ansicht")}<button class="btn" id="pCsv">CSV</button></div></div>
      <div class="head">${seg("pPre", [["alle", "Alle Spieler"], ["deal", "Schnäppchen"], ["frei", "Vertrag läuft aus"]], pf.preset, "Auswahl")}${pf.preset === "frei" ? seg("pFrei", [["jetzt", "Schon vereinslos"], ["saison", `Frei bis Sommer ${summers()[0]}`], ["jahr", "In den nächsten 12 Monaten"]], pf.frei, "Zeitraum") : ""}<p class="sub" style="max-width:70ch">${pf.preset === "deal" ? "Spieler, die mindestens 30 % unter dem liegen, was ähnlich gute Spieler gleichen Alters und Potenzials sonst kosten. Die Ablöse kann über dem Marktwert liegen." : pf.preset === "frei" ? "Vereinslose und Spieler, deren Vertrag bald endet. Sie kommen ohne Ablöse, kosten aber oft ein Handgeld und mehr Gehalt. Sortiere oben nach Fähigkeit oder Potenzial." : ""}</p></div>
      <div class="split"><div class="filters panel" id="pF">
        <label class="f">Name<input data-k="q" value="${esc(pf.q)}" placeholder="Spieler suchen"></label>
        <div class="f">Position<div class="pitch sm" id="pPitch">${POS.map(([k, s, full]) => `<button class="spot" style="left:${SPOTS[k][0]}%;top:${SPOTS[k][1]}%" data-chip="${k}" aria-label="${full}" aria-pressed="${pf.pos.includes(k)}">${s}</button>`).join("")}</div></div>
        <label class="f">Rolle<select data-k="role">${roleOptions(pf.role)}</select></label>
        ${pf.role ? `<label class="f">Eignung mindestens (%)<input type="number" data-k="fitA" min="0" max="100" value="${pf.fitA}" placeholder="egal"></label>` : ""}
        ${own() >= 0 ? `<label class="chk"><input type="checkbox" data-k="reach" ${pf.reach ? "checked" : ""}>Für meinen Verein erreichbar</label><label class="chk"><input type="checkbox" data-k="helps" ${pf.helps ? "checked" : ""}>Hilft meinem Kader</label>` : ""}
        ${RANGES.slice(0, 3).map(dual).join("")}
        <label class="f">Geschlecht<select data-k="g">${opt(GENDER, pf.g)}</select></label>
        <label class="f">Nationalität<select data-k="nat">${nationOptions(pf.nat)}</select></label>
        <label class="chk"><input type="checkbox" data-k="nat2" ${pf.nat2 ? "checked" : ""}>Zweite Nationalität zählt</label>
        <label class="f">Status<select data-k="status">${opt([["", "Alle"], ["free", "Vereinslos"], ["loan", "Ausgeliehen"], ["own", "Mein Verein"], ["other", "Nicht mein Verein"], ["short", "Auf der Shortlist"]], pf.status)}</select></label>
        <details ${pf.more ? "open" : ""} id="pMore"><summary>Weitere Filter</summary>
        <label class="f">Verein<input data-k="club" list="dlClubs" value="${esc(pf.club)}" placeholder="Verein suchen"></label>
        <label class="f">Spielt in<select data-k="cn">${nationOptions(pf.cn)}</select></label>
        <div class="f">${pf.preset === "deal" || pf.usePrice ? "Preis" : "Marktwert"} (Mio.)<span class="pair"><input type="number" data-k="valA" value="${pf.valA}" placeholder="von" aria-label="Marktwert von"><input type="number" data-k="valB" value="${pf.valB}" placeholder="bis" aria-label="Marktwert bis"></span></div>
        <label class="f">Gehalt pro Woche bis<input type="number" data-k="wageB" value="${pf.wageB}" placeholder="egal"></label>
        <label class="f">Vertrag endet in höchstens (Monate)<input type="number" data-k="endB" value="${pf.endB}" placeholder="egal"></label>
        ${dual(RANGES[3])}
        <label class="f">Starker Fuß<select data-k="foot">${opt([["", "Egal"], ["l", "Links"], ["r", "Rechts"], ["b", "Beidfüßig"]], pf.foot)}</select></label>
        <label class="f">Eignung auf der Position<select data-k="posMin">${opt([[18, "Natürlich"], [15, "Mindestens gut"], [10, "Mindestens brauchbar"]], pf.posMin)}</select></label>
        <div class="f">Mindestwerte (1–20)<span id="pAttrs" style="display:grid;gap:5px"></span><button class="btn" id="pAdd">Attribut hinzufügen</button></div></details>
      </div><div style="display:grid;gap:14px;min-width:0"><div class="chips" id="pChips"></div><div id="pT"></div></div></div>`;
    let rows = [];
    const ranges = () => { for (const [a, b, , lo, hi] of RANGES) { const box = el.querySelector(`[data-lo=${a}]`).parentNode, x = pf[a] === "" ? lo : +pf[a], y = pf[b] === "" ? hi : +pf[b]; box.style.setProperty("--a", (100 * (x - lo)) / (hi - lo)); box.style.setProperty("--b", (100 * (y - lo)) / (hi - lo)); el.querySelector(`[data-out=${a}]`).textContent = pf[a] === "" && pf[b] === "" ? "alle" : `${x} bis ${y}`; } };
    const chips = () => {
      const c = [], add = (k, t) => c.push([k, t]), base = F0();
      if (pf.q) add("q", `Name: ${pf.q}`); if (pf.g !== base.g) add("g", GENDER.find((x) => x[0] === pf.g)[1]);
      for (const [a, b, n, lo, hi] of RANGES) if (pf[a] !== "" || pf[b] !== "") add(a + "," + b, `${n} ${pf[a] === "" ? lo : pf[a]}–${pf[b] === "" ? hi : pf[b]}`);
      pf.pos.forEach((k) => add("pos:" + k, POS.find((p) => p[0] === k)[2])); if (pf.nat !== "") add("nat", nat(+pf.nat)); if (pf.cn !== "") add("cn", `Spielt in ${nat(+pf.cn)}`); if (pf.club) add("club", `Verein: ${pf.club}`);
      if (pf.status) add("status", el.querySelector("[data-k=status]").selectedOptions[0].text); if (pf.foot) add("foot", el.querySelector("[data-k=foot]").selectedOptions[0].text);
      if (pf.valA !== "" || pf.valB !== "") add("valA,valB", `${pf.preset === "deal" || pf.usePrice ? "Preis" : "Wert"} ${pf.valA || 0}–${pf.valB === "" ? "∞" : pf.valB} Mio.`); if (pf.wageB !== "") add("wageB", `Gehalt bis ${pf.wageB}`); if (pf.endB !== "") add("endB", `Vertrag ≤ ${pf.endB} Monate`); if (pf.attrs.some((a) => a[0])) add("attrs", "Mindestwerte");
      if (pf.role) add("role,fitA", ROLE.get(pf.role).name + (pf.fitA !== "" ? ` ab ${pf.fitA} %` : "")); if (pf.reach) add("reach", "Erreichbar"); if (pf.helps) add("helps", "Hilft meinem Kader");
      $("pChips").innerHTML = c.map(([k, t]) => `<button class="chip x" data-rm="${k}">${esc(t)}</button>`).join("") + (c.length > 1 ? `<button class="chip" data-rm="*">Alles zurücksetzen</button>` : "");
    };
    const draw = (keep) => {
      if (!keep) pf.page = 0; rows = filterPlayers(); ranges(); chips();
      $("pCount").textContent = `${nf.format(rows.length)} von ${nf.format(P.count)} Spielern`; $("pDir").textContent = pf.dir < 0 ? "Absteigend ↓" : "Aufsteigend ↑"; if (psort().some((x) => x[0] === pf.sort)) $("pSort").value = pf.sort;
      if (mode("spieler") === "tabelle") $("pT").innerHTML = table(pcols(), rows, pf, { star: (i) => i, own: (i) => P.club[i] === own() && own() >= 0 });
      else { const size = 24, pages = Math.max(1, Math.ceil(rows.length / size)); pf.page = Math.min(pf.page, pages - 1); $("pT").innerHTML = rows.length ? `<div class="cards">${rows.slice(pf.page * size, (pf.page + 1) * size).map((i) => pcard(i, pextra(i))).join("")}</div>` + pager(pf, pages) : `<div class="empty">Keine Treffer. Entferne oben einen Filter.</div>`; }
    };
    const drawAttrs = () => ($("pAttrs").innerHTML = pf.attrs.map(([k, v], n) => `<span class="attrRow"><select data-a="${n}" aria-label="Attribut">${attrOptions(k)}</select><input type="number" min="1" max="20" data-av="${n}" value="${v}" aria-label="Mindestwert"></span>`).join(""));
    let t; const later = () => { clearTimeout(t); t = setTimeout(draw, 160); };
    $("pF").oninput = (e) => {
      const d = e.target.dataset;
      if (d.lo || d.hi) { const r = RANGES.find((x) => x[0] === d.lo || x[1] === d.hi), A = el.querySelector(`[data-lo=${r[0]}]`), B = el.querySelector(`[data-hi=${r[1]}]`); if (+A.value > +B.value) d.lo ? (A.value = B.value) : (B.value = A.value); pf[r[0]] = +A.value === r[3] ? "" : A.value; pf[r[1]] = +B.value === r[4] ? "" : B.value; ranges(); }
      else if (d.k === "role") { pf.role = e.target.value; pf.fitA = ""; pf.page = 0; if (pf.role) { pf.sort = "fit"; pf.dir = -1; } fixSort(); const y = scrollY; go("spieler"); scrollTo(0, y); return; }
      else if (d.k) pf[d.k] = e.target.type === "checkbox" ? e.target.checked : d.k === "posMin" ? +e.target.value : e.target.value;
      else if (d.a) pf.attrs[d.a][0] = e.target.value; else if (d.av) pf.attrs[d.av][1] = +e.target.value; else return;
      later();
    };
    $("pPitch").onclick = (e) => { const b = e.target.closest("[data-chip]"); if (!b) return; const k = b.dataset.chip, at = pf.pos.indexOf(k); at < 0 ? pf.pos.push(k) : pf.pos.splice(at, 1); b.setAttribute("aria-pressed", at < 0); draw(); };
    $("pChips").onclick = (e) => { const k = e.target.dataset.rm; if (!k) return; const base = F0(); if (k === "*") pf = { ...base, sort: pf.sort, dir: pf.dir, preset: pf.preset }; else if (k.startsWith("pos:")) pf.pos = pf.pos.filter((x) => x !== k.slice(4)); else k.split(",").forEach((x) => (pf[x] = base[x])); fixSort(); go("spieler"); };
    if ($("pFrei")) onSeg("pFrei", (v) => { pf.frei = v; draw(); });
    onSeg("pPre", (v) => { const b = market().budget; pf = v === "frei" ? { ...F0(), preset: "frei", g: own() >= 0 && CL.gender[own()] < 2 ? String(CL.gender[own()]) : "0", reach: own() >= 0, helps: own() >= 0, sort: "ca", dir: -1 } : v === "deal" ? { ...F0(), preset: "deal", g: own() >= 0 && CL.gender[own()] < 2 ? String(CL.gender[own()]) : "0", valB: b === "" ? "" : String(b), status: "other", reach: own() >= 0, helps: own() >= 0, sort: "save", dir: -1 } : F0(); go("spieler"); });
    $("pMore").ontoggle = () => (pf.more = $("pMore").open);
    $("pAdd").onclick = () => { pf.attrs.push(["", 12]); drawAttrs(); };
    $("pSort").onchange = (e) => { pf.sort = e.target.value; pf.dir = ["name", "age", "end"].includes(pf.sort) ? 1 : -1; draw(); };
    $("pDir").onclick = () => { pf.dir *= -1; draw(); };
    onSeg("pMode", (v) => { store.set("scoutbuch.mode.spieler", v); draw(); });
    $("pCsv").onclick = () => csv("spieler.csv", [...CSVP, ...(pf.role ? [["Eignung " + ROLE.get(pf.role).name, (i) => Math.round(FIT.get(i))]] : []), ...(pf.preset === "deal" ? [["Preis", price], ["Üblich", (i) => Math.round(fair(i))], ["Ersparnis", (i) => Math.round(saving(i))]] : [])], rows);
    bindTable($("pT"), pf, draw); drawAttrs(); draw();
  };

  /* ---------- Statistiken ---------- */
  const KIND = [["all", "Alle Pflichtspiele"], ["0", "Liga"], ["1", "Pokal"], ["2", "International (Verein)"], ["3", "Länderspiele"]];
  let sf = { season: null, kind: "all", g: "0", lvl: "6000", scope: "", cn: "", age: "", min: 1, q: "", sort: "goals", dir: -1, page: 0 };
  function statRows() {
    const m = new Map(), q = fold(sf.q.trim()), all = sf.season === "all", y = +sf.season;
    for (let i = 0; i < S.count; i++) {
      const k = S.kind[i];
      if (sf.kind === "all" ? k === 3 : k !== +sf.kind) continue;
      if (!all && S.season[i] !== y) continue;
      const p = S.p[i];
      if (sf.g !== "" && P.gender[p] !== +sf.g) continue;
      if (sf.scope === "own" ? S.club[i] !== own() : sf.lvl === "top5" ? !inTop5(S.club[i], S.season[i]) : +sf.lvl && !(S.club[i] >= 0 && CL.rep[S.club[i]] >= +sf.lvl)) continue;
      if (sf.cn !== "" && (S.club[i] < 0 || CL.nation[S.club[i]] !== +sf.cn)) continue;
      if (sf.age !== "" && P.age[p] > +sf.age) continue;
      if (q && !P.lname[p].includes(q)) continue;
      let r = m.get(p); if (!r) m.set(p, (r = { p, clubs: new Set(), apps: 0, st: 0, min: 0, goals: 0, assists: 0, pom: 0, yc: 0, rc: 0, cs: 0, kp: 0, xg: 0, xa: 0, rs: 0, rn: 0 }));
      add(r, i);
    }
    return [...m.values()].filter((r) => r.apps >= sf.min);
  }
  function add(r, i) {
    const a = S.starts[i] + S.substitute_appearances[i];
    if (S.club[i] >= 0) r.clubs.add(S.club[i]);
    r.apps += a; r.st += S.starts[i]; r.min += S.minutes[i]; r.goals += S.goals[i]; r.assists += S.assists[i]; r.pom += S.player_of_the_match[i]; r.yc += S.yellow_cards[i]; r.rc += S.red_cards[i]; r.cs += S.clean_sheets[i]; r.kp += S.key_passes[i]; r.xg += S.xg[i]; r.xa += S.xa[i];
    if (!Number.isNaN(S.rating[i])) { r.rs += S.rating[i] * a; r.rn += a; }
  }
  const blankRow = () => ({ clubs: new Set(), apps: 0, st: 0, min: 0, goals: 0, assists: 0, pom: 0, yc: 0, rc: 0, cs: 0, kp: 0, xg: 0, xa: 0, rs: 0, rn: 0 });
  const rat = (r) => (r.rn ? r.rs / r.rn : NaN);
  const SCOLS = [
    ["name", "Name", (r) => P.lname[r.p], (r) => plink(r.p)], ["age", "Alter", (r) => P.age[r.p], (r) => P.age[r.p], 1], ["club", "Verein", (r) => [...r.clubs].map(club).join(", "), (r) => [...r.clubs].map(clink).join(", ") || "–"],
    ["apps", "Spiele", (r) => r.apps, (r) => r.apps, 1], ["min", "Minuten", (r) => r.min, (r) => nf.format(r.min), 1], ["goals", "Tore", (r) => r.goals, (r) => r.goals, 1], ["assists", "Vorlagen", (r) => r.assists, (r) => r.assists, 1], ["ga", "Tore + Vorl.", (r) => r.goals + r.assists, (r) => r.goals + r.assists, 1],
    ["g90", "Tore/90", (r) => (r.min >= 270 ? (r.goals * 90) / r.min : NaN), (r) => (r.min >= 270 ? num((r.goals * 90) / r.min, 2) : "–"), 1], ["rating", "Note", (r) => (r.apps >= 5 || sf.min > 1 ? rat(r) : NaN), (r) => num(rat(r), 2), 1], ["xg", "xG", (r) => r.xg, (r) => num(r.xg, 1), 1], ["xa", "xA", (r) => r.xa, (r) => num(r.xa, 1), 1], ["kp", "Schlüsselpässe", (r) => r.kp, (r) => r.kp, 1], ["cs", "Zu null", (r) => r.cs, (r) => r.cs, 1], ["pom", "Spieler d. Spiels", (r) => r.pom, (r) => r.pom, 1], ["yc", "Gelb", (r) => r.yc, (r) => r.yc, 1], ["rc", "Rot", (r) => r.rc, (r) => r.rc, 1],
  ];
  const compLabel = (id) => compInfo(id)?.name || `Wettbewerb ${id}`;
  const METRICS = [["goals", "Tore"], ["assists", "Vorlagen"], ["ga", "Tore + Vorlagen"], ["rating", "Note"], ["g90", "Tore je 90 Min."], ["xg", "xG"], ["xa", "xA"], ["kp", "Schlüsselpässe"], ["cs", "Zu null"], ["pom", "Spieler des Spiels"], ["apps", "Spiele"], ["yc", "Gelbe Karten"]];
  views.statistik = (el) => {
    if (!S) return void (el.innerHTML = missing("stats"));
    sf.season ??= String(S.current); sf.page = 0;
    el.innerHTML = `<div id="sClub"></div><div id="sLeague"></div><div class="head"><div><h2>Bestenliste</h2><p>Wähle eine Kategorie.</p></div><div class="tools">${seg("sSea", [...S.seasons.map((y) => [y, seasonName(y)]), ["all", "Alle"]], sf.season, "Saison")}${seg("sMode", MODE, mode("statistik"), "Ansicht")}</div></div>
      <div class="chips" id="sMet" role="group" aria-label="Kategorie">${METRICS.map(([k, n]) => `<button class="chip" data-m="${k}" aria-pressed="${sf.sort === k}">${n}</button>`).join("")}</div>
      <div class="panel"><div class="tools" id="sF"><label class="f">Wettbewerb<select data-k="kind">${opt(KIND, sf.kind)}</select></label><label class="f">Geschlecht<select data-k="g">${opt(GENDER.slice(0, 3), sf.g)}</select></label><label class="f">Auswahl<select data-k="scope">${opt([["", "Alle Vereine"], ["own", "Mein Verein"]], sf.scope)}</select></label><label class="f">Niveau<select data-k="lvl">${opt([["top5", "Spitzenvereine (Top-5-Ligen)"], ["6000", "Große Ligen"], ["4500", "Profivereine"], ["0", "Alle, auch Amateure"]], sf.lvl)}</select></label><label class="f">Land der Liga<select data-k="cn">${nationOptions(sf.cn)}</select></label><label class="f">Höchstalter<input type="number" data-k="age" value="${sf.age}" placeholder="egal"></label><label class="f">Spiele ab<input type="number" data-k="min" value="${sf.min}" min="1"></label><label class="f">Name<input data-k="q" value="${esc(sf.q)}" placeholder="suchen"></label></div></div><div id="sT"></div>`;
    clubSeasons($("sClub")); leaguePanel($("sLeague"));
    const draw = (keep) => {
      if (!keep) sf.page = 0;
      for (const b of $("sMet").children) b.setAttribute("aria-pressed", b.dataset.m === sf.sort);
      const col = SCOLS.find((c) => c[0] === sf.sort), isOwn = (r) => own() >= 0 && r.clubs.has(own());
      if (mode("statistik") === "tabelle" || !METRICS.some((m) => m[0] === sf.sort)) return void ($("sT").innerHTML = table(SCOLS, sortBy(statRows(), SCOLS, sf), sf, { rank: 1, star: (r) => r.p, size: 50, own: isOwn }));
      const rows = sortBy(statRows(), SCOLS, sf).filter((r) => col[2](r) > 0), max = rows.length ? Math.max(...rows.slice(0, 25).map(col[2])) : 1, min = sf.sort === "rating" ? 6 : 0;
      if (!rows.length) return void ($("sT").innerHTML = `<div class="empty">Keine Treffer. Lockere einen Filter.</div>`);
      const pod = (r, n) => r ? `<div class="pc p${n}" data-player="${r.p}"><span class="no">${n}</span>${shirt(r.p)}<div>${plink(r.p)}<div class="sub">${[...r.clubs].map(clink).join(", ")}</div></div><span class="big">${col[3](r)}</span><span class="sub">${r.apps} Spiele</span></div>` : "<div></div>";
      $("sT").innerHTML = `<div class="podium">${pod(rows[1], 2)}${pod(rows[0], 1)}${pod(rows[2], 3)}</div><div class="panel" style="margin-top:16px"><ol class="lead">${rows.slice(3, 25).map((r, n) => `<li class="${isOwn(r) ? "own" : ""}" data-player="${r.p}" data-tip="${esc(`${P.name[r.p]}\n${r.apps} Spiele, ${r.goals} Tore, ${r.assists} Vorlagen, Note ${num(rat(r), 2)}`)}"><span class="no">${n + 4}</span><div>${plink(r.p)}<div class="sub">${[...r.clubs].map(clink).join(", ")}</div></div><div class="track"><i style="--w:${Math.max(1, (100 * (col[2](r) - min)) / (max - min))}%"></i></div><span class="val">${col[3](r)}</span>${star(r.p)}</li>`).join("")}</ol>${min ? `<p class="sub">Die Balken beginnen bei Note 6,0.</p>` : ""}${rows.slice(3, 25).some(isOwn) ? `<div class="legend"><span><i style="background:var(--s2)"></i>Dein Verein</span><span><i style="background:var(--s1)"></i>Andere</span></div>` : ""}</div>`;
    };
    $("sMet").onclick = (e) => { const m = e.target.dataset.m; if (m) { sf.sort = m; sf.dir = -1; if (m === "rating" || m === "g90") { sf.min = Math.max(sf.min, 10); el.querySelector("[data-k=min]").value = sf.min; } draw(); } };
    onSeg("sSea", (v) => { sf.season = v; draw(); }); onSeg("sMode", (v) => { store.set("scoutbuch.mode.statistik", v); draw(); });
    let t; $("sF").oninput = (e) => { const k = e.target.dataset.k; if (!k) return; sf[k] = k === "min" ? Math.max(1, +e.target.value || 1) : e.target.value; clearTimeout(t); t = setTimeout(draw, 150); };
    bindTable($("sT"), sf, draw); draw();
  };
  function clubSeasons(box) {
    if (!D.matches?.length) return;
    const by = {}, rec = () => ({ n: 0, w: 0, d: 0, l: 0, f: 0, a: 0 });
    const put = (r, m) => { r.n++; m.f > m.a ? r.w++ : m.f === m.a ? r.d++ : r.l++; r.f += m.f; r.a += m.a; };
    for (const m of D.matches) { if (!m.o) continue; const y = seasonOf(m.d); by[y] ||= { all: rec(), c: {} }; put(by[y].all, m); put((by[y].c[m.c] ||= rec()), m); }
    const bar = (r) => `<span class="wdl" data-tip="${r.w} Siege, ${r.d} Unentschieden, ${r.l} Niederlagen"><i style="flex:${r.w}"></i><u style="flex:${r.d}"></u><s style="flex:${r.l}"></s></span>`;
    box.innerHTML = `<div class="head" style="margin-bottom:14px"><div><h2>${esc(D.meta.club)}</h2><p>Deine Saisons, ohne Testspiele.</p></div><div class="legend"><span><i style="background:var(--good)"></i>Siege</span><span><i style="background:var(--draw)"></i>Remis</span><span><i style="background:var(--bad)"></i>Niederlagen</span></div></div><div class="grid">` + Object.keys(by).sort().reverse().map((y) => {
      const t = D.tables?.find((q) => q.year === +y), at = t ? t.rows.findIndex((r) => r[7]) + 1 : 0, A = by[y].all, mx = t ? Math.max(...t.rows.map((r) => r[2] * 3 + r[3])) : 1;
      return `<section class="panel c6"><div class="ph"><h3>${seasonName(+y)}${at ? ` · Platz ${at}` : ""}</h3><span class="sub">${A.n} Spiele, ${A.f}:${A.a} Tore</span></div><div class="r" style="display:flex;gap:18px;align-items:center">${pctRing((100 * A.w) / A.n, "%")}<div style="flex:1;display:grid;gap:10px;min-width:0">${Object.entries(by[y].c).sort((a, b) => b[1].n - a[1].n).map(([c, r]) => `<div><div class="ph"><b>${esc(compLabel(+c))}</b><span class="sub">${r.w}–${r.d}–${r.l} · ${r.f}:${r.a}</span></div>${bar(r)}</div>`).join("")}</div></div>` +
        (t ? `<details><summary>Tabelle ${esc(compLabel(t.comp))}</summary><div style="margin-top:10px">${tableHtml(t.comp, +y) || `<div class="tbl">${t.rows.map((r, n) => `<div class="${r[7] ? "own" : ""}"><span class="no">${n + 1}</span><span>${esc(r[0])}</span><span class="tr"><i style="width:${Math.max(1, (100 * (r[2] * 3 + r[3])) / mx)}%"></i></span><span>${r[5]}:${r[6]}</span><b>${r[2] * 3 + r[3]}</b></div>`).join("")}</div>`}</div></details>` : "") + `</section>`;
    }).join("") + `</div>`;
  }

  /* ---------- Trophäen ---------- */
  function buildComps(c) {
    const cc = I32(c.c), y = I16(c.y), w = I32(c.w), r = I32(c.r), t = I32(c.t), d = I32(c.d);
    C = { info: c.info, teams: c.teams, by: new Map(), rows: [] };
    for (let i = 0; i < cc.length; i++) { const row = { c: cc[i], y: y[i], w: w[i], r: r[i], t: t[i], d: d[i] }; C.rows.push(row); const a = C.by.get(cc[i]); a ? a.push(row) : C.by.set(cc[i], [row]); }
    C.by.forEach((a) => a.sort((x, z) => z.y - x.y)); recognise();
    C.start = S ? Math.min(...S.seasons) : +D.meta.date.slice(0, 4);
    C.startDay = C.start * 1000 + 182;
  }
  const meta = new Map();
  // Manche Saves führen zu einem Wettbewerb keine Datenbank-ID, dann gilt die bekannte Zuordnung
  const dbOf = (id) => C?.info[id]?.[0] ?? null;
  // Feste Kennung eines Siegers: Vereins-ID, bei Nationalteams negativ die Nation
  const teamKey = (t) => { const k = t < 0 ? null : C.teams[t]; return !k ? null : k[0] === "n" ? -k[1] : k[1] === 0 ? CL.uq[k[0]] : null; };
  // Laufende Nummern können je Spielstand abweichen. Wettbewerbe ohne Datenbank-ID werden deshalb
  // an ihren echten Siegern früherer Jahre erkannt (mindestens drei Jahre, drei Viertel Übereinstimmung).
  function recognise() {
    C.key = new Map(); const taken = new Set();
    for (const id of C.by.keys()) { const db = dbOf(id); if (db != null && COMP_NAMES[db]) { C.key.set(id, String(db)); taken.add(String(db)); } }
    const at = new Map(); for (const k in COMP_FP) if (!taken.has(k)) for (const [y, w] of COMP_FP[k]) { const q = y + "|" + w, l = at.get(q); l ? l.push(k) : at.set(q, [k]); }
    const cand = [];
    for (const [id, rows] of C.by) {
      if (C.key.has(id) || dbOf(id) != null) continue;
      const own = new Map(rows.map((r) => [r.y, teamKey(r.w)])), hit = new Map(); own.forEach((w, y) => (at.get(y + "|" + w) || []).forEach((k) => hit.set(k, (hit.get(k) || 0) + 1)));
      hit.forEach((n, k) => { const all = COMP_FP[k].filter(([y]) => own.get(y) != null).length; if (n >= 3 && n / all >= 0.75) cand.push([n / all, n, id, k]); });
    }
    cand.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    for (const [, , id, k] of cand) if (!taken.has(k) && !C.key.has(id)) { C.key.set(id, k); taken.add(k); }
    C.idOf = new Map([...C.key].map(([id, k]) => [k, id]));
  }
  function compInfo(id) {
    if (!C) return null;
    const n = COMP_NAMES[C.key.get(id)];
    return n ? { ...n, full: n.group === "Nationen" || n.group === "Europa" || n.group === "International" ? n.name : `${n.name}` } : null;
  }
  function teamInfo(t) {
    if (t < 0) return { name: "–", g: 2 };
    const k = C.teams[t];
    if (k && k[0] === "n") { const nt = nationalTeam(k[1], N); return { name: nt.name || "Ehemaliges Nationalteam", g: nt.w ? 1 : 0, nt: true, unknown: !nt.name }; }
    if (k) return { name: CL.name[k[0]] + (k[1] ? " (Nachwuchs)" : ""), g: CL.gender[k[0]], club: k[0], slot: k[1] };
    return { name: "Unbekanntes Team", g: 2, unknown: true };
  }
  let kf = { g: "0", tier: "1", season: "", group: "", q: "", comp: null };
  const compGender = (rows) => { const c = { 0: 0, 1: 0, 2: 0 }; rows.slice(0, 6).forEach((r) => c[teamInfo(r.w).g]++); return c[1] > c[0] ? 1 : 0; };
  const compName = (c) => compInfo(c)?.full || `Wettbewerb ${C.info[c]?.[0] ?? c}`;
  views.titel = (el) => {
    if (!C) return void (el.innerHTML = missing("competitions"));
    const seasons = [...new Set(C.rows.filter((r) => r.d >= C.startDay && r.y <= +D.meta.date.slice(0, 4) + 1).map((r) => r.y))].sort((a, b) => b - a);
    const groups = [...new Set(Object.values(COMP_NAMES).map((x) => x.group))].sort((a, b) => a.localeCompare(b, "de"));
    if (kf.first === undefined) { kf.first = 1; kf.season = String(seasons[0] ?? ""); }
    const mine = own() >= 0 ? C.rows.filter((r) => { const t = teamInfo(r.w); return t.club === own() && !t.slot && r.d >= C.startDay && compInfo(r.c); }) : [];
    el.innerHTML = `<div class="head"><div><h2>Trophäen</h2><p>${mine.length ? `Titel mit ${esc(D.meta.club)}: ${mine.map((r) => `${esc(compName(r.c))} ${r.y}`).join(", ")}` : own() >= 0 ? `Mit ${esc(D.meta.club)} gibt es in dieser Karriere noch keinen Titel.` : "Alle Titelträger deiner Karriere."}</p></div>${seg("kSea", [...seasons.map((s) => [s, s]), ["", "Ganze Karriere"]], kf.season, "Jahr")}</div>
      <div class="panel"><div class="tools" id="kF"><div class="f">Umfang${seg("kTier", [["1", "Große"], ["2", "Mehr"], ["3", "Alle"], ["9", "Auch ohne Namen"]], kf.tier, "Umfang")}</div><label class="f">Land oder Ebene<select data-k="group">${opt([["", "Alle"], ...groups.map((g) => [g, g])], kf.group)}</select></label><label class="f">Geschlecht<select data-k="g">${opt(GENDER.slice(0, 3), kf.g)}</select></label><label class="f">Suche<input data-k="q" value="${esc(kf.q)}" placeholder="Verein oder Titel"></label></div></div>
      <div class="grid"><div class="c8" id="kT" style="display:grid;gap:24px;align-content:start"></div><section class="panel c4" id="kSide"></section></div>`;
    const rank = { Nationen: 0, Europa: 1, International: 2, Deutschland: 3, England: 4, Spanien: 5, Italien: 6, Frankreich: 7 }, og = own() >= 0 ? nat(CL.nation[own()]) : "";
    const gr = (g) => (g === og ? 2.5 : rank[g] ?? 8);
    const draw = () => {
      const q = fold(kf.q.trim()), list = [];
      for (const [c, rows] of C.by) {
        const inf = compInfo(c), tier = inf?.tier ?? 9; if (tier > +kf.tier || (kf.group && inf?.group !== kf.group)) continue;
        if (kf.g !== "" && compGender(rows) !== +kf.g) continue;
        for (const r of rows) { if (r.d < C.startDay || (kf.season && r.y !== +kf.season)) continue; const w = teamInfo(r.w); if (!inf && w.slot) continue; const g = inf?.group || (w.club >= 0 ? nat(CL.nation[w.club]) : "Sonstige"); if (q && !fold(compName(c) + " " + g + " " + w.name + " " + teamInfo(r.r).name).includes(q)) continue; list.push([r, inf, g]); }
      }
      list.sort((a, b) => gr(a[2]) - gr(b[2]) || a[2].localeCompare(b[2], "de") || (a[1]?.tier ?? 9) - (b[1]?.tier ?? 9) || b[0].y - a[0].y);
      const shown = list.slice(0, 300), by = new Map(); shown.forEach((x) => { by.has(x[2]) ? by.get(x[2]).push(x) : by.set(x[2], [x]); });
      $("kT").innerHTML = shown.length ? [...by].map(([g, l]) => `<section class="grp"><h3>${esc(g)}</h3><div class="tro">${l.map(([r, inf]) => { const w = teamInfo(r.w); return `<button class="tc t${inf?.tier ?? 3} ${w.club === own() && own() >= 0 ? "own" : ""}" data-comp="${r.c}">${compImg(r.c, "cl")}${CUP}<span class="sub">${esc(compName(r.c))} ${r.y}</span><b>${w.club >= 0 ? logo(w.club) : ""}${esc(w.name)}</b><span class="sub">vor ${esc(teamInfo(r.r).name)}</span></button>`; }).join("")}</div></section>`).join("") + (list.length > 300 ? `<p class="sub">Die ersten 300 von ${nf.format(list.length)}. Grenze die Auswahl ein.</p>` : "") : `<div class="empty">Keine Titel mit diesen Filtern.</div>`;
      const cnt = new Map(); for (const [r] of list) { const t = teamInfo(r.w); if (!t.unknown) cnt.set(t.name, (cnt.get(t.name) || 0) + 1); }
      const top = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 12);
      $("kSide").innerHTML = `<h3>Meiste Titel in dieser Auswahl</h3>${recBars(top)}`;
    };
    onSeg("kSea", (v) => { kf.season = v; draw(); }); onSeg("kTier", (v) => { kf.tier = v; draw(); });
    $("kF").oninput = (e) => { const k = e.target.dataset.k; if (k) { kf[k] = e.target.value; draw(); } };
    draw();
  };
  const recBars = (top) => `<div class="recbars">${top.map(([n, v]) => `<div data-tip="${esc(n)}: ${v}"><span>${esc(n)}</span><i style="width:${(100 * v) / (top[0]?.[1] || 1)}%"></i><b>${v}</b></div>`).join("")}</div>`;
  function compDrawer(c) {
    const rows = C.by.get(c), cnt = new Map(); rows.forEach((r) => { const n = teamInfo(r.w).name; cnt.set(n, (cnt.get(n) || 0) + 1); });
    drawer(`<div class="mh turf">${compImg(c, "crest")}<div class="who"><h2>${esc(compName(c))}</h2><p>${esc(compInfo(c)?.group || "")} · ${rows.length} Ausgaben</p></div><button class="btn" data-close>Schließen</button></div><div class="mb"><h3>Rekordsieger</h3>${recBars([...cnt].filter(([n]) => n !== "Unbekanntes Team").sort((a, b) => b[1] - a[1]).slice(0, 8))}<h3>Alle Sieger</h3><div class="hist">${rows.map((r) => `<div class="${r.d >= C.startDay ? "now" : ""}"><small>${r.y}${r.d >= C.startDay ? " · deine Karriere" : ""}</small><br><b>${((w) => (w.club >= 0 && !w.slot ? clink(w.club) : esc(w.name)))(teamInfo(r.w))}</b><br><small>vor ${esc(teamInfo(r.r).name)}</small></div>`).join("")}</div></div>`);
  }

  /* ---------- Awards ---------- */
  // Auch Awards an ihren echten Preisträgern erkennen, falls die Nummern verschoben sind
  function awardIds(a, y, c) {
    const mine = new Map(), ck = (v) => (v >= 0 ? CL.uq[v] : v <= -100 ? -(-100 - v) - 1e10 : 0);
    for (let i = 0; i < a.length; i++) { const id = a[i] & 0xffff; if (!mine.has(id)) mine.set(id, new Map()); mine.get(id).set(y[i], c.map((l) => ck(l[i]))); }
    const score = (id, k) => { let n = 0, ok = 0; for (const [yr, ...v] of AWARD_FP[k]) { const m = mine.get(id).get(yr); if (!m) continue; n++; if (v.every((x, j) => x === m[j])) ok++; } return [ok, n]; };
    const out = new Map(), used = new Set();
    for (const id of mine.keys()) if (AWARD_FP[id]) { const [ok, n] = score(id, id); if (!n || ok / n >= 0.6) { out.set(id, id); used.add(id); } }
    const open = Object.keys(AWARD_FP).map(Number).filter((k) => !used.has(k)), cand = [];
    if (open.length) for (const id of mine.keys()) if (!out.has(id)) for (const k of open) { const [ok, n] = score(id, k); if (ok >= 3 && ok / n >= 0.75) cand.push([ok / n, ok, id, k]); }
    cand.sort((p, q) => q[0] - p[0] || q[1] - p[1]);
    for (const [, , id, k] of cand) if (!out.has(id) && !used.has(k)) { out.set(id, k); used.add(k); }
    for (const id of mine.keys()) if (!out.has(id)) out.set(id, AWARD_NAMES[id] ? id + 1e6 : id);
    return out;
  }
  function buildAwards(o) {
    const a = I16(o.a), y = I16(o.y), w = [0, 1, 2].map((k) => Array.from(F64(o["w" + k]), (u) => (u < 0 ? u : P.byUid.get(u) ?? (T?.byUid.has(u) ? -10 - T.byUid.get(u) : -2)))), c = [0, 1, 2].map((k) => I32(o["c" + k])), n = [0, 1, 2].map((k) => I16(o["n" + k]));
    W = { by: new Map(), player: new Map(), start: S ? Math.min(...S.seasons) : +D.meta.date.slice(0, 4) };
    const alias = awardIds(a, y, c);
    for (let i = 0; i < a.length; i++) {
      const id = alias.get(a[i] & 0xffff), row = { a: id, y: y[i], p: [0, 1, 2].map((k) => ({ who: w[k][i], club: c[k][i], nat: n[k][i] })) };
      if (row.p[0].who === -1) continue;
      const l = W.by.get(id); l ? l.push(row) : W.by.set(id, [row]);
      if (row.p[0].who >= 0) { const m = W.player.get(row.p[0].who); m ? m.push(row) : W.player.set(row.p[0].who, [row]); }
    }
    W.by.forEach((l) => l.sort((p, q) => q.y - p.y));
    W.gender = new Map([...W.by].map(([id, l]) => { let f = 0, m = 0; l.forEach((r) => r.p.forEach((x) => { if (x.who >= 0) P.gender[x.who] === 1 ? f++ : P.gender[x.who] === 0 && m++; })); return [id, f > m ? 1 : 0]; }));
  }
  const awardName = (id) => AWARD_NAMES[id]?.name || `Award ${id}`;
  const awardWho = (x) => x.who === -1 ? "–" : x.who >= 0 ? plink(x.who) : x.who <= -10 && T ? `<button class="link" data-staff="${-10 - x.who}">${esc(T.name[-10 - x.who])}</button>` : `<span class="sub">Nicht mehr im Spielstand${x.nat >= 0 ? `, ${esc(nat(x.nat))}` : ""}</span>`;
  const awardText = (x) => x.who >= 0 ? P.name[x.who] : x.who <= -10 && T ? T.name[-10 - x.who] : "";
  const awardClub = (x) => x.club >= 0 ? CL.name[x.club] : x.club <= -100 ? NATION_NAMES[-100 - x.club] || "" : "";
  let af = { g: "0", tier: "1", year: "", group: "", q: "", award: null };
  views.awards = (el) => {
    if (!W) return void (el.innerHTML = missing("awards"));
    const years = [...new Set([...W.by.values()].flat().map((r) => r.y))].filter((y) => y >= W.start).sort((a, b) => b - a);
    const groups = [...new Set(Object.values(AWARD_NAMES).map((x) => x.group))].sort((a, b) => a.localeCompare(b, "de"));
    if (af.first === undefined) { af.first = 1; af.year = String(years[0] ?? ""); }
    el.innerHTML = `<div class="head"><div><h2>Awards</h2><p>Klicke auf einen Award für alle Preisträger.</p></div>${seg("aYear", [...years.map((y) => [y, y]), ["", "Ganze Karriere"]], af.year, "Jahr")}</div>
      <div class="panel"><div class="tools" id="aF"><div class="f">Umfang${seg("aTier", [["1", "Große"], ["2", "Mehr"], ["3", "Alle"], ["9", "Auch ohne Namen"]], af.tier, "Umfang")}</div><label class="f">Land oder Ebene<select data-k="group">${opt([["", "Alle"], ...groups.map((g) => [g, g])], af.group)}</select></label><label class="f">Geschlecht<select data-k="g">${opt(GENDER.slice(0, 3), af.g)}</select></label><label class="f">Suche<input data-k="q" value="${esc(af.q)}" placeholder="Spieler, Verein, Award"></label></div></div><div id="aFeat"></div>
      <div class="grid"><div class="c8" id="aT" style="display:grid;gap:24px;align-content:start"></div><section class="panel c4"><h3>Meiste Awards in dieser Auswahl</h3><ul class="list" id="aSide"></ul></section></div><p class="sub">Awards mit der Jahreszahl ${W.start} können noch aus der Zeit vor deinem Spielstart stammen. Den Ballon d'Or ${W.start} hat das Spiel nicht immer gespeichert.</p>`;
    const order = { International: 0, Nationen: 1, Europa: 2, Deutschland: 3 }, pos = new Map(AWARD_ORDER.map((k, n) => [k, n]));
    const draw = () => {
      const q = fold(af.q.trim()), list = [];
      for (const [id, rows] of W.by) {
        const inf = AWARD_NAMES[id]; if ((inf?.tier ?? 9) > +af.tier || (af.group && inf?.group !== af.group) || (af.g !== "" && W.gender.get(id) !== +af.g)) continue;
        for (const r of rows) { if (af.year === "" ? r.y < W.start : r.y !== +af.year) continue; if (q && !fold(awardName(id) + " " + r.p.map((x) => awardText(x) + " " + awardClub(x)).join(" ")).includes(q)) continue; list.push(r); }
      }
      const g = (r) => AWARD_NAMES[r.a]?.group || "Ohne Namen";
      list.sort((a, b) => (order[g(a)] ?? 8) - (order[g(b)] ?? 8) || g(a).localeCompare(g(b), "de") || (pos.get(a.a) ?? 999) - (pos.get(b.a) ?? 999) || b.y - a.y);
      const ff = list.find((r) => r.a === 0) || list.find((r) => r.a === 3548);
      $("aFeat").innerHTML = ff ? `<section class="feat turf"><div class="ph"><button class="link" data-award="${ff.a}">${esc(awardName(ff.a))} ${ff.y}</button></div><div class="pod">${ff.p.map((x, n) => `<div>${n + 1}. Platz<br>${awardWho(x)}<br>${esc(awardClub(x))}</div>`).join("")}</div></section>` : "";
      const shown = list.filter((r) => r !== ff).slice(0, 240), by = new Map(); shown.forEach((r) => { by.has(g(r)) ? by.get(g(r)).push(r) : by.set(g(r), [r]); });
      $("aT").innerHTML = [...by].map(([n, l]) => `<section class="grp"><h3>${esc(n)}</h3><div class="aw">${l.map((r) => `<div class="panel"><button class="link sub" data-award="${r.a}">${esc(awardName(r.a))} ${r.y}</button><ol>${r.p.filter((x) => x.who !== -1).map((x, k) => `<li><span class="medal m${k + 1}">${k + 1}</span><span>${awardWho(x)} <span class="sub">${esc(awardClub(x))}</span></span></li>`).join("")}</ol></div>`).join("")}</div></section>`).join("") || (ff ? "" : `<div class="empty">Keine Awards mit diesen Filtern.</div>`);
      const cnt = new Map(); list.forEach((r) => { if (r.p[0].who >= 0) cnt.set(r.p[0].who, (cnt.get(r.p[0].who) || 0) + 1); });
      $("aSide").innerHTML = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([i, v], n) => prow(i, n + 1, `<span class="val">${v}</span>`)).join("");
    };
    onSeg("aYear", (v) => { af.year = v; draw(); }); onSeg("aTier", (v) => { af.tier = v; draw(); });
    $("aF").oninput = (e) => { const k = e.target.dataset.k; if (k) { af[k] = e.target.value; draw(); } };
    draw();
  };
  function awardDrawer(id) {
    const rows = W.by.get(id), cnt = new Map(); rows.forEach((r) => { const n = awardText(r.p[0]); if (n) cnt.set(n, (cnt.get(n) || 0) + 1); });
    drawer(`<div class="mh turf"><div class="who"><h2>${esc(awardName(id))}</h2><p>${esc(AWARD_NAMES[id]?.group || "")} · ${rows.length} Verleihungen</p></div><button class="btn" data-close>Schließen</button></div><div class="mb"><h3>Am häufigsten, soweit noch im Spielstand</h3>${recBars([...cnt].sort((a, b) => b[1] - a[1]).slice(0, 8))}<h3>Alle Preisträger</h3><div class="hist">${rows.map((r) => `<div class="${r.y >= W.start ? "now" : ""}"><small>${r.y}</small><br>${awardWho(r.p[0])}<br><small>${esc(awardClub(r.p[0]))}</small></div>`).join("")}</div></div>`);
  }

  /* ---------- Mitarbeiter ---------- */
  let mf = { q: "", job: "", club: "", nat: "", status: "", g: "", min: "", attr: "", games: 1, sort: "ca", dir: -1, page: 0 };
  const games = (i) => (T.rec.w[i] < 0 ? 0 : T.rec.w[i] + T.rec.d[i] + T.rec.l[i]);
  const winPct = (i) => (games(i) ? (100 * T.rec.w[i]) / games(i) : NaN);
  const jobName = (i) => (T.job[i] ? JOBS[T.job[i]] || T.job[i].replace(/_/g, " ") : T.club[i] < 0 ? "Ohne Job" : "Sonstiges");
  const wdl = (i) => { const g = games(i); return g ? `<span class="wdl" data-tip="${T.rec.w[i]} Siege, ${T.rec.d[i]} Unentschieden, ${T.rec.l[i]} Niederlagen"><i style="flex:${T.rec.w[i]}"></i><u style="flex:${T.rec.d[i]}"></u><s style="flex:${T.rec.l[i]}"></s></span>` : ""; };
  views.staff = (el) => {
    if (!T) return void (el.innerHTML = missing("staff"));
    if (mf.preset === undefined) Object.assign(mf, { preset: "boss", job: "manager", g: "0", sort: "win", games: 20 });
    const jobs = [...new Set(T.job.filter(Boolean))].map((j) => [j, JOBS[j] || j]).sort((a, b) => a[1].localeCompare(b[1], "de"));
    el.innerHTML = `<div class="head"><div><h2>Mitarbeiter</h2><p id="mCount"></p></div><div class="tools">${seg("mPre", [["boss", "Cheftrainer"], ["mine", "Mein Stab"], ["free", "Ohne Job"], ["all", "Alle"]], mf.preset, "Auswahl")}${seg("mMode", MODE, mode("staff"), "Ansicht")}<button class="btn" id="mCsv">CSV</button></div></div>
      <div class="panel"><div class="tools" id="mF"><label class="f">Name<input data-k="q" value="${esc(mf.q)}" placeholder="suchen"></label><label class="f">Aufgabe<select data-k="job">${opt([["", "Alle"], ...jobs], mf.job)}</select></label><label class="f">Verein<input data-k="club" list="dlClubs" value="${esc(mf.club)}" placeholder="suchen"></label><label class="f">Nationalität<select data-k="nat">${nationOptions(mf.nat)}</select></label><label class="f">Vereinsart<select data-k="g">${opt([["", "Alle"], ["0", "Männer"], ["1", "Frauen"]], mf.g)}</select></label><label class="f">Fähigkeit ab<input type="number" data-k="min" value="${mf.min}" placeholder="egal"></label><label class="f">Sortieren<select data-k="sort">${opt([["ca", "Fähigkeit"], ["win", "Siegquote"], ["pa", "Potenzial"], ["age", "Alter"], ["name", "Name"], ...T.attrNames.map((a) => ["attr:" + a, SATTR[a]])], mf.sort === "attr" ? "attr:" + mf.attr : mf.sort)}</select></label><label class="f">Spiele ab<input type="number" data-k="games" value="${mf.games}" min="0"></label></div>
      <p class="sub">Siegquote: gesamte Trainerbilanz seit Beginn deines Spielstands, über alle Vereine und Verträge. „Spiele ab“ gilt, wenn du nach der Siegquote sortierst.</p></div><div id="mT"></div>`;
    const cols = () => [
      ["name", "Name", (i) => T.lname[i], (i) => `<button class="link" data-staff="${i}">${esc(T.name[i])}</button>${T.human[i] ? ` <span class="tag mine">Du</span>` : ""}`], ["job", "Aufgabe", jobName, (i) => esc(jobName(i))], ["club", "Verein", (i) => club(T.club[i]), (i) => clink(T.club[i])],
      ["age", "Alter", (i) => T.age[i], (i) => T.age[i] || "–", 1], ["nat", "Nation", (i) => nat(T.nation[i]), (i) => esc(nat(T.nation[i]))], ["ca", "Fähigkeit", (i) => T.ca[i] || NaN, (i) => T.ca[i] || "–", 1], ["pa", "Potenzial", (i) => T.pa[i] || NaN, (i) => T.pa[i] || "–", 1],
      ...(mf.attr ? [["attr", SATTR[mf.attr], (i) => T.attr[mf.attr][i], (i) => T.attr[mf.attr][i] || "–", 1]] : []),
      ["win", "Siegquote", winPct, (i) => (games(i) ? num(winPct(i), 1) + " %" : "–"), 1], ["rec", "S–U–N", games, (i) => (games(i) ? `${T.rec.w[i]}–${T.rec.d[i]}–${T.rec.l[i]}` : "–"), 1], ["end", "Vertrag bis", (i) => T.end[i], (i) => dayStr(T.end[i]), 1], ["wage", "Gehalt/Woche", (i) => T.wage[i], (i) => money(T.wage[i]), 1],
    ];
    const card = (i) => { const g = games(i), lim = (a) => (["authority", "adaptability", "working_with_youngsters"].includes(a) ? 20 : 100), best = T.attrNames.filter((a) => T.attr[a][i]).sort((a, b) => T.attr[b][i] / lim(b) - T.attr[a][i] / lim(a)).slice(0, 3);
      return `<div class="pc" data-staff="${i}"><div class="r"><div class="who"><button class="link" data-staff="${i}">${esc(T.name[i])}</button>${T.human[i] ? ` <span class="tag mine">Du</span>` : ""}<div class="sub">${esc(jobName(i))} · ${esc(club(T.club[i]))}</div></div>${g ? pctRing(winPct(i), "%") : `<span class="ring" style="--c:${T.ca[i] / 2};--p:${T.pa[i] / 2}" data-tip="Fähigkeit ${T.ca[i]}, Potenzial ${T.pa[i]}"><span>${T.ca[i] || "–"}<small>${T.pa[i] || ""}</small></span></span>`}</div>${g ? `${wdl(i)}<div class="ft"><span>${T.rec.w[i]}–${T.rec.d[i]}–${T.rec.l[i]}</span><span>${T.rec.gf[i]}:${T.rec.ga[i]} Tore</span></div>` : `<div>${best.map((a) => `<div class="ab"><span>${SATTR[a]}</span><i style="--v:${(100 * T.attr[a][i]) / lim(a)}"></i><b>${T.attr[a][i]}</b></div>`).join("")}</div>`}<div class="ft"><span>${T.age[i] || "–"} J. · ${esc(nat(T.nation[i]))}</span><span>${T.end[i] > -32768 ? `bis ${dayStr(T.end[i])}` : ""}</span></div></div>`; };
    let rows = [];
    const draw = (keep) => {
      if (!keep) mf.page = 0;
      const q = fold(mf.q.trim()), cq = fold(mf.club.trim()), r = [], bySort = ["win", "rec"].includes(mf.sort), clubs = cq ? new Set(CL.name.map((x, i) => (fold(x).includes(cq) || fold(CL.full[i]).includes(cq) ? i : -1)).filter((i) => i >= 0)) : null;
      for (let i = 0; i < T.count; i++) {
        if (mf.job && T.job[i] !== mf.job) continue;
        if (mf.status === "own" && T.club[i] !== own() || mf.status === "free" && T.club[i] >= 0) continue;
        if (mf.g !== "" && (T.club[i] < 0 || CL.gender[T.club[i]] !== +mf.g)) continue;
        if (mf.nat !== "" && T.nation[i] !== +mf.nat || mf.min !== "" && T.ca[i] < +mf.min) continue;
        if (bySort && games(i) < Math.max(1, mf.games)) continue;
        if (q && !T.lname[i].includes(q) || clubs && !clubs.has(T.club[i])) continue;
        r.push(i);
      }
      rows = sortBy(r, cols(), mf); $("mCount").textContent = `${nf.format(rows.length)} von ${nf.format(T.count)} Mitarbeitern`;
      if (mode("staff") === "tabelle") $("mT").innerHTML = table(cols(), rows, mf, { rank: 1, own: (i) => T.human[i] });
      else { const size = 24, pages = Math.max(1, Math.ceil(rows.length / size)); mf.page = Math.min(mf.page, pages - 1); $("mT").innerHTML = rows.length ? `<div class="cards">${rows.slice(mf.page * size, (mf.page + 1) * size).map(card).join("")}</div>` + pager(mf, pages) : `<div class="empty">Keine Treffer. Lockere einen Filter.</div>`; }
    };
    onSeg("mPre", (v) => { Object.assign(mf, { q: "", club: "", nat: "", min: "", attr: "", page: 0, preset: v, job: v === "boss" ? "manager" : "", g: v === "boss" ? "0" : "", status: v === "mine" ? "own" : v === "free" ? "free" : "", sort: v === "boss" ? "win" : "ca", dir: -1, games: v === "boss" ? 20 : 1 }); go("staff"); });
    onSeg("mMode", (v) => { store.set("scoutbuch.mode.staff", v); draw(); });
    $("mCsv").onclick = () => csv("mitarbeiter.csv", [["Name", (i) => T.name[i]], ["Aufgabe", jobName], ["Verein", (i) => club(T.club[i])], ["Alter", (i) => T.age[i]], ["Fähigkeit", (i) => T.ca[i]], ["Potenzial", (i) => T.pa[i]], ["Spiele", games], ["Siegquote", (i) => (games(i) ? Math.round(winPct(i) * 10) / 10 : "")]], rows);
    let t; $("mF").oninput = (e) => { const k = e.target.dataset.k, v = e.target.value; if (!k) return; if (k === "sort") { const a = v.startsWith("attr:"); mf.attr = a ? v.slice(5) : ""; mf.sort = a ? "attr" : v; mf.dir = v === "name" || v === "age" ? 1 : -1; } else mf[k] = k === "games" ? +v || 0 : v; clearTimeout(t); t = setTimeout(draw, 180); };
    bindTable($("mT"), mf, draw); draw();
  };

  /* ---------- Shortlist ---------- */
  const STAGES = [["0", "Beobachten"], ["1", "Scouten"], ["2", "Verpflichten"]];
  views.liste = (el) => {
    const ids = Object.keys(shortlist).map(Number), here = ids.map((u) => P.byId.get(u)).filter((i) => i != null), gone = ids.filter((u) => !P.byId.has(u)), snap = (i) => shortlist[P.uniqueId[i]], save = () => store.set("scoutbuch.shortlist", shortlist);
    const diff = (i) => { const d = P.ca[i] - snap(i).ca; return d ? `<span class="${d > 0 ? "good" : "bad"}">${d > 0 ? "▲ +" : "▼ "}${d} seit ${isoStr(snap(i).date)}</span>` : `gemerkt am ${isoStr(snap(i).date)}`; };
    const card = (i) => `<div class="pc" draggable="true" data-drag="${P.uniqueId[i]}" data-player="${i}"><div class="r">${shirt(i)}<div class="who">${plink(i)}<div class="sub">${sline(i)}</div></div>${ring(i)}</div><div class="ft"><span>${diff(i)}</span><span>${money(P.value[i])}</span></div><textarea class="note" data-note="${P.uniqueId[i]}" placeholder="Notiz" aria-label="Notiz zu ${esc(P.name[i])}">${esc(snap(i).note)}</textarea><div class="ft"><label class="f"><select data-stage="${P.uniqueId[i]}" aria-label="Spalte für ${esc(P.name[i])}">${opt(STAGES, snap(i).stage || "0")}</select></label><span class="acts">${cmpBtn(i)}${star(i)}</span></div></div>`;
    el.innerHTML = `<div class="head"><div><h2>Shortlist</h2><p>Ziehe Karten zwischen den Spalten. Die Liste liegt in diesem Browser und bleibt bei neueren Spielständen erhalten.</p></div><div class="tools"><button class="btn" id="lCsv">CSV</button><button class="btn" id="lExp">Sichern</button><label class="btn">Sicherung laden<input type="file" id="lImp" accept=".json" hidden></label></div></div>
      ${here.length ? `<div class="board">${STAGES.map(([k, n]) => { const l = here.filter((i) => (snap(i).stage || "0") === k).sort((a, b) => P.pa[b] - P.pa[a]); return `<section class="col" data-col="${k}"><div class="ph"><h3>${n}</h3><span class="sub">${l.length}</span></div>${l.map(card).join("")}</section>`; }).join("")}</div>` : `<div class="empty">Noch leer. Klicke bei einem Spieler auf den Stern, um ihn hier abzulegen.<br><br><button class="btn primary" data-go="talente">Talente ansehen</button></div>`}
      ${gone.length ? `<div class="panel"><h3>Nicht in diesem Spielstand</h3><p class="sub">${gone.map((u) => esc(shortlist[u].name)).join(", ")}</p><div><button class="btn" id="lClean">Diese Einträge entfernen</button></div></div>` : ""}`;
    el.addEventListener("input", (e) => { const u = e.target.dataset.note; if (u) { shortlist[u].note = e.target.value; save(); } });
    el.addEventListener("change", (e) => { const u = e.target.dataset.stage; if (u) { shortlist[u].stage = e.target.value; save(); go("liste"); } });
    let drag = null;
    el.addEventListener("dragstart", (e) => { const c = e.target.closest?.("[data-drag]"); if (!c) return; drag = c.dataset.drag; e.dataTransfer.setData("text/plain", drag); e.dataTransfer.effectAllowed = "move"; c.classList.add("drag"); hideTip(); });
    el.addEventListener("dragend", (e) => { e.target.classList?.remove("drag"); drag = null; });
    el.querySelectorAll("[data-col]").forEach((c) => {
      c.ondragover = (e) => { if (drag) { e.preventDefault(); c.classList.add("over"); } };
      c.ondragleave = (e) => { if (!c.contains(e.relatedTarget)) c.classList.remove("over"); };
      c.ondrop = (e) => { e.preventDefault(); if (drag && shortlist[drag]) { shortlist[drag].stage = c.dataset.col; save(); go("liste"); } };
    });
    $("lCsv").onclick = () => csv("shortlist.csv", [...CSVP, ["Status", (i) => STAGES.find((s) => s[0] === (snap(i).stage || "0"))[1]], ["Notiz", (i) => snap(i).note]], here);
    $("lExp").onclick = () => download("scoutbuch-shortlist.json", JSON.stringify(shortlist, null, 1), "application/json");
    $("lImp").onchange = async (e) => {
      try {
        const o = JSON.parse(await e.target.files[0].text());
        for (const [k, v] of Object.entries(o)) if (/^\d+$/.test(k) && v && typeof v === "object") shortlist[k] = { note: String(v.note || ""), stage: ["0", "1", "2"].includes(String(v.stage)) ? String(v.stage) : "0", date: String(v.date || D.meta.date), ca: +v.ca || 0, pa: +v.pa || 0, name: String(v.name || ""), club: String(v.club || "") };
        save(); go("liste");
      } catch { el.insertAdjacentHTML("afterbegin", `<p class="error">Diese Datei ist keine Shortlist-Sicherung.</p>`); }
    };
    if ($("lClean")) $("lClean").onclick = () => { gone.forEach((u) => delete shortlist[u]); save(); go("liste"); };
  };

  /* ---------- Spiele, Tabellen, Ligen ---------- */
  const isoDay = (d) => new Date(d * 864e5).toISOString().slice(0, 10);
  function prepGames() {
    G = TB = null; leagueCache.clear(); const g = D.games, t = D.allTables; if (!g || !t) return;
    G = { n: g.n, d: I32(g.d), c: I32(g.c), h: I32(g.h), a: I32(g.a), hg: U8(g.hg), ag: U8(g.ag), y: I16(g.y), by: new Map(), key: new Map() };
    const put = (m, k, v) => { const l = m.get(k); l ? l.push(v) : m.set(k, [v]); };
    for (let i = 0; i < G.n; i++) { if (G.h[i] >= 0) put(G.by, G.h[i], i); if (G.a[i] >= 0) put(G.by, G.a[i], i); G.key.set(`${G.d[i]}|${G.h[i]}|${G.a[i]}`, i); }
    TB = { n: t.n, c: I32(t.c), y: I16(t.y), club: I32(t.club), by: new Map(), club2: new Map() };
    for (const k of ["p", "w", "d", "l", "gf", "ga", "s"]) TB[k] = I16(t[k]);
    for (let i = 0; i < TB.n; i++) { put(TB.by, `${TB.c[i]}|${TB.y[i]}`, i); put(TB.club2, TB.club[i], i); }
    const pts = (i) => TB.w[i] * 3 + TB.d[i];
    TB.by.forEach((l) => l.sort((a, b) => pts(b) - pts(a) || TB.gf[b] - TB.ga[b] - TB.gf[a] + TB.ga[a] || TB.gf[b] - TB.gf[a] || CL.name[TB.club[a]].localeCompare(CL.name[TB.club[b]], "de")));
    prepReportScores();
  }
  const leagueCache = new Map();
  const CONT = new Set(["Europa", "International", "Nationen"]);
  // Liga eines Vereins in einer Saison: die Tabelle mit den meisten Spielen, ohne internationale Wettbewerbe
  function leagueOf(cl, y) {
    if (!TB || !C) return null;
    const k = cl + "|" + y; if (leagueCache.has(k)) return leagueCache.get(k);
    let best = null, n = -1;
    for (const i of TB.club2.get(cl) || []) { if (TB.y[i] !== y || CONT.has(compInfo(TB.c[i])?.group)) continue; if (TB.s[i] > n) { n = TB.s[i]; best = TB.c[i]; } }
    leagueCache.set(k, best); return best;
  }
  const TOP5 = new Set([11, 67, 32, 22, 16, 2000101095, 2000167898, 2000168606, 2000148115, 2000149107]);
  const TOP5_NATION = new Set([765, 771, 776, 796, 769]);
  function inTop5(cl, y) {
    if (cl < 0) return false;
    if (!TB || !C) return TOP5_NATION.has(N[CL.nation[cl]]) && CL.rep[cl] >= 6500; // nur solange die Tabellen noch laden
    const lg = leagueOf(cl, y); if (lg !== null) return TOP5.has(+C.key.get(lg));
    const ys = (TB.club2.get(cl) || []).map((i) => TB.y[i]); // Saison ohne Tabelle: nächstliegende Saison
    if (!ys.length) return false;
    const near = ys.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a)), l2 = leagueOf(cl, near); return l2 !== null && TOP5.has(+C.key.get(l2));
  }
  const clink = (i) => (i >= 0 ? `<button class="link cl" data-club="${i}">${logo(i)}${esc(CL.name[i])}</button>` : "Vereinslos");
  function tableHtml(comp, y) {
    const rows = TB?.by.get(`${comp}|${y}`); if (!rows) return "";
    const pts = (i) => TB.w[i] * 3 + TB.d[i], mx = Math.max(1, pts(rows[0]));
    return `<div class="tbl">${rows.map((i, n) => `<div class="${TB.club[i] === own() && own() >= 0 ? "own" : ""}" data-club="${TB.club[i]}"><span class="no">${n + 1}</span><span>${clink(TB.club[i])}</span><span class="tr"><i style="width:${Math.max(1, (100 * pts(i)) / mx)}%"></i></span><span data-tip="${TB.p[i]} Spiele: ${TB.w[i]} Siege, ${TB.d[i]} Remis, ${TB.l[i]} Niederlagen">${TB.gf[i]}:${TB.ga[i]}</span><b>${pts(i)}</b></div>`).join("")}</div>`;
  }
  let lt = { comp: null, y: null };
  function leaguePanel(box) {
    if (!TB || !C) return void (box.innerHTML = pending("fixtures") || pending("competitions") ? missing("fixtures") : "");
    const years = [...new Set(TB.y)].filter((y) => y >= (S?.seasons.length ? Math.min(...S.seasons) : 0) && y <= (D.meta.date.slice(5, 7) === "06" ? +D.meta.date.slice(0, 4) : seasonOf(D.meta.date))).sort((a, b) => b - a);
    if (!years.includes(lt.y)) lt.y = years.includes(S?.current) ? S.current : years[0];
    const og = own() >= 0 ? nat(CL.nation[own()]) : "", order = [og, "England", "Spanien", "Italien", "Deutschland", "Frankreich", "Europa"], gr = (g) => { const k = order.indexOf(g); return k < 0 ? 50 : k; };
    const ol = own() >= 0 ? leagueOf(own(), lt.y) : null;
    const list = [...TB.by.keys()].map((k) => k.split("|").map(Number)).filter(([c, y]) => y === lt.y && (compInfo(c) || c === ol)).map(([c]) => [c, compInfo(c)]).sort((a, b) => (a[0] === ol ? -1 : 0) - (b[0] === ol ? -1 : 0) || gr(a[1]?.group) - gr(b[1]?.group) || (a[1]?.group || "").localeCompare(b[1]?.group || "", "de") || (a[1]?.tier ?? 9) - (b[1]?.tier ?? 9));
    if (!list.some(([c]) => c === lt.comp)) lt.comp = list[0]?.[0] ?? null;
    box.innerHTML = `<div class="head"><div><h2>Tabellen</h2><p>Klicke auf einen Verein für Topscorer, Taktik, Gegnerplan und Spiele.</p></div><div class="tools">${seg("ltY", years.map((y) => [y, seasonName(y)]), lt.y, "Saison")}<label class="f">Liga<select id="ltC">${opt(list.map(([c, i]) => [c, i ? `${i.group}: ${i.name}` : compLabel(c)]), lt.comp)}</select></label></div></div><div class="panel" style="margin-top:14px">${lt.comp === null ? `<p class="sub">Für diese Saison gibt es keine Tabelle.</p>` : tableHtml(lt.comp, lt.y)}</div>`;
    onSeg("ltY", (v) => { lt.y = +v; leaguePanel(box); }); $("ltC").onchange = (e) => { lt.comp = +e.target.value; leaguePanel(box); };
  }

  /* ---------- Spielberichte: Formationen und Teamwerte ---------- */
  const BIT = { 0: ["gk", "TW", 92], 2: ["dr", "RV", 76], 3: ["dl", "LV", 76], 4: ["dc", "IV", 79], 5: ["wbr", "RAV", 62], 6: ["wbl", "LAV", 62], 7: ["dm", "DM", 60], 8: ["mr", "RM", 43], 9: ["ml", "LM", 43], 10: ["mc", "ZM", 45], 11: ["amr", "RA", 23], 12: ["aml", "LA", 23], 13: ["amc", "OM", 27], 14: ["stc", "ST", 9] };
  const SIDE_X = { 2: 85, 3: 15, 5: 88, 6: 12, 8: 87, 9: 13, 11: 84, 12: 16 };
  const slotX = (code, all) => { const b = code & 15, s = code >> 4, wide = all && all.some((x) => x === b) && all.some((x) => x === b + 16); return SIDE_X[b] ?? (s === 1 ? (wide ? 26 : 35) : s === 2 ? (wide ? 74 : 65) : 50); };
  function formName(slots) {
    const c = new Array(16).fill(0); for (const s of slots) c[s & 15]++;
    const def = c[2] + c[3] + c[4], wb = c[5] + c[6], mw = c[8] + c[9], mid = wb + c[7] + mw + c[10], aw = c[11] + c[12], am = aw + c[13], st = c[14];
    if (am && !c[13] && aw === 2) return `${def}-${mid}-${st + 2}`;
    if (am) return mid ? `${def}-${mid}-${am}-${st}` : `${def}-${am}-${st}`;
    if (c[7] && mw === 2 && !wb && c[10]) return `${def}-${c[7]}-${mw + c[10]}-${st}`;
    return `${def}-${mid}-${st}`;
  }
  const formDetail = (slots) => { const n = (b) => slots.filter((s) => (s & 15) === b).length; return [n(7) ? `${n(7)} DM` : "", n(10) ? `${n(10)} ZM` : "", n(13) ? `${n(13)} OM` : "", n(5) + n(6) ? "Außenbahnen" : "", n(14) > 1 ? `${n(14)} Stürmer` : ""].filter(Boolean).join(", "); };
  function prepReports() {
    R = null; const r = D.reports; if (!r) return;
    const uid = F64(r.uids), idx = Array.from(uid, (u) => P.byUid.get(u) ?? -1), pl = I32(r.pl), N2 = r.n * 2;
    R = { n: r.n, d: I32(r.d), c: I32(r.c), h: I32(r.h), a: I32(r.a), slot: U8(r.slot), pl: Int32Array.from(pl, (k) => (k < 0 ? -1 : idx[k])), by: new Map(), fn: new Array(N2), fk: new Array(N2), goals: new Map() };
    R.f = slice(r.val, Float32Array, N2, r.fields);
    const gt = I32(r.gt), gp = I32(r.gp), gn = U8(r.gn);
    for (let i = 0; i < gt.length; i++) { const l = R.goals.get(gt[i]), x = [gp[i] < 0 ? -1 : idx[gp[i]], gn[i]]; l ? l.push(x) : R.goals.set(gt[i], [x]); }
    for (let tm = 0; tm < N2; tm++) {
      const s = R.slot.subarray(tm * 11, tm * 11 + 11); R.fk[tm] = Array.from(s).join(","); R.fn[tm] = formName(s);
      const c = tm & 1 ? R.a[tm >> 1] : R.h[tm >> 1]; if (c >= 0) { const l = R.by.get(c); l ? l.push(tm) : R.by.set(c, [tm]); }
    }
    prepReportScores();
  }
  // Ergebnisse an die Berichte hängen, sobald beides da ist
  function prepReportScores() {
    if (!R || !G) return;
    R.gf = new Int16Array(R.n * 2).fill(-1); R.game = new Int32Array(R.n).fill(-1); R.ofGame = new Map(); R.model = null;
    for (let i = 0; i < R.n; i++) { const g = G.key.get(`${R.d[i]}|${R.h[i]}|${R.a[i]}`); if (g === undefined) continue; R.game[i] = g; R.ofGame.set(g, i); R.gf[2 * i] = G.hg[g]; R.gf[2 * i + 1] = G.ag[g]; }
  }
  const tmSeason = (tm) => seasonOf(isoDay(R.d[tm >> 1]));
  const tmClub = (tm) => (tm & 1 ? R.a[tm >> 1] : R.h[tm >> 1]);
  const clubReports = (cl, y) => (R?.by.get(cl) || []).filter((tm) => y === null || tmSeason(tm) === y);
  const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : NaN);
  // Formationen einer Saison mit Bilanz und der meistgenutzten Elf
  function formations(cl, y) {
    const m = new Map();
    for (const tm of clubReports(cl, y)) {
      let f = m.get(R.fk[tm]); if (!f) m.set(R.fk[tm], (f = { key: R.fk[tm], name: R.fn[tm], slots: R.fk[tm].split(",").map(Number), tms: [], w: 0, d: 0, l: 0 }));
      f.tms.push(tm); const a = R.gf?.[tm] ?? -1, b = R.gf?.[tm ^ 1] ?? -1; if (a >= 0) a > b ? f.w++ : a === b ? f.d++ : f.l++;
    }
    return [...m.values()].sort((a, b) => b.tms.length - a.tms.length);
  }
  function usualEleven(f) {
    const cnt = f.slots.map(() => new Map());
    for (const tm of f.tms) f.slots.forEach((s, k) => { const p = R.pl[tm * 11 + k]; if (p >= 0) cnt[k].set(p, (cnt[k].get(p) || 0) + 1); });
    const all = []; cnt.forEach((m, k) => m.forEach((v, p) => all.push([v, k, p]))); all.sort((a, b) => b[0] - a[0]);
    const out = f.slots.map(() => null), used = new Set();
    for (const [v, k, p] of all) if (!out[k] && !used.has(p)) { out[k] = { p, n: v }; used.add(p); }
    return out;
  }
  function elevenPitch(slots, list, badge) {
    return `<div class="pitch"><span class="mid-line"></span>${slots.map((s, k) => { const x = list[k], b = BIT[s & 15]; return `<button class="spot" style="left:${slotX(s, slots)}%;top:${b[2]}%" ${x ? `data-player="${x.p}"` : "disabled"}>${x ? gimg("face", P.uniqueId[x.p], "sf") : ""}<b>${b[1]}</b>${x ? `<span class="pa">${badge(x)}</span><span class="pl">${esc(P.name[x.p])}</span>` : `<span class="pl">–</span>`}</button>`; }).join("")}</div>`;
  }

  /* Bester Elf: Zuordnung mit der höchsten Gesamtnote (Ungarische Methode) */
  function assign(cost) {
    const n = cost.length, m = cost[0].length, u = new Array(n + 1).fill(0), v = new Array(m + 1).fill(0), p = new Array(m + 1).fill(0), way = new Array(m + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      p[0] = i; let j0 = 0; const minv = new Array(m + 1).fill(Infinity), used = new Array(m + 1).fill(false);
      do {
        used[j0] = true; const i0 = p[j0]; let delta = Infinity, j1 = 0;
        for (let j = 1; j <= m; j++) if (!used[j]) { const c = cost[i0 - 1][j - 1] - u[i0] - v[j]; if (c < minv[j]) { minv[j] = c; way[j] = j0; } if (minv[j] < delta) { delta = minv[j]; j1 = j; } }
        for (let j = 0; j <= m; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
        j0 = j1;
      } while (p[j0] !== 0);
      do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
    }
    const out = new Array(n).fill(-1); for (let j = 1; j <= m; j++) if (p[j]) out[p[j] - 1] = j - 1; return out;
  }
  const STD = { "4-2-3-1": [0, 2, 3, 20, 36, 23, 39, 11, 12, 13, 14], "4-3-3": [0, 2, 3, 20, 36, 7, 26, 42, 11, 12, 14], "4-4-2": [0, 2, 3, 20, 36, 8, 9, 26, 42, 30, 46], "3-4-2-1": [0, 4, 20, 36, 5, 6, 23, 39, 29, 45, 14], "3-5-2": [0, 4, 20, 36, 5, 6, 7, 26, 42, 30, 46] };
  function clubStats(cl, y) {
    const m = new Map(); if (!S) return [];
    for (let i = 0; i < S.count; i++) { if (S.club[i] !== cl || S.kind[i] === 3 || (y !== null && S.season[i] !== y)) continue; let r = m.get(S.p[i]); if (!r) m.set(S.p[i], (r = { p: S.p[i], ...blankRow() })); add(r, i); }
    return [...m.values()];
  }
  function bestEleven(cl, y, slots) {
    const st = clubStats(cl, y).filter((r) => !Number.isNaN(rat(r))), top = Math.max(0, ...st.map((r) => r.apps)), min = Math.max(3, Math.round(top * 0.25));
    const c = st.filter((r) => r.apps >= min).sort((a, b) => rat(b) - rat(a)).slice(0, 45); if (c.length < 11) return { min, list: null };
    const started = new Map(); for (const tm of clubReports(cl, y)) for (let k = 0; k < 11; k++) { const p = R.pl[tm * 11 + k]; if (p >= 0) { const key = p + "|" + (R.slot[tm * 11 + k] & 15); started.set(key, (started.get(key) || 0) + 1); } }
    const cost = slots.map((s) => { const b = s & 15, k = BIT[b][0]; return c.map((r) => { const v = P.pos[k][r.p], pl = started.get(r.p + "|" + b) || 0; return -rat(r) + (pl >= 2 || v >= 18 ? 0 : v >= 15 ? 0.08 : v >= 10 ? 0.4 : 60); }); });
    const got = assign(cost);
    return { min, list: got.map((j, k) => (j < 0 || cost[k][j] > 30 ? null : { p: c[j].p, r: c[j] })) };
  }

  /* ---------- Gegnerplan: Regeln auf Teamwerten und Attributen der Stammelf ---------- */
  const COMP = { gkOne: ["one_on_ones"], gkAir: ["aerial_reach", "command_of_area"], gkShot: ["reflexes", "handling"], gkFeet: ["kicking", "passing", "first_touch"], cbPace: ["acceleration", "pace"], cbAir: ["jumping_reach", "heading"], cbBall: ["composure", "first_touch", "passing"], cbDef: ["tackling", "marking", "positioning"], fbPace: ["acceleration", "pace"], fbDef: ["tackling", "marking", "positioning"], cmDef: ["tackling", "positioning", "work_rate"], cmBall: ["passing", "vision", "composure"], wgPace: ["acceleration", "pace", "dribbling"], stPace: ["acceleration", "pace"], stAir: ["jumping_reach", "heading"], stFin: ["finishing", "composure"], allSta: ["stamina", "work_rate"], allCon: ["concentration", "decisions"] };
  const GRP = { gk: [0], cb: [4], fb: [2, 3, 5, 6], cm: [7, 10], wg: [8, 9, 11, 12], st: [14], all: Object.keys(BIT).map(Number) };
  function profile(cl, y) {
    let tms = clubReports(cl, y), wide = false; if (tms.length < 4) { const more = clubReports(cl, null).slice(-12); if (more.length > tms.length) { tms = more; wide = true; } }
    if (tms.length < 3) return null;
    const o = { n: tms.length, wide, tms }, f = R.f, pair = (k) => [mean(tms.map((t) => f[k][t])), mean(tms.map((t) => f[k][t ^ 1]))], pct = (a, b, o2) => { let x = 0, z = 0; tms.forEach((t) => { const u = o2 ? t ^ 1 : t; x += f[a][u]; z += f[b][u]; }); return z ? (100 * x) / z : NaN; };
    [o.xg, o.xga] = pair("expected_goals"); [o.shots, o.shotsA] = pair("shots"); [o.poss] = pair("possession"); [o.cross, o.crossA] = pair("crosses_attempted"); [o.corn, o.cornA] = pair("corners"); [o.fouls] = pair("fouls_made"); [o.ccc, o.cccA] = pair("clear_cut_chances"); [o.ft] = pair("final_third_passes"); [o.yel] = pair("yellow_cards");
    o.air = pct("headers_won", "aerial_challenges_attempted"); o.passPct = pct("passes_completed", "passes_attempted"); o.tack = pct("tackles_completed", "tackles_attempted");
    const sum = {}; for (const k in COMP) sum[k] = [0, 0];
    for (const t of tms) for (let k = 0; k < 11; k++) { const p = R.pl[t * 11 + k]; if (p < 0) continue; const b = R.slot[t * 11 + k] & 15; for (const key in COMP) if (GRP[key.replace(/[A-Z].*/, "")].includes(b)) { sum[key][0] += mean(COMP[key].map((a) => P.attr[a][p])); sum[key][1]++; } }
    for (const k in COMP) o[k] = sum[k][1] ? sum[k][0] / sum[k][1] : NaN;
    return o;
  }
  const profCache = new Map();
  function peers(cl, y) {
    const key = cl + "|" + y; if (profCache.has(key)) return profCache.get(key);
    const lg = leagueOf(cl, y); let list = lg === null ? [] : (TB.by.get(`${lg}|${y}`) || []).map((i) => TB.club[i]), label = lg === null ? "" : compLabel(lg);
    list = list.map((c) => [c, profile(c, y)]).filter((x) => x[1]);
    if (list.length < 6) { label = "Vereine mit ähnlichem Ruf"; list = [...R.by.keys()].filter((c) => CL.gender[c] === CL.gender[cl] && Math.abs(CL.rep[c] - CL.rep[cl]) < 600).sort((a, b) => Math.abs(CL.rep[a] - CL.rep[cl]) - Math.abs(CL.rep[b] - CL.rep[cl])).slice(0, 30).map((c) => [c, profile(c, y)]).filter((x) => x[1]); }
    if (!list.some((x) => x[0] === cl)) { const me = profile(cl, y); if (me) list.push([cl, me]); }
    const out = { label, list }; profCache.set(key, out); return out;
  }
  // Rang (1 = höchster Wert) und Anteil der Vereine, die darunter liegen
  function rankOf(pe, cl, k) { const v = pe.list.filter((x) => !Number.isNaN(x[1][k])).sort((a, b) => b[1][k] - a[1][k]), i = v.findIndex((x) => x[0] === cl); return i < 0 || v.length < 5 ? null : { r: i + 1, n: v.length, pct: 1 - i / (v.length - 1), val: v[i][1][k] }; }
  const WEAK = [
    ["cbPace", "Schnelle Stürmer hinter die Kette schicken", "Pässe in die Tiefe, Stürmer auf Angreifen stellen. Ihre Innenverteidiger sind langsam", 1],
    ["cbAir", "Hohe Flanken auf einen kopfballstarken Stürmer", "Außenverteidiger aufrücken lassen, früh flanken. Ihre Innenverteidiger sind schwach in der Luft", 1],
    ["cbBall", "Ihren Aufbau hoch pressen", "Höhere Angriffslinie, kurze Abstöße verhindern. Ihre Innenverteidiger sind unsicher am Ball", 1],
    ["cbDef", "Im Strafraum ins Dribbling gehen", "Bewegliche Spieler zentral einsetzen. Ihre Innenverteidiger sind schwach im Zweikampf und Stellungsspiel", 1],
    ["fbPace", "Über die Flügel ins Eins gegen eins", "Schnelle Außenstürmer breit stellen. Ihre Außenverteidiger sind langsam", 1],
    ["fbDef", "Das Spiel auf die Außen verlagern", "Außen überladen und in den Rücken spielen. Ihre Außenverteidiger verteidigen schwach", 1],
    ["cmDef", "Zwischen den Linien spielen", "Einen offensiven Mittelfeldspieler aufbieten. Ihr zentrales Mittelfeld sichert schlecht ab", 1],
    ["cmBall", "Ihr Zentrum zustellen und pressen", "Gegnerische Sechser eng decken. Ihr Mittelfeld ist schwach im Passspiel", 1],
    ["gkOne", "Steilpässe statt Distanzschüsse", "Abschlüsse im Eins gegen eins suchen. Ihr Torwart ist da schwach", 1],
    ["gkAir", "Ecken und Flanken dicht ans Tor", "Ecken auf den Fünfmeterraum ziehen. Ihr Torwart ist bei hohen Bällen schwach", 1],
    ["gkShot", "Früh und oft abschließen", "Schüsse aus guter Lage nehmen und nachsetzen. Reflexe und Fangsicherheit des Torwarts sind schwach", 1],
    ["gkFeet", "Den Torwart anlaufen", "Kurze Abstöße verhindern, Stürmer pressen lassen. Der Torwart ist am Ball schwach", 1],
    ["allSta", "Tempo hochhalten, spät nachlegen", "Hohes Tempo, frische Offensivkräfte ab der 60. Minute. Ausdauer und Einsatz sind niedrig", 1],
    ["allCon", "In der Schlussphase Druck machen", "Konzentration und Entscheidungen der Stammelf sind schwach", 1],
    ["air", "Das Luftduell suchen", "Lange Bälle und Standards. Sie gewinnen wenige Kopfballduelle", 1, " %"],
    ["tack", "Dribbler einsetzen", "Mehr ins Dribbling gehen. Sie gewinnen wenige Zweikämpfe", 1, " %"],
    ["xga", "Von Beginn an offensiv auftreten", "Sie lassen viele erwartete Gegentore zu", -1, " xG je Spiel"],
    ["cornA", "Ecken herausspielen", "Über außen bis zur Grundlinie. Sie lassen viele Ecken zu", -1, " je Spiel"],
    ["crossA", "Viel flanken", "Sie lassen viele Flanken zu", -1, " je Spiel"],
    ["fouls", "Freistöße provozieren", "Dribbler zwischen die Linien, Standards üben. Sie foulen oft", -1, " je Spiel"],
    ["cccA", "Geduldig bis zur klaren Chance spielen", "Sie lassen viele Großchancen zu", -1, " je Spiel"],
  ];
  const STRONG = [
    ["stPace", "Tiefer stehen und absichern", "Niedrigere Abwehrlinie, ein Innenverteidiger sichert. Ihre Stürmer sind sehr schnell"],
    ["wgPace", "Ihre Flügelspieler doppeln", "Außenverteidiger vorsichtiger stellen. Ihre Außen sind schnell und dribbelstark"],
    ["stAir", "Flanken früh unterbinden", "Kopfballstarke Innenverteidiger aufstellen. Ihre Stürmer sind stark in der Luft"],
    ["stFin", "Keine Abschlüsse im Strafraum zulassen", "Stürmer eng decken. Sie schließen sehr gut ab"],
    ["cross", "Flanken verhindern", "Auf die Außen drängen und doppeln. Sie flanken sehr oft", " je Spiel"],
    ["corn", "Ecken konzentriert verteidigen", "Kopfballstarke Spieler zurückholen. Sie erspielen viele Ecken", " je Spiel"],
    ["poss", "Auf Konter setzen", "Kompakter Mittelfeldblock, schnelles Umschalten. Sie haben viel Ballbesitz", " %"],
    ["xg", "Defensiv doppelt absichern", "Sie erspielen sich sehr viele Chancen", " xG je Spiel"],
    ["cmBall", "Ihr Zentrum eng machen", "Schmaler verteidigen, Spielmacher manndecken. Ihr Mittelfeld ist stark am Ball"],
    ["cbBall", "Nicht blind pressen", "Ihre Innenverteidiger spielen sich gut frei"],
    ["air", "Flach spielen", "Lange Bälle vermeiden. Sie gewinnen viele Kopfballduelle", " %"],
    ["allSta", "Kräfte einteilen", "Ihre Stammelf ist sehr ausdauernd"],
  ];
  const why = (pe, x, unit) => `${num(x.val, 1)}${unit ?? " von 20"}, Platz ${x.r} von ${x.n} (${esc(pe.label)})`;
  // Erwartete Tordifferenz aus Ruf und Heimvorteil, damit starke Vereine ihre Formation nicht besser aussehen lassen
  function formModel(gender) {
    R.model ||= {}; if (R.model[gender]) return R.model[gender];
    const pts = []; for (let i = 0; i < R.n; i++) { const h = R.h[i], a = R.a[i]; if (h < 0 || a < 0 || R.gf[2 * i] < 0 || CL.gender[h] !== gender || CL.rep[h] < 0 || CL.rep[a] < 0) continue; pts.push([(CL.rep[h] - CL.rep[a]) / 1000, R.gf[2 * i] - R.gf[2 * i + 1], i]); }
    const mx = mean(pts.map((p) => p[0])), my = mean(pts.map((p) => p[1])), b = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / (pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0) || 1), a = my - b * mx, m = new Map();
    for (const [x, y, i] of pts) { const res = y - a - b * x; for (const [tm, v] of [[2 * i, res], [2 * i + 1, -res]]) { const k = R.fn[tm] + ">" + R.fn[tm ^ 1], e = m.get(k) || [0, 0]; e[0] += v; e[1]++; m.set(k, e); } }
    return (R.model[gender] = m);
  }
  function counters(cl, main) {
    const m = formModel(CL.gender[cl]), out = [];
    m.forEach(([s, n], k) => { const [f, g] = k.split(">"); if (g === main && n >= 25) out.push({ f, n, v: s / n, sh: s / (n + 30), se: 1.7 / Math.sqrt(n) }); });
    return out.sort((a, b) => b.sh - a.sh);
  }
  function plan(cl, y) {
    const pe = peers(cl, y), me = pe.list.find((x) => x[0] === cl)?.[1]; if (!me) return null;
    // Gegner aus anderen Ligen: Attribute an der eigenen Liga messen, Teamwerte an ihrer
    let pa = pe; const o = own();
    if (o >= 0 && o !== cl && CL.gender[o] === CL.gender[cl] && leagueOf(o, y) !== leagueOf(cl, y)) { const mine = peers(o, y); if (mine.list.length >= 6) pa = { label: mine.label, list: mine.list.some((x) => x[0] === cl) ? mine.list : [...mine.list, [cl, me]] }; }
    // Ein Attributmittel ab 13,5 ist auch dann keine Schwäche, wenn andere noch besser sind
    const weak = WEAK.map(([k, t, h, dir, unit]) => { const at = k in COMP, pool = at ? pa : pe, x = rankOf(pool, cl, k); if (!x || (at && x.val >= 13.5)) return null; const s = dir > 0 ? 1 - x.pct : x.pct; return { t, h, s, w: why(pool, x, unit) }; }).filter((x) => x && x.s >= 0.64).sort((a, b) => b.s - a.s);
    const strong = STRONG.map(([k, t, h, unit]) => { const pool = k in COMP ? pa : pe, x = rankOf(pool, cl, k); return x && { t, h, s: x.pct, w: why(pool, x, unit) }; }).filter((x) => x && x.s >= 0.7).sort((a, b) => b.s - a.s);
    return { pe, me, weak: weak.slice(0, 5), strong: strong.slice(0, 4) };
  }
  // Punkte je Spiel in einer Auswahl von Pflichtspielen
  function ppg(cl, list) { let p = 0; for (const i of list) { const home = G.h[i] === cl, a = home ? G.hg[i] : G.ag[i], b = home ? G.ag[i] : G.hg[i]; p += a > b ? 3 : a === b ? 1 : 0; } return list.length ? p / list.length : NaN; }
  const gameSeason = (i) => seasonOf(isoDay(G.d[i]));
  const clubGames = (cl, y) => (G?.by.get(cl) || []).filter((i) => y === null || gameSeason(i) === y);

  /* ---------- Vereinsseite ---------- */
  let vf = { club: -1, season: null, tab: "uebersicht", metric: "goals", form: "", where: "", shown: 15 }, trail = [];
  function openClub(i, tab) {
    if (i < 0) return;
    trail.push(current === "verein" ? { view: "verein", vf: { ...vf }, y: scrollY } : { view: current, y: scrollY }); if (trail.length > 30) trail.shift();
    vf = { club: i, season: null, tab: tab || "uebersicht", metric: "goals", form: "", where: "", shown: 15 }; go("verein");
  }
  function goBack() { const t = trail.pop() || { view: "home", y: 0 }; if (t.vf) vf = t.vf; go(t.view); scrollTo(0, t.y); }
  const VTABS = [["uebersicht", "Übersicht"], ["scorer", "Topscorer"], ["plan", "Taktik und Gegnerplan"], ["elf", "Beste Elf"], ["spiele", "Spielhistorie"], ["kader", "Kader"]];
  const SC = { goals: ["Tore", (r) => r.goals, (r) => r.goals], assists: ["Vorlagen", (r) => r.assists, (r) => r.assists], ga: ["Tore + Vorlagen", (r) => r.goals + r.assists, (r) => r.goals + r.assists], rating: ["Note", (r) => (r.apps >= 5 ? rat(r) : NaN), (r) => num(rat(r), 2)] };
  function scorerList(cl, y, metric, n) {
    const [, val, show] = SC[metric], l = clubStats(cl, y).filter((r) => val(r) > 0).sort((a, b) => val(b) - val(a) || a.min - b.min).slice(0, n); if (!l.length) return `<p class="sub">Keine Einsätze in dieser Saison.</p>`;
    const lo = metric === "rating" ? 6 : 0, mx = val(l[0]) - lo || 1;
    return `<ol class="lead sm">${l.map((r, k) => `<li data-player="${r.p}" data-tip="${esc(`${P.name[r.p]}\n${r.apps} Spiele, ${r.goals} Tore, ${r.assists} Vorlagen, Note ${num(rat(r), 2)}`)}"><span class="no">${k + 1}</span><div>${plink(r.p)}<div class="sub">${r.apps} Spiele${P.club[r.p] !== cl ? ` · jetzt ${esc(club(P.club[r.p]))}` : ""}</div></div><div class="track"><i style="--w:${Math.max(2, (100 * (val(r) - lo)) / mx)}%"></i></div><span class="val">${show(r)}</span></li>`).join("")}</ol>`;
  }
  function matchRow(i, cl) {
    const home = G.h[i] === cl, a = home ? G.hg[i] : G.ag[i], b = home ? G.ag[i] : G.hg[i], k = a > b ? "w" : a < b ? "l" : "d", opp = home ? G.a[i] : G.h[i], rp = R?.ofGame?.get(i), me = rp === undefined ? -1 : 2 * rp + (home ? 0 : 1);
    const sc = (tm) => (R.goals.get(tm) || []).map(([p, n]) => `${p >= 0 ? plink(p) : "Unbekannt"}${n > 1 ? ` (${n})` : ""}`).join(", ") || "keine";
    const bar = (n, f, d = 0, unit = "") => { const x = R.f[f][me], z = R.f[f][me ^ 1], s = x + z || 1; return `<div class="duel"><b>${num(x, d)}${unit}</b><span class="sub">${n}</span><b>${num(z, d)}${unit}</b><div class="duelbar"><i style="width:${(100 * x) / s}%"></i><u style="width:${(100 * z) / s}%"></u></div></div>`; };
    const head = `<span class="res ${k}">${k === "w" ? "S" : k === "l" ? "N" : "U"}</span><span class="mdate">${dayStr(G.d[i])}</span><span class="mopp"><span class="sub">${home ? "gegen" : "bei"}</span> ${opp >= 0 ? clink(opp) : "Unbekannt"}<span class="sub"> · ${esc(compLabel(G.c[i]))}</span></span>${me >= 0 ? `<span class="sub mform">${R.fn[me]} gegen ${R.fn[me ^ 1]}</span>` : `<span class="mform"></span>`}<b class="mscore">${a}:${b}</b>`;
    if (me < 0) return `<div class="match"><div class="mhead">${head}</div></div>`;
    return `<details class="match"><summary class="mhead">${head}</summary><div class="mbody"><div><p><b>Torschützen:</b> ${sc(me)}</p><p class="sub">Gegner: ${sc(me ^ 1)}</p></div><div>${bar("Ballbesitz", "possession", 0, " %")}${bar("Erwartete Tore", "expected_goals", 2)}${bar("Schüsse", "shots")}${bar("Ecken", "corners")}${bar("Flanken", "crosses_attempted")}</div></div></details>`;
  }
  const recCard = (x, cls) => `<div class="rec ${cls}"><b>${esc(x.t)}</b><p>${esc(x.h)}.</p><span class="sub">${x.w}</span></div>`;
  function tacticPanel(cl, y, compact) {
    let used = y, f = formations(cl, y); if (!f.length) { used = null; f = formations(cl, null); }
    if (!f.length) return R ? `<p class="sub">Für diesen Verein enthält der Spielstand keine Spielberichte, deshalb ist keine Formation bekannt.</p>` : missing("reports");
    const total = f.reduce((s, x) => s + x.tms.length, 0), el = usualEleven(f[0]), max = f[0].tms.length;
    return `${elevenPitch(f[0].slots, el, (x) => x.n)}<p><b>${f[0].name}</b> in ${f[0].tms.length} von ${total} Spielen${used === null ? " (alle Saisons)" : ""}. ${esc(formDetail(f[0].slots))}.</p>${compact ? `<p class="sub">Die Zahl zeigt die Startelfeinsätze auf der Position.</p>` : `<div class="recbars">${f.slice(0, 6).map((x) => `<div data-tip="${x.w} Siege, ${x.d} Remis, ${x.l} Niederlagen"><span>${x.name} <span class="sub">${esc(formDetail(x.slots))}</span></span><i style="width:${(100 * x.tms.length) / max}%"></i><b>${x.tms.length}</b></div>`).join("")}</div><p class="sub">Die Zahl auf dem Feld zeigt die Startelfeinsätze auf der Position. Grundlage sind Aufstellungen aus ${total} Spielberichten.</p>`}`;
  }
  views.verein = (el) => {
    const cl = vf.club, seasons = S ? S.seasons : [seasonOf(D.meta.date)]; vf.season ??= seasons[0]; const y = vf.season, mine = cl === own();
    const lg = leagueOf(cl, y), rows = lg === null ? null : TB.by.get(`${lg}|${y}`), at = rows ? rows.findIndex((i) => TB.club[i] === cl) : -1, tr = at >= 0 ? rows[at] : -1;
    let boss = -1; if (T) for (let i = 0; i < T.count; i++) if (T.club[i] === cl && T.job[i] === "manager" && T.slot[i] <= 0 && (boss < 0 || T.human[i] || (T.ca[i] > T.ca[boss] && !T.human[boss]))) boss = i;
    const last = clubGames(cl, null).slice(-5);
    el.innerHTML = `<section class="hero turf">${logo(cl).replace('class="g lg"', 'class="g crest"')}<div><p><button class="btn" id="vBack">Zurück</button></p><h1>${esc(CL.full[cl] || CL.name[cl])}</h1><p>${esc(nat(CL.nation[cl]))}${lg !== null ? ` · ${esc(compLabel(lg))}${at >= 0 ? `, Platz ${at + 1}` : ""}` : ""}${boss >= 0 ? ` · Trainer <button class="link inv" data-staff="${boss}">${esc(T.name[boss])}</button>` : ""}</p></div><div class="nums">${tr >= 0 ? `<div><b>${TB.w[tr]}–${TB.d[tr]}–${TB.l[tr]}</b>Liga ${seasonName(y)}</div><div><b>${TB.gf[tr]}:${TB.ga[tr]}</b>Tore</div>` : ""}${last.length ? `<div><b class="formrow">${last.map((i) => { const h = G.h[i] === cl, a = h ? G.hg[i] : G.ag[i], b = h ? G.ag[i] : G.hg[i]; return `<span class="res ${a > b ? "w" : a < b ? "l" : "d"}">${a > b ? "S" : a < b ? "N" : "U"}</span>`; }).join("")}</b>Letzte fünf Spiele</div>` : ""}</div></section>
      <div class="head">${seg("vTab", VTABS, vf.tab, "Bereich")}${seg("vSea", seasons.map((s) => [s, seasonName(s)]), y, "Saison")}</div><div id="vBody" style="display:grid;gap:20px"></div>`;
    $("vBack").onclick = goBack;
    const draw = () => vBody($("vBody"), cl, vf.season, mine);
    onSeg("vTab", (v) => { vf.tab = v; draw(); }); onSeg("vSea", (v) => { vf.season = +v; vf.form = ""; go("verein"); });
    draw();
  };
  function vBody(el, cl, y, mine) {
    const ready = TB && C, tab = vf.tab;
    if (tab === "uebersicht") {
      const p = R && G && ready ? plan(cl, y) : null, fm = formations(cl, y)[0] || formations(cl, null)[0], be = S ? bestEleven(cl, y, fm ? fm.slots : STD["4-3-3"]) : null, gm = clubGames(cl, y).slice(-6).reverse();
      el.innerHTML = `<div class="grid"><section class="panel c4"><div class="ph"><h3>Meistgenutzte Taktik</h3><button class="btn" data-vt="plan">Details</button></div>${tacticPanel(cl, y, true)}</section>
        <section class="panel c4"><div class="ph"><h3>${mine ? "So könnten Gegner dich angreifen" : "So spielst du gegen sie"}</h3><button class="btn" data-vt="plan">Alles</button></div>${p ? [...p.weak.slice(0, 3).map((x) => recCard(x, "up")), ...p.strong.slice(0, 2).map((x) => recCard(x, "warn"))].join("") || `<p class="sub">Keine auffälligen Schwächen im Vergleich zu ${esc(p.pe.label)}.</p>` : pending("reports") || pending("fixtures") || pending("competitions") ? missing("reports") : `<p class="sub">Zu wenige Spielberichte für eine Empfehlung.</p>`}</section>
        <section class="panel c4"><div class="ph"><h3>Topscorer ${seasonName(y)}</h3><button class="btn" data-vt="scorer">Alle Saisons</button></div>${S ? scorerList(cl, y, "goals", 8) : missing("stats")}</section>
        <section class="panel c8"><div class="ph"><h3>Letzte Spiele</h3><button class="btn" data-vt="spiele">Spielhistorie</button></div>${gm.length ? gm.map((i) => matchRow(i, cl)).join("") : G ? `<p class="sub">Keine Pflichtspiele in dieser Saison.</p>` : missing("fixtures")}</section>
        <section class="panel c4"><div class="ph"><h3>Beste Elf ${seasonName(y)}</h3><button class="btn" data-vt="elf">Details</button></div>${be?.list ? elevenPitch(fm ? fm.slots : STD["4-3-3"], be.list, (x) => num(rat(x.r), 2)) : S ? `<p class="sub">Zu wenige bewertete Spieler in dieser Saison.</p>` : missing("stats")}</section></div>`;
    } else if (tab === "scorer") {
      if (!S) return void (el.innerHTML = missing("stats"));
      el.innerHTML = `<div class="chips" id="vMet" role="group" aria-label="Kategorie">${Object.entries(SC).map(([k, v]) => `<button class="chip" data-m="${k}" aria-pressed="${vf.metric === k}">${v[0]}</button>`).join("")}</div><div class="grid">${S.seasons.slice(0, 6).map((s) => `<section class="panel c6"><h3>${seasonName(s)}${s === S.current ? " (läuft)" : ""}</h3>${scorerList(cl, s, vf.metric, 10)}</section>`).join("")}${S.seasons.length > 1 ? `<section class="panel c12"><h3>Alle Saisons deiner Karriere</h3>${scorerList(cl, null, vf.metric, 12)}</section>` : ""}</div>`;
      $("vMet").onclick = (e) => { if (e.target.dataset.m) { vf.metric = e.target.dataset.m; vBody(el, cl, y, mine); } };
    } else if (tab === "plan") {
      if (!R || !G || !ready) return void (el.innerHTML = missing(!R ? "reports" : !G ? "fixtures" : "competitions"));
      const p = plan(cl, y), f = formations(cl, y)[0] || formations(cl, null)[0], ct = f ? counters(cl, f.name) : [], of = own() >= 0 && !mine ? formations(own(), y)[0] : null;
      const opp = new Map(); for (const tm of clubReports(cl, null)) { const a = R.gf[tm], b = R.gf[tm ^ 1]; if (a < 0) continue; const e = opp.get(R.fn[tm ^ 1]) || [0, 0]; e[0] += b > a ? 3 : a === b ? 1 : 0; e[1]++; opp.set(R.fn[tm ^ 1], e); }
      const dir = [...opp].filter((x) => x[1][1] >= 3).map(([n, [s, c]]) => ({ n, c, v: s / c })).sort((a, b) => b.v - a.v).slice(0, 5);
      const gl = clubGames(cl, y), home = ppg(cl, gl.filter((i) => G.h[i] === cl)), away = ppg(cl, gl.filter((i) => G.a[i] === cl));
      const st = S ? clubStats(cl, y) : [], key = [...st].sort((a, b) => b.goals + b.assists - a.goals - a.assists)[0], play = [...st].sort((a, b) => b.kp - a.kp)[0];
      const pers = []; if (key && key.goals + key.assists > 2) pers.push({ t: `${P.name[key.p]} eng decken`, h: "Mannorientiert decken und auf den schwachen Fuß drängen", w: `${key.goals} Tore und ${key.assists} Vorlagen in ${key.apps} Spielen, schwächerer Fuß: ${P.left[key.p] < P.right[key.p] ? "links" : P.left[key.p] > P.right[key.p] ? "rechts" : "keiner"}` }); if (play && play.kp > 5 && play.p !== key?.p) pers.push({ t: `${P.name[play.p]} unter Druck setzen`, h: "Immer pressen, Passwege zustellen", w: `${play.kp} Schlüsselpässe in ${play.apps} Spielen` });
      const style = p ? [["poss", "Ballbesitz", " %"], ["xg", "Erwartete Tore", ""], ["xga", "Erwartete Gegentore", ""], ["shots", "Schüsse", ""], ["cross", "Flanken", ""], ["corn", "Ecken", ""], ["air", "Kopfballduelle gewonnen", " %"], ["passPct", "Passquote", " %"], ["fouls", "Fouls", ""]].map(([k, n, u]) => [n, rankOf(p.pe, cl, k), u]).filter((x) => x[1]) : [];
      const fx = (v) => `${v > 0 ? "+" : ""}${num(v, 2)}`;
      el.innerHTML = `<div class="grid"><section class="panel c4"><h3>Meistgenutzte Taktik</h3>${tacticPanel(cl, y, false)}${mine && D.ownTactics?.length ? `<p class="sub">Deine gespeicherten Taktiken: ${D.ownTactics.map((t) => esc(t.name)).join(", ")}</p>` : ""}</section>
        <div class="c8" style="display:grid;gap:18px;align-content:start"><div class="grid"><section class="panel c6"><h3>${mine ? "So könnten Gegner dich angreifen" : "Hier angreifen"}</h3>${p?.weak.map((x) => recCard(x, "up")).join("") || `<p class="sub">Keine auffälligen Schwächen gefunden. Setze auf deine eigenen Stärken.</p>`}</section><section class="panel c6"><h3>${mine ? "Darauf müssen Gegner achten" : "Darauf achten"}</h3>${[...(p?.strong || []), ...pers].map((x) => recCard(x, "warn")).join("") || `<p class="sub">Keine auffälligen Stärken gefunden.</p>`}</section></div>
        <section class="panel"><h3>Welche Formation passt gegen ${f ? f.name : "sie"}?</h3>${ct.length ? `<p>${ct[0].sh > 0.1 && ct[0].v > ct[0].se ? `Am besten schneidet <b>${ct[0].f}</b> ab: ${fx(ct[0].v)} Tore je Spiel gegenüber der Erwartung (${ct[0].n} Spiele).` : `<b>Keine Formation ist klar im Vorteil.</b> Vorn liegt ${ct[0].f} mit ${fx(ct[0].v)} Toren je Spiel gegenüber der Erwartung, das kann aber Zufall sein.`}${of ? (() => { const me = ct.find((x) => x.f === of.name); return me ? ` Dein ${of.name} liegt bei ${fx(me.v)} (${me.n} Spiele).` : ` Für dein ${of.name} gibt es dagegen zu wenige Spiele.`; })() : ""}</p><div class="recbars">${ct.slice(0, 6).map((x) => `<div data-tip="${x.n} Spiele, Unsicherheit ± ${num(x.se, 2)}"><span>${x.f} <span class="sub">${x.n} Spiele</span></span><i style="width:${Math.max(1, Math.min(100, 50 + 100 * x.sh))}%"></i><b>${fx(x.v)}</b></div>`).join("")}</div><p class="sub">Aus allen Spielberichten. Die Erwartung berücksichtigt den Ruf beider Vereine und den Heimvorteil. Wenige Spiele zählen schwächer, die Balkenmitte steht für genau die Erwartung.</p>` : `<p class="sub">Zu wenige Spiele gegen diese Formation.</p>`}${dir.length ? `<h3>Direkt gegen ${esc(CL.name[cl])}</h3><div class="recbars">${dir.map((x) => `<div data-tip="${x.c} Spiele"><span>${x.n} <span class="sub">${x.c} Spiele</span></span><i style="width:${Math.max(2, (100 * x.v) / 3)}%"></i><b>${num(x.v, 1)}</b></div>`).join("")}</div><p class="sub">Punkte je Spiel ihrer Gegner mit dieser Formation, über alle Saisons mit Spielberichten.</p>` : ""}</section>
        <section class="panel"><h3>Spielstil im Vergleich${p ? ` (${esc(p.pe.label)})` : ""}</h3>${style.length ? `<div class="attrs">${style.map(([n, x, u]) => `<div class="ab" data-tip="Platz ${x.r} von ${x.n}"><span>${n}<br><span class="sub">${num(x.val, 1)}${u} · Platz ${x.r} von ${x.n}</span></span><i style="--v:${100 * x.pct}"></i><b></b></div>`).join("")}</div>` : `<p class="sub">Zu wenige Spielberichte.</p>`}${Number.isNaN(home) && Number.isNaN(away) ? "" : `<p>Zu Hause <b>${num(home, 2)}</b> Punkte je Spiel, auswärts <b>${num(away, 2)}</b>.</p>`}</section></div></div>
        ${p && p.me.n < 6 ? `<p><b>Nur ${p.me.n} Spielberichte:</b> Die Empfehlungen sind hier unsicher.</p>` : ""}<p class="sub">Die Empfehlungen vergleichen ${p ? p.me.n : 0} Spielberichte${p?.me.wide ? " (auch aus der Vorsaison)" : ""} und die Attribute der eingesetzten Spieler mit anderen Vereinen. Spielanweisungen wie Mentalität oder Pressinghöhe der Gegner sind nicht bekannt.</p>`;
    } else if (tab === "elf") {
      if (!S) return void (el.innerHTML = missing("stats"));
      const fs = formations(cl, y), opts = new Map(); fs.forEach((x) => { if (!opts.has(x.name)) opts.set(x.name, x.slots); }); Object.entries(STD).forEach(([n, s]) => { if (!opts.has(n)) opts.set(n, s); });
      if (!opts.has(vf.form)) vf.form = [...opts.keys()][0];
      const slots = opts.get(vf.form), b = bestEleven(cl, y, slots), on = new Set((b.list || []).filter(Boolean).map((x) => x.p)), bench = clubStats(cl, y).filter((r) => r.apps >= b.min && !on.has(r.p) && !Number.isNaN(rat(r))).sort((p, q) => rat(q) - rat(p)).slice(0, 8);
      el.innerHTML = `<div class="tools"><div class="f">Formation${seg("vForm", [...opts.keys()].map((n) => [n, n]), vf.form, "Formation")}</div></div><div class="talent"><div>${b.list ? elevenPitch(slots, b.list, (x) => num(rat(x.r), 2)) : `<div class="empty">Zu wenige bewertete Spieler in dieser Saison.</div>`}</div><div class="panel"><h3>Beste Elf ${seasonName(y)} nach Note</h3>${b.list ? `<p class="sub">Ab ${b.min} Pflichtspielen. Jeder Spieler steht auf einer Position, die er beherrscht oder in der Saison gespielt hat.${vf.form === fs[0]?.name ? " Formation: die meistgenutzte der Saison." : ""} Im Schnitt ${num(mean(b.list.filter(Boolean).map((x) => rat(x.r))), 2)}.</p><ul class="list">${b.list.map((x, k) => (x ? `<li data-player="${x.p}">${shirt(x.p, BIT[slots[k] & 15][1])}<div class="who">${plink(x.p)}<div class="sub">${x.r.apps} Spiele, ${x.r.goals} Tore, ${x.r.assists} Vorlagen</div></div><span class="val">${num(rat(x.r), 2)}</span></li>` : "")).join("")}</ul><h3>Knapp dahinter</h3><ul class="list">${bench.map((r) => `<li data-player="${r.p}">${shirt(r.p)}<div class="who">${plink(r.p)}<div class="sub">${r.apps} Spiele</div></div><span class="val">${num(rat(r), 2)}</span></li>`).join("")}</ul>` : ""}</div></div>`;
      onSeg("vForm", (v) => { vf.form = v; vBody(el, cl, y, mine); });
    } else if (tab === "spiele") {
      if (!G) return void (el.innerHTML = missing("fixtures"));
      let l = clubGames(cl, y).slice().reverse(); if (vf.where) l = l.filter((i) => (vf.where === "h" ? G.h[i] === cl : G.a[i] === cl));
      const r = { w: 0, d: 0, l: 0 }; l.forEach((i) => { const h = G.h[i] === cl, a = h ? G.hg[i] : G.ag[i], b = h ? G.ag[i] : G.hg[i]; r[a > b ? "w" : a < b ? "l" : "d"]++; });
      el.innerHTML = `<div class="ph">${seg("vWhere", [["", "Alle"], ["h", "Heim"], ["a", "Auswärts"]], vf.where, "Spielort")}<span class="sub">${l.length} Pflichtspiele: ${r.w} Siege, ${r.d} Remis, ${r.l} Niederlagen</span></div><div class="panel">${l.length ? `<span class="wdl"><i style="flex:${r.w}"></i><u style="flex:${r.d}"></u><s style="flex:${r.l}"></s></span>${l.slice(0, vf.shown).map((i) => matchRow(i, cl)).join("")}${l.length > vf.shown ? `<div class="pager"><button class="btn" id="vMore">Weitere Spiele anzeigen</button></div>` : ""}` : `<p class="sub">Keine Pflichtspiele in dieser Auswahl.</p>`}</div><p class="sub">Aufklappbare Spiele haben einen Spielbericht mit Torschützen, Formationen und Werten. Testspiele fehlen hier.</p>`;
      onSeg("vWhere", (v) => { vf.where = v; vf.shown = 15; vBody(el, cl, y, mine); }); if ($("vMore")) $("vMore").onclick = () => { vf.shown += 20; vBody(el, cl, y, mine); };
    } else {
      const sq = []; for (let i = 0; i < P.count; i++) if (P.club[i] === cl && P.slot[i] <= 0) sq.push(i); sq.sort((a, b) => P.ca[b] - P.ca[a]);
      el.innerHTML = sq.length ? `${mine ? `<div><button class="btn primary" data-go="kader">Zum Kaderplaner</button></div>` : ""}<div class="cards">${sq.slice(0, 60).map((i) => pcard(i)).join("")}</div>` : `<div class="empty">Keine Spieler bekannt.</div>`;
    }
    el.querySelectorAll("[data-vt]").forEach((b) => (b.onclick = () => { vf.tab = b.dataset.vt; go("verein"); }));
  }

  /* ---------- Kaderplaner ---------- */
  let kp = { slot: 0, h: 0, age: 32 };
  function planStore() { const all = store.get("scoutbuch.plan", {}), k = own() >= 0 ? CL.uq[own()] : "", p = all[k] || {}; return { tactic: "", roles: {}, out: [], renew: false, list: true, budget: null, ...p, save() { const a = store.get("scoutbuch.plan", {}), { save, ...rest } = this; a[k] = rest; store.set("scoutbuch.plan", a); } }; }
  const TKEY = (code) => BIT[code & 15][0];
  // Taktiken: zuerst die gespeicherten aus dem Spiel mit ihren Rollen, dann die meistgenutzte, dann Standardformationen
  function tacticList() {
    const out = [];
    (D.ownTactics || []).forEach((t, n) => {
      if (t.slots?.length !== 11) return; const b = t.slots.map((s) => BIT[s[0]] ? s[0] : undefined); if (b.some((x) => x === undefined)) return;
      const cnt = {}, seen = {}; b.forEach((x) => (cnt[x] = (cnt[x] || 0) + 1));
      // Das Spiel führt die Plätze von rechts nach links
      const code = b.map((x) => { const k = (seen[x] = (seen[x] || 0) + 1) - 1; return SIDE_X[x] !== undefined || !x ? x : x + 16 * (cnt[x] === 1 ? 0 : cnt[x] === 2 ? [2, 1][k] : [2, 0, 1][k] ?? 0); });
      out.push({ key: "t:" + t.name, name: t.name || "Taktik " + (n + 1), slots: t.slots.map((s, k) => { const pos = TKEY(code[k]), known = ROLE_GAME[s[1]], op = BIT[s[2]] ? BIT[s[2]][0] : null, ok = ROLE_GAME[s[3]]; return { code: code[k], pos, role: known && ROLE.get(known).pos.includes(pos) ? known : ok && ROLE.get(ok).pos.includes(pos) ? ok : ROLE_OF[pos], known: !!(known || ok), out: op && op !== pos ? { pos: op, role: ok && ROLE.get(ok).pos.includes(op) ? ok : ROLE_OF[op] } : null }; }) });
    });
    const std = (key, name, codes) => ({ key, name, slots: codes.map((c) => ({ code: c, pos: TKEY(c), role: ROLE_OF[TKEY(c)], known: false, out: null })) });
    const f = own() >= 0 ? formations(own(), S?.current ?? null)[0] || formations(own(), null)[0] : null;
    // Der Spielstand sagt nicht, welche Taktik gewählt ist: die zur meistgespielten Formation passende kommt nach vorn
    const shape = (codes) => codes.map((c) => c & 15).sort((x, y) => x - y).join(","), hit = f ? out.findIndex((x) => shape(x.slots.map((s) => s.code)) === shape(f.slots)) : -1;
    if (hit > 0) out.unshift(...out.splice(hit, 1)); else if (f && hit < 0) out.unshift(std("f", `${f.name} (meistgespielt)`, f.slots));
    for (const [n, c] of Object.entries(STD)) out.push(std("s:" + n, n, c));
    return out;
  }
  const summers = () => { const d = D.meta.date, y0 = +d.slice(0, 4) + (d.slice(5) >= "07-01" ? 1 : 0); return [0, 1, 2].map((n) => y0 + n); };
  const cutDay = (y) => Math.round(Date.UTC(y, 6, 1) / 864e5);
  function pool(h, ps, renew) {
    const o = own(), cut = h ? cutDay(h) : 0, out = new Set(ps.out), r = [];
    for (let i = 0; i < P.count; i++) {
      const here = P.club[i] === o, away = P.loanClub[i] === o && !here, inc = ps.list && shortlist[P.uniqueId[i]]?.stage === "2" && !here && !away;
      if (!(here || away || inc) || out.has(P.uniqueId[i])) continue;
      if (here && P.loan[i] && h && P.loanEnd[i] < cut) continue;
      if (away && (!h || P.loanEnd[i] >= cut)) continue;
      if (h && !inc && !P.loan[i] && !renew && P.end[i] > -32768 && P.end[i] < cut) continue;
      if (h && away && !renew && P.end[i] > -32768 && P.end[i] < cut) continue;
      r.push(i);
    }
    return r;
  }
  const LOW = -1000;
  function slotScore(i, s, years) {
    if (P.pos[s.pos][i] < 8 || (s.pos === "gk") !== (P.pos.gk[i] >= 10)) return LOW;
    let v = fit(i, s.role, s.pos); if (s.out && ROLE_OF[s.out.pos]) v = 0.65 * v + 0.35 * fit(i, s.out.role, s.out.pos);
    return v + lift(i, years);
  }
  const yearsTo = (h) => (h ? (cutDay(h) - yearDays()) / 365.25 : 0);
  // Als Ersatz (twice) darf ein Spieler zwei Positionen absichern, wenn er dort deutlich besser ist als der nächste
  function eleven(slots, list, years, taken, twice) {
    const c = list.filter((i) => !taken.has(i)), n = c.length; if (!n) return slots.map(() => null);
    const sc = slots.map((s) => c.map((i) => slotScore(i, s, years))), cost = sc.map((r) => [...r.map((v) => -v), ...(twice ? r.map((v) => 3 - v) : []), ...slots.map(() => 900)]);
    return assign(cost).map((j, k) => { const x = j % n; return j >= 0 && j < n * (twice ? 2 : 1) && sc[k][x] > LOW ? { p: c[x], v: sc[k][x] } : null; });
  }
  let rosterKey = "", roster = new Map();
  // Vergleich mit der Liga: je Verein der k-beste Spieler auf der Position in derselben Rolle
  function leagueClubs() {
    const o = own(); if (!TB || !C) return null; let y = S?.current ?? seasonOf(D.meta.date), lg = leagueOf(o, y); if (lg === null) lg = leagueOf(o, --y); if (lg === null) return null;
    const l = (TB.by.get(`${lg}|${y}`) || []).map((i) => TB.club[i]); if (l.length < 6) return null;
    const key = `${lg}|${y}`; if (rosterKey !== key) { rosterKey = key; roster = new Map(l.map((c) => [c, []])); for (let i = 0; i < P.count; i++) if (P.slot[i] <= 0 && roster.has(P.club[i])) roster.get(P.club[i]).push(i); }
    return { name: compLabel(lg), clubs: l.filter((c) => c !== o) };
  }
  function squadPlan(h, renew = null) {
    const ps = planStore(), all = tacticList(), t = all.find((x) => x.key === ps.tactic) || all[0], slots = t.slots.map((s, k) => { const r = ps.roles[t.key]?.[k]; return { ...s, ...(r && ROLE.get(r)?.pos.includes(s.pos) ? { role: r, set: true } : {}), k }; });
    const yrs = yearsTo(h), list = pool(h, ps, renew ?? ps.renew), taken = new Set(), take = (l) => (l.forEach((x) => x && taken.add(x.p)), l);
    const first = take(eleven(slots, list, yrs, taken)), second = take(eleven(slots, list, yrs, taken, true)), third = eleven(slots, list, yrs, taken), lg = leagueClubs();
    const info = slots.map((s, k) => {
      const a = first[k], b = second[k], nth = slots.filter((x, n) => x.pos === s.pos && n !== k && (first[n]?.v ?? LOW) > (a?.v ?? LOW)).length; let rank = null;
      if (lg && a) { const v = lg.clubs.map((c) => roster.get(c).filter((i) => P.pos[s.pos][i] >= 15).map((i) => slotScore(i, s, 0)).sort((x, y) => y - x)[nth]).filter((x) => x !== undefined).sort((x, y) => y - x); if (v.length >= 5) rank = { r: v.filter((x) => x > a.v).length + 1, n: v.length + 1, med: v[v.length >> 1] }; }
      const age = a ? ageAt(a.p) + yrs : 0, end = a ? daysLeft(a.p) : NaN, tags = [];
      if (!a) tags.push(["bad", "Unbesetzt"]);
      if (rank) rank.r > rank.n * 0.67 ? tags.push(["bad", "Verstärken"]) : rank.r <= Math.ceil(rank.n / 4) ? tags.push(["good", "Stark"]) : 0;
      if (a && !b) tags.push(["bad", "Kein Ersatz"]); else if (a && b && a.v - b.v > 7) tags.push(["mid", "Ersatz schwach"]);
      if (a && mine(a.p) && !P.loan[a.p] && end < 400 && (!h || ps.renew)) tags.push(["mid", "Vertrag endet"]);
      if (a && P.loan[a.p] && P.club[a.p] === own()) tags.push(["mid", "Nur geliehen"]);
      if (a && age >= (s.pos === "gk" ? 35 : 32)) tags.push(["mid", `${Math.floor(age)} Jahre`]);
      return { a, b, c: third[k], rank, tags, level: tags.some((x) => x[0] === "bad") ? "bad" : tags.some((x) => x[0] === "mid") ? "mid" : "good" };
    });
    return { ps, all, t, slots, yrs, list, info, lg, h };
  }
  const slotName = (pl, k) => { const s = pl.slots[k], same = pl.slots.filter((x) => x.pos === s.pos), n = s.code >> 4; return posFull(s.pos) + (same.length > 1 ? (n === 1 ? " links" : n === 2 ? " rechts" : " Mitte") : ""); };
  function squadNeeds(pl) {
    const out = [];
    pl.info.forEach((x, k) => {
      const n = slotName(pl, k);
      if (!x.a) return out.push({ k, s: 100, t: `${n}: unbesetzt`, w: pl.h ? "Zu diesem Zeitpunkt steht niemand unter Vertrag, der hier spielen kann." : "Niemand im Kader kann hier spielen." });
      if (x.rank && x.rank.r > x.rank.n * 0.67) out.push({ k, s: 40 + 2 * (x.rank.med - x.a.v), t: `${n} verstärken`, w: `${P.name[x.a.p]} liegt mit ${num(x.a.v)} % auf Platz ${x.rank.r} von ${x.rank.n} (${pl.lg.name}), üblich sind ${num(x.rank.med)} %.` });
      if (!x.b) out.push({ k, s: 45, t: `${n}: kein Ersatz`, w: `Hinter ${P.name[x.a.p]} ist niemand übrig, der die Position spielen kann.` });
      else if (x.a.v - x.b.v > 7) out.push({ k, s: 15 + x.a.v - x.b.v, t: `${n}: Ersatz fällt ab`, w: `${P.name[x.b.p]} liegt ${num(x.a.v - x.b.v)} Punkte hinter ${P.name[x.a.p]}.` });
      const age = ageAt(x.a.p) + pl.yrs; if (age >= (pl.slots[k].pos === "gk" ? 35 : 32)) out.push({ k, s: 18 + (age - 32) * 3, t: `${n}: Nachfolger aufbauen`, w: `${P.name[x.a.p]} ist ${pl.h ? "dann " : ""}${Math.floor(age)}. Feldspieler bauen ab 32 im Schnitt 7 bis 12 Fähigkeitspunkte im Jahr ab${pl.slots[k].pos === "gk" ? ", Torwarte etwas später" : ""}.` });
    });
    return out.sort((a, b) => b.s - a.s);
  }
  // Wer bleiben soll, misst sich am Kader des Sommers, in dem der Vertrag endet, wenn alle verlängern würden
  function squadContracts() {
    const l = [], sm = summers(), plans = new Map(), rolesIn = (h) => { if (!plans.has(h)) { const m = new Map(); squadPlan(h, true).info.forEach((x) => [x.a, x.b, x.c].forEach((y, n) => { if (y && !(m.get(y.p) <= n)) m.set(y.p, n); })); plans.set(h, m); } return plans.get(h); };
    for (let i = 0; i < P.count; i++) if (P.club[i] === own() && !P.loan[i] && P.slot[i] === 0 && daysLeft(i) < 400) l.push({ i, role: rolesIn(sm.find((y) => cutDay(y) > P.end[i]) ?? sm[1]).get(i) });
    return l.sort((a, b) => (a.role ?? 9) - (b.role ?? 9) || P.end[a.i] - P.end[b.i]).map((x) => ({ ...x, keep: ((x.role ?? 9) <= 1 && P.age[x.i] < (P.pos.gk[x.i] >= 15 ? 39 : 35)) || (P.age[x.i] <= 21 && P.pa[x.i] >= market().now) }));
  }
  function candidates(pl, k, budget, n) {
    const s = pl.slots[k], cap = budget === "" || budget == null ? Infinity : budget * 1e6, g = CL.gender[own()], r = [];
    for (let i = 0; i < P.count; i++) {
      if (P.pos[s.pos][i] < 15 || mine(i) || (P.gender[i] !== g && P.gender[i] !== 2) || P.age[i] > kp.age || !P.age[i] || P.ca[i] < 30) continue;
      if (!(price(i) <= cap) || !reach(i)) continue;
      r.push([slotScore(i, s, pl.yrs), i]);
    }
    return r.sort((a, b) => b[0] - a[0]).slice(0, n);
  }
  views.kader = (el) => {
    if (own() < 0) return void (el.innerHTML = `<div class="head"><div><h2>Kaderplaner</h2></div></div><div class="empty">In diesem Spielstand hast du keinen Verein.</div>`);
    const sm = summers(); if (kp.h && !sm.includes(kp.h)) kp.h = 0;
    let pl = squadPlan(kp.h); const ps = pl.ps; if (kp.slot > 10) kp.slot = 0;
    const fin = D.finance, budget = () => ps.budget ?? market().budget;
    el.innerHTML = `<div class="head"><div><h2>Kaderplaner</h2><p>${fin ? `Transferbudget ${money(fin.budget)} · Gehälter ${money(fin.wages)} von ${money(fin.wageBudget)} pro Woche (Stand ${isoStr(fin.month)})` : "Klicke auf eine Position für Tiefe und Verstärkungen."}</p></div>
      <div class="tools"><label class="f">Taktik<select id="kT">${opt(pl.all.map((t) => [t.key, t.name]), pl.t.key)}</select></label><div class="f">Zeitpunkt${seg("kH", [["0", "Heute"], ...sm.map((y) => [y, "Sommer " + y])], kp.h, "Zeitpunkt")}</div></div></div>
      <div class="chips"><button class="chip" id="kRenew" aria-pressed="${ps.renew}">Auslaufende Verträge verlängern</button><button class="chip" id="kList" aria-pressed="${ps.list}" data-tip="Spieler aus der Spalte Verpflichten der Shortlist zählen schon zum Kader">Geplante Zugänge einrechnen</button>${ps.out.filter((u) => P.byId.has(u)).map((u) => `<button class="chip x" data-back="${u}" data-tip="Wieder einplanen">Ausgeplant: ${esc(P.name[P.byId.get(u)])}</button>`).join("")}</div>
      <div class="talent"><div style="display:grid;gap:12px"><div class="pitch plan" id="kPitch"></div><p class="sub">Die Zahl ist die Eignung für die Rolle in Prozent${kp.h ? `, hochgerechnet auf Juli ${kp.h}` : ""}. Grün: gut besetzt, Gelb: Vertrag, Alter oder Ersatz beachten, Rot: Handlungsbedarf.</p><section class="panel" id="kNeeds"></section></div><div style="display:grid;gap:18px" id="kSide"></div></div>
      <div class="grid" id="kMore"></div>`;
    const tag = (x) => `<span class="tag t-${x[0]}">${x[1]}</span>`;
    const draw = () => {
      $("kPitch").innerHTML = `<span class="mid-line"></span>` + pl.slots.map((s, k) => { const x = pl.info[k]; return `<button class="spot l-${x.level}" style="left:${slotX(s.code, pl.slots.map((q) => q.code))}%;top:${Math.min(89, BIT[s.code & 15][2])}%" data-slot="${k}" aria-pressed="${k === kp.slot}" data-tip="${esc(x.tags.map((q) => q[1]).join(", ") || "Gut besetzt")}">${x.a ? gimg("face", P.uniqueId[x.a.p], "sf") : ""}<b>${BIT[s.code & 15][1]}</b>${x.a ? `<span class="pa">${num(x.a.v)}</span><span class="pl">${esc(P.name[x.a.p])}</span><span class="pl two">${x.b ? esc(P.name[x.b.p]) : "kein Ersatz"}</span>` : `<span class="pa">–</span><span class="pl">unbesetzt</span>`}</button>`; }).join("");
      side();
    };
    const side = () => {
      const k = kp.slot, s = pl.slots[k], x = pl.info[k], where = new Map(); pl.info.forEach((q, n) => { if (q.a) where.set(q.a.p, [n, 0]); if (q.b && !where.has(q.b.p)) where.set(q.b.p, [n, 1]); });
      const depth = pl.list.map((i) => [slotScore(i, s, pl.yrs), i]).filter((q) => q[0] > LOW && P.pos[s.pos][q[1]] >= 10).sort((a, b) => b[0] - a[0]).slice(0, 6), cand = candidates(pl, k, budget(), 8), start = x.a?.v;
      const place = (i) => { const w = where.get(i); if (!w) return ""; return w[0] === k ? (w[1] ? "Ersatz" : "Startelf") : `${w[1] ? "Ersatz" : "Startelf"} ${BIT[pl.slots[w[0]].code & 15][1]}`; };
      const ctr = (i) => P.loan[i] && P.club[i] === own() ? `geliehen bis ${dayStr(P.loanEnd[i])}` : !mine(i) ? "geplanter Zugang" : P.loan[i] ? `verliehen bis ${dayStr(P.loanEnd[i])}` : `Vertrag bis ${dayStr(P.end[i])}`;
      $("kSide").innerHTML = `<section class="panel"><div class="ph"><h3>${esc(slotName(pl, k))}</h3><span class="chips">${x.tags.map(tag).join("") || tag(["good", "Gut besetzt"])}</span></div>
        <div class="tools"><label class="f">Rolle<select id="kRole">${opt(rolesAt(s.pos).map((r) => [r.key, r.name]), s.role)}</select></label><span class="sub">${s.out ? `Ohne Ball ${posFull(s.out.pos)} (${ROLE.get(s.out.role).name}), zählt zu einem Drittel.` : s.set ? "Von dir gewählt." : s.known ? "Rolle aus deiner Taktik." : "Standardrolle, hier anpassen."}</span></div>
        ${x.rank ? `<p>${x.a ? esc(P.name[x.a.p]) : ""}: <b>Platz ${x.rank.r} von ${x.rank.n}</b> auf dieser Position (${esc(pl.lg.name)}${kp.h ? ", gemessen am heutigen Niveau" : ""}).</p>` : ""}
        <ul class="list">${depth.map(([v, i]) => `<li data-player="${i}">${shirt(i, BIT[s.code & 15][1])}<div class="who">${plink(i)} <span class="tag">${place(i) || "Reserve"}</span><div class="sub">${P.age[i]} J. · ${P.ca[i]} / ${P.pa[i]} · ${ctr(i)}</div></div><span class="val">${num(v)}</span>${mine(i) ? `<button class="cmp" data-out="${P.uniqueId[i]}" data-tip="Aus der Planung nehmen, zum Beispiel bei einem Verkauf">Ausplanen</button>` : star(i)}</li>`).join("") || `<li class="sub">Niemand im Kader spielt diese Position.</li>`}</ul></section>
        <section class="panel"><div class="ph"><h3>Mögliche Verstärkungen</h3><span class="acts">${x.a ? `<button class="btn" data-sim="${x.a.p}">Ähnlich wie ${esc(P.name[x.a.p].split(" ").at(-1))}</button>` : ""}<button class="btn" id="kAll">Alle anzeigen</button></span></div>
        <div class="tools"><label class="f">Preis bis (Mio.)<input type="number" id="kBud" min="0" step="0.5" value="${budget()}" placeholder="egal"></label><label class="f">Höchstalter<input type="number" id="kAge" min="15" max="45" value="${kp.age}"></label></div>
        <ul class="list">${cand.map(([v, i]) => `<li data-player="${i}">${shirt(i, BIT[s.code & 15][1])}<div class="who">${plink(i)}<div class="sub">${sline(i)}</div><div class="sub">${priceText(i)}${clauseFor(i) < P.value[i] ? " (Klausel)" : ""} · ${P.ca[i]} / ${P.pa[i]}</div></div><span class="val">${num(v)}</span>${start !== undefined ? `<span class="${Math.round(v - start) > 0 ? "good" : Math.round(v - start) < 0 ? "bad" : "sub"}" data-tip="Unterschied zu ${esc(P.name[x.a.p])}">${Math.round(v - start) > 0 ? "+" : Math.round(v - start) < 0 ? "−" : "±"}${num(Math.abs(Math.round(v - start)))}</span>` : ""}<span class="acts">${star(i)}</span></li>`).join("") || `<li class="sub">Niemand unter dieser Grenze. Erhöhe den Preis.</li>`}</ul>${cand.length && start !== undefined && cand[0][0] <= start ? `<p>Unter diesem Preis ist niemand besser als ${esc(P.name[x.a.p])}. Das sind die nächstbesten.</p>` : ""}
        <p class="sub">Nur Spieler, die vom Ruf her zu deinem Verein passen. Der Preis ist der Marktwert oder eine Klausel, die für dich gilt. Die Ablöse kann darüber liegen.</p></section>`;
      $("kRole").onchange = (e) => { (ps.roles[pl.t.key] ||= {})[k] = e.target.value; ps.save(); pl = squadPlan(kp.h); draw(); more(); };
      $("kBud").onchange = (e) => { ps.budget = e.target.value === "" ? "" : +e.target.value; ps.save(); side(); };
      $("kAge").onchange = (e) => { kp.age = +e.target.value || 45; side(); };
      $("kAll").onclick = () => { const b = budget(); pf = { ...F0(), g: String(CL.gender[own()]), role: s.role, pos: [s.pos], valB: b === "" ? "" : String(b), ageB: String(kp.age), status: "other", reach: true, usePrice: true, sort: "fit", dir: -1 }; go("spieler"); };
    };
    const more = () => {
      const needs = squadNeeds(pl), con = squadContracts(), used = new Set(); pl.info.forEach((x) => [x.a, x.b, x.c].forEach((y) => y && used.add(y.p)));
      const sur = pl.list.filter((i) => P.club[i] === own() && P.slot[i] === 0 && !P.loan[i] && !used.has(i) && P.age[i] > 20).sort((a, b) => (P.value[b] || 0) - (P.value[a] || 0)).slice(0, 8);
      const last = sm.at(-1), later = squadPlan(last, true), rise = later.info.map((x, k) => [x.a, k]).filter(([a]) => a && mine(a.p) && P.age[a.p] <= 21 && !pl.info.some((q) => q.a?.p === a.p));
      $("kNeeds").innerHTML = `<h3>Handlungsbedarf${kp.h ? ` im Sommer ${kp.h}` : ""}</h3>${needs.slice(0, 7).map((x) => `<button class="rec need ${x.s >= 40 ? "warn" : "up"}" data-need="${x.k}"><b>${esc(x.t)}</b><span>${esc(x.w)}</span></button>`).join("") || `<p class="sub">Keine Schwachstelle gefunden.</p>`}`;
      $("kMore").innerHTML = `<section class="panel c4"><h3>Verträge bis ${dayStr(yearDays() + 400)}</h3><ul class="list">${con.slice(0, 12).map((x) => `<li data-player="${x.i}">${shirt(x.i)}<div class="who">${plink(x.i)}<div class="sub">${dayStr(P.end[x.i])} · ${x.role === 0 ? "Startelf" : x.role === 1 ? "Ersatz" : "Reserve"} · ${money(P.wage[x.i])} pro Woche</div></div><span class="tag t-${x.keep ? "bad" : "mid"}">${x.keep ? "Verlängern" : "Auslaufen lassen"}</span></li>`).join("") || `<li class="sub">Keine auslaufenden Verträge.</li>`}</ul></section>
        <section class="panel c4"><h3>Überzählig</h3><ul class="list">${sur.map((i) => `<li data-player="${i}">${shirt(i)}<div class="who">${plink(i)}<div class="sub">${P.age[i]} J. · ${money(P.wage[i])} pro Woche</div></div><span class="sub">${priceText(i)}</span></li>`).join("") || `<li class="sub">Alle Profis werden gebraucht.</li>`}</ul><p class="sub">Profis über 20, die auf keiner Position unter die besten drei kommen. Verkaufen oder verleihen.</p></section>
        ${rise.length ? `<section class="panel c4"><h3>Rückt bis ${last} nach</h3><ul class="list">${rise.map(([a, k]) => `<li data-player="${a.p}">${shirt(a.p)}<div class="who">${plink(a.p)}<div class="sub">${P.age[a.p]} J. · ${P.ca[a.p]} / ${P.pa[a.p]}</div></div><span class="sub">${esc(posFull(later.slots[k].pos))}</span></li>`).join("")}</ul><p class="sub">Eigene Spieler bis 21, die dann nach der Hochrechnung in der Startelf stehen.</p></section>` : ""}
        <p class="sub c12">Die Hochrechnung nutzt die Entwicklung von mehreren Tausend Spielern aus drei Spielständen und ist ein Mittelwert. Einsatzzeiten, Training und Verletzungen können sie stark verändern. Die Rollengewichtung ist eine eigene, nicht die des Spiels.</p>`;
    };
    el.onclick = (e) => {
      const c = (q) => e.target.closest(q), sl = c("[data-slot]"), nd = c("[data-need]"), ot = c("[data-out]"), bk = c("[data-back]");
      if (sl) { kp.slot = +sl.dataset.slot; draw(); $("kPitch").querySelector(`[data-slot="${kp.slot}"]`)?.focus({ preventScroll: true }); if (innerWidth < 1000) $("kSide").scrollIntoView({ block: "start" }); }
      else if (nd) { kp.slot = +nd.dataset.need; draw(); $("kPitch").scrollIntoView({ block: "center" }); }
      else if (ot) { e.stopPropagation(); ps.out.push(+ot.dataset.out); ps.save(); again(); }
      else if (bk) { ps.out = ps.out.filter((u) => u !== +bk.dataset.back); ps.save(); again(); }
    };
    const again = () => { const y = scrollY; go("kader"); scrollTo(0, y); };
    $("kT").onchange = (e) => { ps.tactic = e.target.value; ps.save(); again(); };
    onSeg("kH", (v) => { kp.h = +v; again(); });
    $("kRenew").onclick = () => { ps.renew = !ps.renew; ps.save(); again(); };
    $("kList").onclick = () => { ps.list = !ps.list; ps.save(); again(); };
    draw(); more();
  };

  /* ---------- Detail ---------- */
  let lastFocus = null;
  function closeDrawer() { if ($("drawer").hidden) return; $("drawer").hidden = true; $("drawer").innerHTML = ""; hideTip(); document.body.style.overflow = ""; lastFocus?.isConnected && lastFocus.focus({ preventScroll: true }); if (stale) refreshView(); }
  const kv = (o) => `<dl class="kv">${o.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  function drawer(html) { const d = $("drawer"); if (d.hidden) lastFocus = document.activeElement; d.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`; d.hidden = false; document.body.style.overflow = "hidden"; d.querySelector("[data-close]").onclick = closeDrawer; d.querySelector("[data-close]").focus(); }
  function radar(list) {
    const A = axes(list[0]), n = A.length, cx = 180, cy = 150, R = 108, pt = (k, v) => { const a = (Math.PI * 2 * k) / n - Math.PI / 2; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
    const poly = (f) => Array.from({ length: n }, (_, k) => pt(k, f(k)).map((x) => x.toFixed(1)).join(",")).join(" ");
    return `<svg class="chart radar" viewBox="0 0 360 300" role="img" aria-label="Stärkenprofil">${[0.25, 0.5, 0.75, 1].map((r) => `<polygon class="web" points="${poly(() => r)}"/>`).join("")}${list.map((i, s) => { const v = axes(i); return `<polygon class="shape" style="fill:var(--s${s + 1});stroke:var(--s${s + 1})" points="${poly((k) => v[k][1] / 20)}"/>`; }).join("")}${A.map(([name], k) => { const [x, y] = pt(k, 1.19); return `<text x="${x}" y="${y + 4}" text-anchor="${Math.abs(x - cx) < 12 ? "middle" : x > cx ? "start" : "end"}">${name}</text>`; }).join("")}${list.map((i, s) => axes(i).map(([name, v], k) => { const [x, y] = pt(k, v / 20); return `<circle cx="${x}" cy="${y}" r="5" fill="var(--s${s + 1})" stroke="var(--card)" stroke-width="2" data-tip="${esc(list.length > 1 ? P.name[i] + "\n" : "")}${name}: ${num(v, 1)} von 20"/>`; }).join("")).join("")}</svg>`;
  }
  const abar = (n, v, max = 20, neutral) => `<div class="ab"><span>${n}</span><i style="--v:${(100 * v) / max};${neutral ? "--col:var(--draw)" : ""}"></i><b>${v}</b></div>`;
  function playerDrawer(i, tab = "profil") {
    const gk = P.pos.gk[i] >= 15, groups = Object.entries(ATTR).filter(([g]) => gk || g !== "Torwart"), bp = bestPos(i);
    let all = 0, below = 0; const a = P.pos[bp[0]]; for (let k = 0; k < P.count; k++) if (a[k] >= 18 && P.gender[k] === P.gender[i]) { all++; if (P.ca[k] < P.ca[i]) below++; }
    const rows = (S?.byP.get(i) || []).slice().sort((x, y) => S.season[y] - S.season[x] || S.kind[x] - S.kind[y]), seasons = [...new Set(rows.map((r) => S.season[r]))];
    const stats = seasons.map((y) => { const tot = blankRow(), rs = rows.filter((r) => S.season[r] === y); rs.filter((r) => S.kind[r] !== 3).forEach((r) => add(tot, r)); return `<section class="panel" style="background:var(--raise);box-shadow:none"><div class="ph"><h3>${seasonName(y)}</h3><span class="sub">${[...tot.clubs].map((c) => esc(club(c))).join(", ")}</span></div>${kv([["Spiele", tot.apps], ["Tore", tot.goals], ["Vorlagen", tot.assists], ["Note", num(rat(tot), 2)], ["Minuten", nf.format(tot.min)], ["xG", num(tot.xg, 1)]])}<div class="sub">${rs.map((r) => { const x = blankRow(); add(x, r); return `${KIND.find((k) => k[0] === String(S.kind[r]))[1]}${S.club[r] >= 0 && S.kind[r] !== 3 ? ` (${esc(club(S.club[r]))})` : ""}: ${x.apps} Spiele, ${x.goals} Tore, Note ${num(rat(x), 2)}`; }).join("<br>")}</div></section>`; }).join("");
    const entry = shortlist[P.uniqueId[i]], aw = W?.player.get(i);
    const tabs = { profil: `<div class="two"><div>${radar([i])}</div><div style="display:grid;gap:20px">${kv([["Marktwert", money(P.value[i])], ...(Number.isNaN(fair(i)) ? [] : [["Üblich für ähnliche Spieler", money(fair(i))]]), ...(P.clauses.get(i) || []).map(([k, v, c]) => [CLAUSE[k] + (c ? " (mit Bedingung)" : ""), money(v)]), ["Gehalt pro Woche", money(P.wage[i])], ["Vertrag bis", dayStr(P.end[i])], ["Geboren", dayStr(P.birth[i])], ["Größe", P.height[i] ? P.height[i] + " cm" : "–"], ["Fuß links / rechts", `${P.left[i]} / ${P.right[i]}`], ...(P.loan[i] ? [["Ausgeliehen von", esc(P.loanFrom[i] || "–")]] : []), ["ID im Spiel", P.uniqueId[i] || "–"]])}<div><h3>Beste Rollen</h3><div style="margin-top:8px">${bestRoles(i, 5).map((x) => fitBar(`${x.r.name} <span class="sub">${posShort(x.pos)}</span>`, x.v)).join("")}</div></div><div><h3>Positionen</h3><div class="chips" style="margin-top:8px">${POS.map(([k, s, f]) => [s, f, P.pos[k][i]]).filter((x) => x[2] >= 10).sort((x, y) => y[2] - x[2]).map(([s, f, v]) => `<span class="chip" data-tip="${f}: ${v} von 20">${s} ${v}</span>`).join("")}</div></div>${all > 50 ? `<p>Stärker als <b>${num((100 * below) / all)} %</b> der ${nf.format(all)} Spieler, deren natürliche Position ${bp[2]} ist.</p>` : ""}${aw ? `<div><h3>Awards</h3><div class="chips" style="margin-top:8px">${aw.filter((r) => AWARD_NAMES[r.a]).sort((x, y) => y.y - x.y).map((r) => `<button class="chip" data-award="${r.a}">${esc(awardName(r.a))} ${r.y}</button>`).join("")}${aw.some((r) => !AWARD_NAMES[r.a]) ? `<span class="sub">und ${aw.filter((r) => !AWARD_NAMES[r.a]).length} weitere ohne Namen</span>` : ""}</div></div>` : ""}${entry ? `<label class="f">Notiz<textarea class="note" id="dNote">${esc(entry.note)}</textarea></label>` : ""}</div></div>`,
      attribute: `<div class="attrs">${groups.map(([g, o]) => `<div><h3>${g}</h3>${Object.entries(o).filter(([k]) => P.attr[k]).map(([k, n]) => abar(n, P.attr[k][i], 20, ["injury_proneness", "dirtiness", "eccentricity"].includes(k))).join("")}</div>`).join("")}<div><h3>Charakter</h3>${Object.entries(PERS).filter(([k]) => P.pers[k]?.[i]).map(([k, n]) => abar(n, P.pers[k][i], 20, k === "controversy")).join("")}</div></div>`,
      saisons: stats || `<div class="empty">Keine Einsätze seit Karrierebeginn.</div>`, aehnlich: (box) => similarTab(box, i) };
    drawer(`<div class="mh turf">${shirt(i, bp[1])}<div class="who"><h2>${esc(P.name[i])} ${star(i)}</h2><p>${P.age[i]} Jahre · ${[P.nation[i], ...(P.nation2[i] || [])].map((n) => flag(n) + esc(nat(n))).join(" / ")} · ${clink(P.club[i])}</p></div>${ring(i)}<span class="acts"><button class="btn" data-cmp="${i}">Vergleichen</button><button class="btn" data-close>Schließen</button></span></div><div class="mb"><div>${seg("dTab", [["profil", "Profil"], ["attribute", "Attribute"], ["saisons", "Saisons"], ["aehnlich", "Ähnliche Spieler"]], tab, "Bereich")}</div><div id="dBody" style="display:grid;gap:16px"></div></div>`);
    const show = (k) => { if (typeof tabs[k] === "function") return tabs[k]($("dBody")); $("dBody").innerHTML = tabs[k]; const n = $("dNote"); if (n) n.oninput = () => { entry.note = n.value; store.set("scoutbuch.shortlist", shortlist); }; };
    onSeg("dTab", show); show(tab);
  }
  function compareView() {
    const [a, b] = compare, gk = P.pos.gk[a] >= 15 || P.pos.gk[b] >= 15, same = P.pos.gk[a] >= 15 === P.pos.gk[b] >= 15;
    const line = (n, x, y, fmt = (v) => v, less) => { const w = x === y || Number.isNaN(x) || Number.isNaN(y) ? 0 : (x > y) !== !!less ? 1 : 2; return `<div style="display:grid;grid-template-columns:1fr minmax(110px,auto) 1fr;gap:14px;padding:4px 0"><span style="text-align:right;font-weight:${w === 1 ? 700 : 400}">${fmt(x)}${w === 1 ? " ◀" : ""}</span><span class="sub" style="text-align:center">${n}</span><span style="font-weight:${w === 2 ? 700 : 400}">${w === 2 ? "▶ " : ""}${fmt(y)}</span></div>`; };
    const cur = (i) => { const t = blankRow(); (S?.byP.get(i) || []).filter((r) => S.season[r] === S.current && S.kind[r] !== 3).forEach((r) => add(t, r)); return t; }, A = cur(a), B = cur(b);
    drawer(`<div class="mh turf"><div class="who"><h2>${esc(P.name[a])} gegen ${esc(P.name[b])}</h2><p>${esc(club(P.club[a]))} · ${esc(club(P.club[b]))}</p></div><button class="btn" data-close>Schließen</button></div><div class="mb"><div class="legend"><span><i style="background:var(--s1)"></i>${esc(P.name[a])}</span><span><i style="background:var(--s2)"></i>${esc(P.name[b])}</span></div><div class="two"><div>${same ? radar([a, b]) : `<p class="sub">Torwart und Feldspieler haben verschiedene Profile, deshalb gibt es hier kein Netzdiagramm.</p>`}</div><div>${line("Fähigkeit", P.ca[a], P.ca[b])}${line("Potenzial", P.pa[a], P.pa[b])}${line("Alter", P.age[a], P.age[b], (v) => v, true)}${line("Marktwert", P.value[a], P.value[b], money)}${line("Gehalt/Woche", P.wage[a], P.wage[b], money, true)}${same ? [...new Set([...bestRoles(a, 2), ...bestRoles(b, 2)].map((x) => x.r.key))].map((k) => line(ROLE.get(k).name, Math.round(fitAny(a, k)), Math.round(fitAny(b, k)), (v) => v + " %")).join("") : ""}${line("Spiele Saison", A.apps, B.apps)}${line("Tore", A.goals, B.goals)}${line("Vorlagen", A.assists, B.assists)}${line("Note", rat(A), rat(B), (v) => num(v, 2))}</div></div><div class="attrs">${Object.entries(ATTR).filter(([g]) => g !== "Verborgen" && (gk || g !== "Torwart")).map(([g, o]) => `<div><h3>${g}</h3>${Object.entries(o).filter(([k]) => P.attr[k]).map(([k, n]) => line(n, P.attr[k][a], P.attr[k][b])).join("")}</div>`).join("")}</div></div>`);
  }
  function staffDrawer(i) {
    const g = games(i), lim = (a) => (["authority", "adaptability", "working_with_youngsters"].includes(a) ? 20 : 100), nw = T.now.w[i] >= 0 ? T.now.w[i] + T.now.d[i] + T.now.l[i] : 0;
    drawer(`<div class="mh turf"><div class="who"><h2>${esc(T.name[i])}</h2><p>${esc(jobName(i))} · ${clink(T.club[i])}</p></div>${g ? pctRing(winPct(i), "%") : ""}<button class="btn" data-close>Schließen</button></div><div class="mb">${g ? `<div>${wdl(i)}<p style="margin-top:8px"><b>${T.rec.w[i]} Siege, ${T.rec.d[i]} Unentschieden, ${T.rec.l[i]} Niederlagen</b> in ${g} Spielen, ${T.rec.gf[i]}:${T.rec.ga[i]} Tore</p></div>` : ""}${kv([["Alter", T.age[i] || "–"], ["Nation", esc(nat(T.nation[i]))], ["Fähigkeit", T.ca[i] || "–"], ["Potenzial", T.pa[i] || "–"], ["Vertrag", `${dayStr(T.start[i])} bis ${dayStr(T.end[i])}`], ["Gehalt pro Woche", money(T.wage[i])], ...(nw ? [["Aktueller Vertrag", `${T.now.w[i]} S, ${T.now.d[i]} U, ${T.now.l[i]} N`]] : [])])}${g && !T.official[i] ? `<p class="sub">Für diesen Trainer gibt es keine vollständige Akte im Spielstand. Gezählt ist nur der aktuelle Vertrag.</p>` : ""}<div class="attrs">${T.attrNames.filter((a) => T.attr[a][i]).map((a) => abar(SATTR[a], T.attr[a][i], lim(a))).join("") || `<p class="sub">Keine Werte vorhanden</p>`}</div></div>`);
  }

  // Start: den neueren Stand nehmen, aus dem Browser oder aus dem Ordner
  (async () => {
    const valid = (e) => !!e && e.v === CACHE_VERSION;
    let [local, remote] = await Promise.all([cacheGet(), serverMeta()]);
    if (run || D) return;
    if (valid(remote) && (!valid(local) || remote.readAt > (local.readAt || 0))) {
      $("drop").hidden = true; $("progress").hidden = false; $("barFill").style.width = "60%"; $("progressText").textContent = "Gespeicherter Stand wird geöffnet …";
      try { local = await unpack(await (await fetch("/cache", { cache: "no-store" })).arrayBuffer()); cachePut(local); } catch (e) { console.error(e); }
      $("drop").hidden = false; $("progress").hidden = true;
    } else if (valid(local) && remote !== undefined && (!valid(remote) || (local.readAt || 0) > remote.readAt)) serverPut(local);
    if (valid(local)) try { return open(local.data); } catch (e) { console.error(e); D = null; cachePut(null); screen(false); }
    prepare();
  })();
})();
