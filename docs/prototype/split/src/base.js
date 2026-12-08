/* Shared prototype runtime: hash routing, event delegation, layers, toasts, icons, formulas. */
const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c])
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`
const TODAY = "2026-12-01"
const day = (iso) => new Date(iso + (iso.length === 10 ? "T12:00:00" : "")).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
const clock = (s) => { s = Math.max(0, Math.round(s)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` }

const PATHS = {
  home: '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V13h6v9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M18 15a7 7 0 0 1 4 6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', minus: '<path d="M5 12h14"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>', next: '<path d="M5 12h14M12 5l7 7-7 7"/>', chev: '<path d="m9 18 6-6-6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="6" rx="1.5"/><rect x="16" y="14" width="5" height="6" rx="1.5"/>',
  book: '<path d="M3 5h6a3 3 0 0 1 3 3v12a2.5 2.5 0 0 0-2.5-2.5H3zM21 5h-6a3 3 0 0 0-3 3v12a2.5 2.5 0 0 1 2.5-2.5H21z"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>',
  pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-9 9"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 9l5-5 5 5M12 4v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 11l5 5 5-5M12 4v12"/>',
  play: '<path d="M7 4.5 19 12 7 19.5z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
  wifioff: '<path d="M12 20h.01M8.5 16.4a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8a15 15 0 0 0-10-3.8M5 13a10 10 0 0 1 5.2-2.7M19 13a10 10 0 0 0-1.6-1.3M3 3l18 18"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  more: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  alert: '<path d="M12 9v4M12 17h.01M10.3 4 2 18a2 2 0 0 0 1.7 3h16.6a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0z"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 8 2 8H4s2-2 2-8M10.3 21a2 2 0 0 0 3.4 0"/>',
  trash: '<path d="M4 7h16M18 7v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7M9 7V4h6v3M10 11v6M14 11v6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
  spark: '<path d="M12 3l2 5.5L20 11l-6 2.5L12 19l-2-5.5L4 11l6-2.5z"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  dots: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  shapes: '<path d="M8 3 2 13h12z"/><rect x="13" y="12" width="8" height="8" rx="1"/><circle cx="7" cy="18" r="3"/>',
  cloud: '<path d="M17.5 19H9a6.5 6.5 0 1 1 6.3-8.2h2.2a4.1 4.1 0 0 1 0 8.2z"/>',
}
const icon = (n, c = "") => `<svg class="i ${c}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[n] || ""}</svg>`

/* Inline line pictures used by picture choices and image stimuli. */
const PICS = {
  cat: '<path d="M14 18 12 6l10 8h20l10-8-2 12c3 4 4 9 4 14 0 13-10 22-22 22S10 45 10 32c0-5 1-10 4-14z"/><path d="M24 30v1M40 30v1M28 40l4 3 4-3M6 36h10M48 36h10"/>',
  ball: '<circle cx="32" cy="32" r="24"/><path d="M10 24c14 8 30 8 44 0M10 42c14-8 30-8 44 0M32 8v48"/>',
  tree: '<path d="M32 6 14 30h10L10 46h44L40 30h10zM32 46v14"/>',
  book: '<path d="M6 14h18a8 8 0 0 1 8 8v32a8 6 0 0 0-8-6H6zM58 14H40a8 8 0 0 0-8 8v32a8 6 0 0 1 8-6h18z"/>',
  apple: '<path d="M32 20c-4-6-20-6-20 12 0 14 10 26 16 24l4-2 4 2c6 2 16-10 16-24 0-18-16-18-20-12zM32 20c0-8 3-12 9-14"/>',
  sun: '<circle cx="32" cy="32" r="12"/><path d="M32 4v10M32 50v10M4 32h10M50 32h10M12 12l7 7M45 45l7 7M52 12l-7 7M19 45l-7 7"/>',
  umbrella: '<path d="M6 32a26 24 0 0 1 52 0zM32 32v20a6 6 0 0 1-12 0M32 4v4"/>',
  square: '<rect x="10" y="10" width="44" height="44"/>',
  triangle: '<path d="M32 8 58 54H6z"/>',
  circle: '<circle cx="32" cy="32" r="24"/>',
  hexagon: '<path d="M18 8h28l14 24-14 24H18L4 32z"/>',
  bike: '<circle cx="16" cy="44" r="11"/><circle cx="48" cy="44" r="11"/><path d="M16 44 26 24h18l4 20M26 24l8 20h-18M22 18h8M44 24l-3-8h7"/>',
}
const pic = (n) => `<svg viewBox="0 0 64 64" role="img" aria-label="${n}">${PICS[n] || ""}</svg>`


