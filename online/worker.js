// Läuft als Worker, bei schnellem Lesen zweimal parallel. Die Seite startet ihn aus einer blob:-URL,
// damit sie auch per Doppelklick funktioniert. Jeder fertige Teil geht sofort an die Seite.
window.workerMain = function () {
  let py = null, ready = null;
  async function boot({ pyodide, fmsave, source }) {
    const base = `https://cdn.jsdelivr.net/pyodide/v${pyodide}/full/`;
    const { loadPyodide } = await import(base + "pyodide.mjs");
    py = await loadPyodide({ indexURL: base });
    await py.loadPackage("micropip");
    await py.pyimport("micropip").install(`fmsave==${fmsave}`);
    py.FS.writeFile("/home/pyodide/reader.py", source);
  }
  const pull = (v, out) => {
    if (v instanceof Uint8Array) { const b = v.slice().buffer; out.push(b); return b; }
    if (Array.isArray(v)) return v.map((x) => pull(x, out));
    if (v && typeof v === "object") { for (const k in v) v[k] = pull(v[k], out); return v; }
    return v;
  };
  const emit = (type, name, value) => {
    if (type !== "part") return postMessage({ type, name, text: String(value) });
    const move = [];
    const data = pull(value.toJs({ dict_converter: Object.fromEntries }), move);
    postMessage({ type, name, data }, move);
  };
  self.onmessage = async ({ data }) => {
    try {
      if (data.type === "boot") { ready = boot(data); await ready; return postMessage({ type: "ready" }); }
      await ready;
      py.FS.mkdirTree("/save");
      const ops = py.FS.filesystems.WORKERFS.stream_ops;
      const read = ops.read;
      ops.read = function (...a) {
        try { return read.apply(this, a); } catch (e) {
          if (e instanceof py.FS.ErrnoError) throw e;
          throw new py.FS.ErrnoError(29);
        }
      };
      py.FS.mount(py.FS.filesystems.WORKERFS, { files: [data.file] }, "/save");
      const text = py.pyimport("reader").read("/save/" + data.file.name, data.group, emit);
      postMessage(text ? { type: "error", text } : { type: "done" });
    } catch (e) {
      const text = !py ? "Der Leser konnte nicht geladen werden. Prüfe deine Internetverbindung und lade die Seite neu."
        : "Beim Lesen ist ein Fehler aufgetreten: " + String(e.message || e).split("\n").slice(-2).join(" ").slice(0, 200);
      postMessage({ type: "error", text });
    }
  };
};
