// Bilder aus dem eigenen Grafikordner von Football Manager: Gesichter, Vereinswappen, Wettbewerbe, Flaggen.
// Gestartet über „Scoutbuch starten“ liefert sie der lokale Server. Online wählt jeder seinen Ordner selbst (Chrome, Edge).
// Die Bilder verlassen den Rechner nie: Der Browser zeigt sie nur an.
(() => {
  const G = { mode: "", urls: new Map(), root: null, faces: [], logos: null, dirs: [], dh: new Map(), saved: null, busy: false };
  const PICK = typeof window.showDirectoryPicker === "function";
  const $ = (id) => document.getElementById(id);

  // Platzhalter im HTML, wird nach dem Laden sichtbar. Ohne Bilder bleibt alles wie vorher.
  window.gfxImg = (kind, id, cls) => (id > 0 ? `<img data-g="${kind}:${id}" class="g ${cls || ""}" alt="">` : "");

  /* Ablage im Browser, dieselbe Datenbank wie der Zwischenspeicher */
  function db() { return new Promise((ok, no) => { const r = indexedDB.open("scoutbuch", 1); r.onupgradeneeded = () => r.result.createObjectStore("save"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
  async function keep(v) { try { const d = await db(), t = d.transaction("save", "readwrite"); v ? t.objectStore("save").put(v, "gfx") : t.objectStore("save").delete("gfx"); await new Promise((ok) => { t.oncomplete = t.onerror = ok; }); } catch { /* ohne Ablage */ } }
  async function load() { try { const d = await db(); return await new Promise((ok) => { const q = d.transaction("save").objectStore("save").get("gfx"); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch { return null; } }

  /* Ordner durchsuchen: Gesichter liegen als face_<ID>.png in wenigen Ordnern, Wappen sind über config.xml zugeordnet */
  const sub = async (d, n) => { try { return await d.getDirectoryHandle(n); } catch { return null; } };
  async function scan(root, say) {
    const dirs = [], logos = {}, faces = [];
    let seen = 0;
    async function walk(d, path, face) {
      let pics = 0, cfg = null; const kids = [];
      for await (const h of d.values()) {
        if (++seen % 5000 === 0) say(seen);
        if (h.kind === "directory") kids.push(h);
        else if (h.name === "config.xml") cfg = h;
        // Ordner voller Bilder haben keine Unterordner mehr: nach ein paar hundert Bildern abbrechen, außer ganz oben
        else if (face && /^face_\d+\.png$/i.test(h.name) && ++pics > 300 && path.length > 1) break;
      }
      if (face && pics) faces.push(path);
      if (!face && cfg) {
        const di = dirs.push(path) - 1, flags = path[path.length - 1] === "Nations", text = await (await cfg.getFile()).text();
        for (const m of text.matchAll(/from="([^"]+)"\s+to="graphics\/pictures\/(club|comp|nation)\/(\d+)\//g)) {
          const k = (m[2] === "nation" && flags ? "flag" : m[2]) + ":" + m[3];
          if (!logos[k]) logos[k] = [di, m[1] + ".png"];
        }
      }
      for (const k of kids) await walk(k, [...path, k.name], face);
    }
    for await (const h of root.values()) {
      if (h.kind !== "directory") continue;
      if (/face/i.test(h.name) && !/icon/i.test(h.name)) await walk(h, [h.name], true);
      else if (/^logos$/i.test(h.name)) await walk(h, [h.name], false);
    }
    return { dirs, logos, faces };
  }
  async function dirAt(path) { let d = G.root; for (const n of path) d = await d.getDirectoryHandle(n); return d; }
  async function fileOf(kind, id) {
    if (kind === "face") { for (const d of G.faces) { try { return await (await d.getFileHandle(`face_${id}.png`)).getFile(); } catch { /* nächster Ordner */ } } return null; }
    const e = G.logos?.[kind + ":" + id]; if (!e) return null;
    if (!G.dh.has(e[0])) G.dh.set(e[0], dirAt(G.dirs[e[0]]).catch(() => null));
    const d = await G.dh.get(e[0]); return d ? (await d.getFileHandle(e[1])).getFile() : null;
  }
  // Ausgewählter Ordner: der Ordner graphics selbst oder einer darüber
  async function graphicsOf(h) {
    if ((await sub(h, "faces")) || (await sub(h, "logos"))) return h;
    const g = await sub(h, "graphics"); if (g) return g;
    for (const n of ["Football Manager 27", "Football Manager 26"]) { const v = await sub(h, n), x = v && (await sub(v, "graphics")); if (x) return x; }
    return null;
  }

  /* Bilder in die Seite setzen, sobald Platzhalter erscheinen */
  function get(kind, id) {
    const k = kind + ":" + id; if (G.urls.has(k)) return G.urls.get(k);
    const p = G.mode === "server" ? Promise.resolve(`/gfx/${kind}/${id}`) : fileOf(kind, id).then((f) => (f ? URL.createObjectURL(f) : null)).catch(() => null);
    G.urls.set(k, p); return p;
  }
  function one(img) {
    if (!G.mode || img.dataset.s) return; img.dataset.s = "1";
    const k = img.dataset.g, i = k.indexOf(":");
    get(k.slice(0, i), k.slice(i + 1)).then((u) => {
      if (!u) return;
      img.onload = () => { img.classList.add("ok"); img.parentElement?.classList.add("pic"); };
      img.onerror = () => G.urls.set(k, Promise.resolve(null));
      img.src = u;
    });
  }
  const all = (root) => root.querySelectorAll?.("img[data-g]").forEach(one);
  new MutationObserver((ms) => { if (G.mode) for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) n.matches("img[data-g]") ? one(n) : all(n); }).observe(document.body, { childList: true, subtree: true });

  async function use(s) {
    G.root = s.root; G.dirs = s.dirs; G.logos = s.logos; G.dh.clear(); G.urls.clear();
    G.faces = (await Promise.all(s.faces.map((p) => dirAt(p).catch(() => null)))).filter(Boolean);
    G.mode = "folder"; all(document.body);
  }
  function toast(t, stay) { const n = $("note"); if (!n) return; n.textContent = t; n.hidden = false; clearTimeout(toast.t); if (!stay) toast.t = setTimeout(() => (n.hidden = true), 8000); }

  /* Knopf oben: verbinden, wieder freigeben oder trennen */
  function button() {
    const b = $("gfxBtn"); if (!b) return;
    b.hidden = G.mode === "server" || !PICK;
    b.textContent = G.mode === "folder" ? "FM-Bilder ✓" : G.saved ? "FM-Bilder anzeigen" : "FM-Bilder verbinden";
    b.title = G.mode === "folder" ? "Bilder aus deinem Football-Manager-Ordner. Klicken zum Trennen." : "Gesichter und Wappen aus deinem Football-Manager-Ordner anzeigen. Sie bleiben auf deinem Rechner.";
  }
  async function click() {
    if (G.busy) return;
    if (G.mode === "folder") { await keep(null); location.reload(); return; }
    G.busy = true;
    try {
      if (G.saved) {
        if ((await G.saved.root.requestPermission({ mode: "read" })) === "granted") { await use(G.saved); toast("Bilder werden wieder angezeigt."); }
        return;
      }
      let h;
      try { h = await window.showDirectoryPicker({ id: "fmgrafik", mode: "read" }); } catch { return; }
      const root = await graphicsOf(h);
      if (!root) return toast("Dort liegt kein Grafikordner. Wähle Dokumente › Sports Interactive › Football Manager 27 › graphics.");
      toast("Bilder werden zugeordnet …", true);
      const s = await scan(root, (n) => toast(`Bilder werden zugeordnet … ${n.toLocaleString("de-DE")} Dateien`, true));
      if (!s.faces.length && !Object.keys(s.logos).length) return toast("In diesem Ordner sind keine Gesichter- oder Logopakete.");
      const saved = { root, ...s }; await keep(saved); G.saved = saved; await use(saved);
      toast(`Verbunden: ${s.faces.length ? "Gesichter" : "keine Gesichter"}, ${Object.keys(s.logos).length.toLocaleString("de-DE")} Wappen und Flaggen. Die Bilder bleiben auf deinem Rechner.`);
    } catch (e) { console.error(e); toast("Der Ordner konnte nicht gelesen werden."); }
    finally { G.busy = false; button(); }
  }

  (async () => {
    if ($("gfxBtn")) $("gfxBtn").onclick = click;
    const local = location.protocol === "http:" && location.hostname === "localhost";
    if (local) { try { if ((await fetch("/gfx/status", { cache: "no-store" })).status === 200) { G.mode = "server"; all(document.body); return button(); } } catch { /* kein Server */ } }
    if (PICK) { const s = await load(); if (s?.root) { G.saved = s; try { if ((await s.root.queryPermission({ mode: "read" })) === "granted") await use(s); } catch { /* neu verbinden */ } } }
    button();
  })();
  window.scoutbuchGfx = { scan, graphicsOf, use, fileOf }; // für Tests
})();