/* Geometry figures are drawn from numbers, so the picture can never disagree with the question. */
const FIG_UNIT = (f) => f.unit || "cm"
function figAlt(f) {
  const u = FIG_UNIT(f)
  if (f.kind === "rect") return `Rectangle, ${f.w} ${u} long and ${f.h} ${u} wide. Not drawn to scale.`
  if (f.kind === "triangle") return `Triangle with angles of ${f.a}° and ${f.b}° and one angle to find. Not drawn to scale.`
  if (f.kind === "circle") return `Circle with a radius of ${f.r} ${u}. Not drawn to scale.`
  if (f.kind === "angle") return f.deg === "?" ? "An angle to find. Not drawn to scale." : `An angle of ${f.deg}°. Not drawn to scale.`
  return "Figure"
}
function fig(f, alt) {
  const u = FIG_UNIT(f), t = (x, y, s, a = "middle") => `<text x="${x}" y="${y}" text-anchor="${a}">${s}</text>`
  let g = ""
  if (f.kind === "rect") {
    const k = Math.min(128 / f.w, 74 / f.h), w = Math.max(40, f.w * k), h = Math.max(30, f.h * k), x = 120 - w / 2, y = 62 - h / 2
    g = `<rect class="sh" x="${x}" y="${y}" width="${w}" height="${h}"/><path class="mk" d="M${x} ${y + 9}h9v-9M${x + w - 9} ${y}v9h9M${x + w} ${y + h - 9}h-9v9M${x + 9} ${y + h}v-9h-9" transform="translate(0 0)"/>${t(120, y + h + 20, `${f.w} ${u}`)}${t(x + w + 10, 66, `${f.h} ${u}`, "start")}`
  } else if (f.kind === "triangle") {
    g = `<path class="sh" d="M36 112 204 112 112 22z"/>${t(74, 104, `${f.a}°`)}${t(166, 104, `${f.b}°`)}${t(112, 62, f.c || "?")}`
  } else if (f.kind === "circle") {
    g = `<circle class="sh" cx="120" cy="66" r="52"/><path d="M120 66h52"/><circle cx="120" cy="66" r="3" class="dot"/>${t(146, 58, `${f.r} ${u}`)}`
  } else if (f.kind === "angle") {
    const d = f.deg === "?" ? 55 : +f.deg, r = (d * Math.PI) / 180, ox = 48, oy = 112, ex = ox + 150 * Math.cos(r), ey = oy - 150 * Math.sin(r), ax = ox + 34 * Math.cos(r), ay = oy - 34 * Math.sin(r), mx = ox + 52 * Math.cos(r / 2), my = oy - 52 * Math.sin(r / 2)
    g = `<path class="sh" d="M${ox + 170} ${oy}H${ox}L${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none"/><path d="M${ox + 34} ${oy}A34 34 0 0 0 ${ax.toFixed(1)} ${ay.toFixed(1)}"/>${t(mx + 12, my + 6, `${f.deg}°`)}`
  }
  return `<svg class="figsvg" viewBox="0 0 240 140" role="img" aria-label="${esc(alt || figAlt(f))}">${g}</svg>`
}

const figOk = (f) => { const p = (v) => Number.isFinite(+v) && +v > 0; return !!f && ((f.kind === "rect" && p(f.w) && p(f.h)) || (f.kind === "triangle" && p(f.a) && p(f.b) && +f.a + +f.b < 180) || (f.kind === "circle" && p(f.r)) || (f.kind === "angle" && (f.deg === "?" || (p(f.deg) && +f.deg < 180)))) }
const figBlock = (f) => !figOk(f) ? `<p class="hint">Enter sizes above zero to see the figure.</p>` : `<figure class="fig">${fig(f)}<figcaption>Not drawn to scale</figcaption></figure>`

/* A small TeX subset rendered as MathML. Returns null when the formula cannot be read. */
function texToMathML(src) {
  let i = 0
  const ops = { times: "×", div: "÷", le: "≤", ge: "≥", approx: "≈", pi: "π", cdot: "·" }
  function group() { if (src[i] !== "{") throw new Error("expected {"); i++; const out = row("}"); if (src[i] !== "}") throw new Error("missing }"); i++; return `<mrow>${out}</mrow>` }
  function row(end) {
    const out = []
    while (i < src.length && src[i] !== end) {
      const c = src[i]
      if (c === " ") { i++; continue }
      if (c === "\\") {
        i++
        if (src[i] === "%") { out.push("<mo>%</mo>"); i++; continue }
        const name = (src.slice(i).match(/^[a-zA-Z]+/) || [""])[0]; i += name.length
        if (name === "frac") out.push(`<mfrac>${group()}${group()}</mfrac>`)
        else if (name === "sqrt") out.push(`<msqrt>${group()}</msqrt>`)
        else if (ops[name]) out.push(`<mo>${ops[name]}</mo>`)
        else throw new Error("unknown command \\" + name)
        continue
      }
      if (c === "^") { i++; const base = out.pop(); if (!base) throw new Error("nothing to raise"); const exp = src[i] === "{" ? group() : `<mn>${esc(src[i++])}</mn>`; out.push(`<msup>${base}${exp}</msup>`); continue }
      if (c === "}" || c === "{") { if (c === "{") { out.push(group()); continue } throw new Error("unexpected }") }
      const n = src.slice(i).match(/^\d+(\.\d+)?/)
      if (n) { out.push(`<mn>${n[0]}</mn>`); i += n[0].length; continue }
      out.push(/[a-zA-Z]/.test(c) ? `<mi>${c}</mi>` : `<mo>${esc(c)}</mo>`); i++
    }
    return out.join("")
  }
  try { if (!src.trim()) return null; const body = row(null); if (i < src.length) return null; return `<math displaystyle="true">${body}</math>` } catch { return null }
}
/* Text with $formula$ segments. */
const rich = (text) => String(text ?? "").split(/\$([^$]*)\$/).map((part, k) => k % 2 ? (texToMathML(part) || `<span class="tex-bad">${esc(part)}</span>`) : esc(part)).join("")
const badFormula = (text) => String(text ?? "").split(/\$([^$]*)\$/).some((p, k) => k % 2 && !texToMathML(p)) || (String(text ?? "").split("$").length % 2 === 0)

const App = {
  routes: {}, acts: {}, home: "", layer: null, lastHash: null,
  go(hash) { App.closeLayer(false); if (location.hash === "#" + hash) App.render(true); else location.hash = hash },
  match(hash) {
    const key = Object.keys(App.routes).filter((k) => hash === k || hash.startsWith(k + "-")).sort((a, b) => b.length - a.length)[0]
    return key ? { key, args: hash.slice(key.length + 1).split("-").filter(Boolean) } : { key: "notfound", args: [] }
  },
  render(focusTitle = false) {
    const hash = location.hash.slice(1) || App.home
    const { key, args } = App.match(hash)
    const redirect = App.guard && App.guard(key, args)
    if (redirect && redirect !== hash) { location.replace("#" + redirect); return }
    const changed = hash !== App.lastHash
    const scrolls = changed ? {} : Object.fromEntries($$("#app [data-scroll]").map((e) => [e.dataset.scroll, e.scrollTop]))
    const fk = document.activeElement?.closest?.("#app [data-fk]")?.dataset.fk
    const view = App.routes[key](...args) || App.routes.notfound()
    $("#app").innerHTML = App.shell(view, key)
    for (const [k, top] of Object.entries(scrolls)) { const e = $(`#app [data-scroll="${k}"]`); if (e) e.scrollTop = top }
    const first = App.lastHash === null
    App.lastHash = hash
    if (App.layer) App.drawLayer()
    else if ((changed || focusTitle) && !first) $("#app [data-title]")?.focus({ preventScroll: true })
    else if (fk) $(`#app [data-fk="${fk}"]`)?.focus({ preventScroll: true })
    App.after && App.after(key)
  },
  /* layer: {title, body(), kind: "drawer"|"", wide} */
  open(layer) {
    const trigger = App.layer ? App.layer.trigger : document.activeElement?.closest?.("[data-fk]")?.dataset.fk
    App.layer = { ...layer, trigger }
    App.drawLayer(true)
  },
  drawLayer(fresh = false) {
    const l = App.layer; let host = $("#layer")
    if (!host) { host = document.createElement("div"); host.id = "layer"; document.body.append(host) }
    const fk = !fresh && document.activeElement?.closest?.("#layer [data-fk]")?.dataset.fk
    const top = !fresh && $("#layer .panel-body")?.scrollTop
    host.className = l.kind || ""
    host.innerHTML = `<div class="panel ${l.wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-labelledby="layer-title">
      <div class="panel-head"><h2 id="layer-title" tabindex="-1">${esc(l.title)}</h2><button class="iconbtn" data-act="close" data-fk="layer-close" aria-label="Close">${icon("x")}</button></div>
      <div class="panel-body">${l.body()}</div></div>`
    $("#app").inert = true; $("#proto").inert = true
    if (fresh) ($("#layer [autofocus]") || $("#layer-title")).focus({ preventScroll: true })
    else if (fk) $(`#layer [data-fk="${fk}"]`)?.focus({ preventScroll: true })
    if (top) $("#layer .panel-body").scrollTop = top
  },
  closeLayer(restore = true) {
    if (!App.layer) return
    const trigger = App.layer.trigger; App.layer = null
    $("#layer")?.remove(); $("#app").inert = false; $("#proto").inert = false
    if (restore) ($(`[data-fk="${trigger}"]`) || $("#app [data-title]"))?.focus({ preventScroll: true })
  },
  confirm({ title, text, ok, danger, run }) {
    App.pending = run
    App.open({ title, body: () => `<p>${text}</p><div class="actions"><button class="btn sec" data-act="close" data-fk="c-no">Cancel</button><button class="btn ${danger ? "danger" : ""}" data-act="confirmed" data-fk="c-yes">${esc(ok)}</button></div>` })
  },
  toast(text, ic = "check") {
    const t = document.createElement("div"); t.className = "toast"; t.innerHTML = `${icon(ic)}<span>${esc(text)}</span>`
    $("#toasts").append(t); setTimeout(() => t.remove(), 3800)
  },
  later(ms, fn) { setTimeout(fn, ms) },
  start(home) {
    App.home = home
    App.acts.close = () => App.closeLayer()
    App.acts.confirmed = () => { const run = App.pending; App.closeLayer(); run() }
    App.acts.copy = (el) => {
      const text = el.dataset.text
      const done = () => App.toast("Copied")
      const fallback = () => { const n = el.parentElement.querySelector("[data-copyable]"); if (n) { const r = document.createRange(); r.selectNodeContents(n); getSelection().removeAllRanges(); getSelection().addRange(r) } App.toast("Selected. Copy it with your keyboard or menu.", "copy") }
      navigator.clipboard ? navigator.clipboard.writeText(text).then(done, fallback) : fallback()
    }
    App.acts.screens = () => App.open({ title: "All screens and states", kind: "drawer", body: App.demoBody })
    App.acts.jump = (el) => { const s = App.screens.flatMap((g) => g[1])[+el.dataset.n]; App.closeLayer(false); s[2] && s[2](); App.go(s[1]) }
    document.addEventListener("click", (ev) => {
      if (ev.target.id === "layer") return App.closeLayer()
      const el = ev.target.closest("[data-act]")
      if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return
      const fn = App.acts[el.dataset.act]; if (fn) { if (el.tagName === "BUTTON") ev.preventDefault(); fn(el, ev) }
    })
    document.addEventListener("change", (ev) => { const el = ev.target.closest("[data-change]"); if (el) App.acts[el.dataset.change](el, ev) })
    document.addEventListener("input", (ev) => { const el = ev.target.closest("[data-input]"); if (el) App.acts[el.dataset.input](el, ev) })
    document.addEventListener("submit", (ev) => { ev.preventDefault(); const f = ev.target.closest("form[data-submit]"); if (f) App.acts[f.dataset.submit](f, ev) })
    document.addEventListener("keydown", (ev) => {
      if (!App.layer) return
      if (ev.key === "Escape") { ev.preventDefault(); App.closeLayer() }
      if (ev.key === "Tab") {
        const f = $$('#layer button:not(:disabled), #layer a[href], #layer input:not(:disabled), #layer select, #layer textarea, #layer summary')
        if (!f.length) return
        const a = f[0], z = f[f.length - 1]
        if (ev.shiftKey && (document.activeElement === a || document.activeElement.id === "layer-title")) { ev.preventDefault(); z.focus() }
        else if (!ev.shiftKey && document.activeElement === z) { ev.preventDefault(); a.focus() }
      }
    })
    window.addEventListener("hashchange", () => { App.closeLayer(false); App.render() })
    App.render()
  },
  demoBody() {
    let n = 0
    const states = (App.states || []).map(([k, label]) => `<label class="check"><input type="checkbox" data-change="state" data-k="${k}" data-fk="state-${k}" ${App.flags[k] ? "checked" : ""}> ${esc(label)}</label>`).join("")
    return `<p class="meta">This strip and panel belong to the prototype, not the product. All names and scores are sample data.</p>
      <div class="stack" style="gap:0"><h3 class="eyebrow">Simulate a state</h3>${states}</div>
      ${App.screens.map(([group, list]) => `<div class="stack" style="gap:8px"><h3 class="eyebrow">${esc(group)}</h3><div class="screens">${list.map((s) => `<button data-act="jump" data-n="${n}" data-fk="jump-${n++}">${esc(s[0])}</button>`).join("")}</div></div>`).join("")}`
  },
  flags: {},
}
App.acts.state = (el) => { App.flags[el.dataset.k] = el.checked; App.onState && App.onState(el.dataset.k, el.checked); App.render() }
