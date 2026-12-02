/* Learner web. Sample data only. */
const q = (id, prompt, choices, correct, extra = {}) => ({ id, prompt, choices, correct: [].concat(correct), ...extra })
const BANK = {
  listening: { label: "Listening", icon: "headphones", minutes: 8, forward: true,
    rules: ["Each recording plays one time.", "You cannot pause or rewind.", "You cannot go back to a question."],
    qs: [
      q("L1", "What is the girl looking for?", ["Her umbrella", "Her book", "Her ball", "Her bike"], 1, { audio: 14, transcript: "Mum, have you seen my library book? I left it on the table." }),
      q("L2", "Which picture shows what the boy wants?", ["cat", "ball", "apple", "bike"], 2, { audio: 9, pics: true, transcript: "I'm hungry. Could I have something to eat from the fruit bowl?" }),
      q("L3", "Where will the class go on Friday?", ["To the museum", "To the farm", "To the pool", "To the library"], 1, { audio: 17, transcript: "On Friday we will visit a farm, so please wear boots." }),
      q("L4", "What should students bring?", ["A hat", "A lunch box", "A pencil", "A towel"], 1, { audio: 11, transcript: "Remember to bring your own lunch box." }),
    ] },
  reading: { label: "Reading", icon: "book", minutes: 15,
    passage: { title: "The School Garden", text: ["Our class has a small garden behind the library. In March we planted beans, carrots and sunflowers.", "Every morning two students water the plants. On rainy days nobody needs to, so they count the new leaves.", "In June the sunflowers were taller than our teacher. We saved the seeds for next year."] },
    qs: [
      q("R1", "Where is the garden?", ["Behind the library", "Next to the pool", "On the roof", "In the classroom"], 0),
      q("R2", "What do students do on rainy days?", ["Water the plants", "Count new leaves", "Plant carrots", "Stay at home"], 1),
      q("R3", "Which plants did the class grow? Choose all that apply.", ["Beans", "Carrots", "Roses", "Sunflowers"], [0, 1, 3], { multi: true }),
      q("R4", "Why did the class save the seeds?", ["To eat them", "To plant next year", "To feed birds", "To sell them"], 1),
    ] },
  vocabulary: { label: "Vocabulary", icon: "pen", minutes: 6,
    rules: ["Choose the best word or picture.", "You can move between questions."],
    qs: [
      q("V1", "You use this when it rains. Which picture is it?", ["sun", "umbrella", "tree", "book"], 1, { pics: true }),
      q("V2", "What word matches this picture?", ["A tree", "A bike", "A cat", "A ball"], 2, { image: "cat" }),
      q("V3", "The opposite of “early” is …", ["late", "slow", "small", "quiet"], 0),
    ] },
  grammar: { label: "Grammar", icon: "list", minutes: 6,
    rules: ["Choose the word that completes the sentence."],
    qs: [
      q("G1", "She ___ to school every day.", ["walk", "walks", "walking", "walked"], 1),
      q("G2", "There ___ three apples on the table.", ["is", "am", "are", "be"], 2),
    ] },
  geometry: { label: "Geometry", icon: "shapes", minutes: 10,
    rules: ["Look at the picture, then work out each answer.", "Pictures are not drawn to scale.", "You can move between questions."],
    qs: [
      q("S1", "What is the area of this rectangle?", ["13 cm²", "40 cm²", "26 cm²", "45 cm²"], 1, { figure: { kind: "rect", w: 8, h: 5 }, explain: "Area is length times width: $8 \\times 5 = 40$ square centimetres." }),
      q("S2", "What is the distance around the edge (the perimeter) of the same rectangle?", ["13 cm", "40 cm", "26 cm", "18 cm"], 2, { figure: { kind: "rect", w: 8, h: 5 }, explain: "Two lengths and two widths: $8 + 5 + 8 + 5 = 26$ centimetres." }),
      q("S3", "Two angles of this triangle are 50° and 60°. What is the third angle?", ["60°", "70°", "80°", "110°"], 1, { figure: { kind: "triangle", a: 50, b: 60 }, explain: "The three angles of a triangle add up to 180°. Then 180 − 50 − 60 = 70, so the third angle is 70°." }),
      q("S4", "The radius of this circle is 6 cm. How wide is the circle across its middle (the diameter)?", ["3 cm", "6 cm", "12 cm", "36 cm"], 2, { figure: { kind: "circle", r: 6 }, explain: "The diameter is twice the radius: $2 \\times 6 = 12$ centimetres." }),
      q("S5", "Which picture shows a triangle?", ["square", "triangle", "circle", "hexagon"], 1, { pics: true }),
    ] },
  math: { label: "Math", icon: "calc", minutes: 10,
    rules: ["Work out each answer in your head or on paper.", "You can move between questions.", "You can change an answer until you hand in."],
    qs: [
      q("M1", "What is $\\frac{1}{4} + \\frac{2}{4}$ ?", ["$\\frac{3}{4}$", "$\\frac{3}{8}$", "$\\frac{2}{16}$", "$\\frac{1}{2}$"], 0, { explain: "The bottom numbers match, so add the top numbers: $\\frac{1}{4} + \\frac{2}{4} = \\frac{3}{4}$." }),
      q("M2", "What is $25 \\%$ of $80$ ?", ["$15$", "$20$", "$25$", "$40$"], 1, { explain: "$25 \\%$ is one quarter. $80 \\div 4 = 20$." }),
      q("M3", "A rectangle is 6 cm long and 4 cm wide. What is its area?", ["10 cm²", "24 cm²", "20 cm²", "48 cm²"], 1, { explain: "Area is $6 \\times 4 = 24$ square centimetres." }),
    ] },
}
const TESTS = [
  { id: "t3", title: "Practice Test 3", step: "Step 1", secs: ["listening", "reading"], mb: 18, due: "2026-12-03" },
  { id: "m1", title: "Fractions and Percentages", step: "Step 2", secs: ["math"], mb: 1, due: "2026-11-28" },
  { id: "g1", title: "Shapes and Angles", step: "Step 2", secs: ["geometry"], mb: 1 },
  { id: "w1", title: "Words and Grammar 1", step: "Step 1", secs: ["vocabulary", "grammar"], mb: 2 },
  { id: "t2", title: "Practice Test 2", step: "Step 1", secs: ["listening", "reading"], mb: 17 },
]
const test = (id) => TESTS.find((t) => t.id === id)
const qsOf = (t) => t.secs.flatMap((s) => BANK[s].qs.map((x) => ({ ...x, sec: s })))
const minutes = (t) => t.secs.reduce((n, s) => n + BANK[s].minutes, 0)
const meta = (t) => [t.step, ...t.secs.map((s) => `${BANK[s].label} ${BANK[s].qs.length}`), plural(minutes(t), "minute")].join(" · ")

const S = {
  signedIn: true, active: null, installed: false, reminders: false, saved: { t2: true }, filter: "all", lang: "en",
  attempts: [
    { id: "a1", test: "t2", at: "2026-11-14", status: "expired", answers: { L1: [1], L2: [2], L3: [0], R1: [0], R3: [0, 1] } },
    { id: "a2", test: "t2", at: "2026-11-18", status: "submitted", answers: { L1: [1], L2: [2], L3: [1], L4: [0], R1: [0], R2: [1], R3: [0, 1, 3], R4: [1] } },
    { id: "a3", test: "w1", at: "2026-11-25", status: "submitted", answers: { V1: [1], V2: [2], V3: [1], G1: [1], G2: [2] } },
  ],
}
const same = (a, b) => a.length === b.length && b.every((v) => a.includes(v))
function score(att) {
  const list = qsOf(test(att.test))
  const states = list.map((x) => { const a = att.answers[x.id] || []; return !a.length ? "blank" : same(a, x.correct) ? "correct" : "wrong" })
  const count = (s) => states.filter((v) => v === s).length
  return { list, states, correct: count("correct"), wrong: count("wrong"), blank: count("blank"), pct: Math.round((100 * count("correct")) / list.length) }
}
const attempts = (id) => S.attempts.filter((a) => a.test === id)
const best = (id) => Math.max(...attempts(id).map((a) => score(a).pct))
const number = (a) => attempts(a.test).indexOf(a) + 1

function begin(id, secIdx = 0) {
  S.active = { test: id, secIdx, qi: 0, answers: {}, plays: {}, playing: null, endAt: 0, phase: "rules", save: "saved", queue: 0 }
}
function startSection() { const A = S.active; A.phase = "run"; A.qi = 0; A.endAt = Date.now() + BANK[test(A.test).secs[A.secIdx]].minutes * 60000 }
function ensureRun(id = "t3", secIdx = 0) { if (!S.active || S.active.test !== id || S.active.secIdx !== secIdx) begin(id, secIdx); if (S.active.phase !== "run") startSection() }
function cur() { const A = S.active, t = test(A.test), key = t.secs[A.secIdx], sec = BANK[key]; return { A, t, key, sec, q: sec.qs[A.qi] } }
function submit(status = "submitted") {
  const A = S.active, a = { id: "a" + (S.attempts.length + 1), test: A.test, at: TODAY, status, answers: A.answers }
  S.attempts.push(a); S.active = null; return a
}

/* ── Shell ── */
const TABS = [["library", "Library", "home"], ["history", "History", "clock"], ["profile", "Profile", "user"]]
function banners(inRun) {
  let h = ""
  if (App.flags.offline) h += `<div class="banner" role="status">${icon("wifioff")}<span>${inRun ? "You're offline. Keep answering. Your answers are saved on this device and will be sent when you reconnect." : "You're offline. Showing what is saved on this device."}</span></div>`
  if (App.flags.update) h += `<div class="banner upd" role="status">${icon("refresh")}<span class="grow">${inRun ? "A new version is ready. It will install after you finish this test." : "A new version is ready."}</span>${inRun ? "" : `<button class="btn" data-act="update" data-fk="update">Refresh</button>`}</div>`
  return h
}
App.shell = (v) => {
  if (v.bare) return banners(v.run) + v.html
  const nav = (cls) => TABS.map(([k, label, ic]) => `<a class="${cls}" href="#${k}" data-fk="${cls || "tab"}-${k}" ${v.tab === k ? 'aria-current="page"' : ""}>${icon(ic)}<span>${label}</span></a>`).join("")
  return `${banners(false)}<div class="shell">
    <header class="appbar"><span class="brand"><b>P</b>Primary Practice</span><span class="grow"></span><a href="#profile" class="avatar" aria-label="Profile for Mia" style="text-decoration:none">M</a></header>
    <nav class="rail" aria-label="Main"><span class="brand"><b>P</b>Primary Practice</span>${nav("nav")}<a class="me" href="#profile"><span class="avatar">M</span><span><strong>Mia Tran</strong><br><span class="meta">Step 1</span></span></a></nav>
    <main class="scroll" data-scroll="main">${v.html}</main>
    <nav class="tabbar" aria-label="Main">${nav("")}</nav></div>`
}

/* ── Sign-in family ── */
const hero = (logo, title, body) => ({ bare: true, html: `<main class="hero">${logo}<h1 class="title" tabindex="-1" data-title>${title}</h1>${body}</main>` })
App.routes.signin = () => hero(`<div class="logo" aria-hidden="true">P</div>`, "Primary Practice",
  `<p class="sub">Listening and reading practice tests for TOEFL Primary, Steps 1 and 2.</p>
   ${App.flags.signerr ? `<p class="notice bad" role="alert">Sign-in could not start. Please try again.</p>` : ""}
   <button class="btn big block" data-act="signin" data-fk="signin">Sign in</button>
   <p class="reason">You will be taken to auth.icovn.me to sign in, then brought straight back here.</p>`)
App.acts.signin = (el) => { if (App.flags.signerr) return App.render(); App.go("signing-in") }
App.routes["signing-in"] = () => hero(`<div class="logo" aria-hidden="true">P</div>`, "Signing you in…",
  `<button class="btn big block" aria-busy="true" disabled>Please wait</button>`)
const held = () => App.flags.held ? `<p class="notice">${icon("cloud")}<span>3 answers are saved on this device. They will be sent after you can sign in again.</span></p>` : ""
App.routes["no-access"] = () => hero(`<div class="logo clay" aria-hidden="true">${icon("lock", "lg")}</div>`, "This account does not have access to Quiz yet",
  `<p class="sub">Ask a parent to give this account access, or use a different account.</p>${held()}
   <button class="btn big block" data-act="retry-access" data-fk="retry">Try again</button><a class="btn ghost block" href="#signin" data-act="signout-now" data-fk="other">Use a different account</a>`)
App.routes.paused = () => hero(`<div class="logo clay" aria-hidden="true">${icon("pause", "lg")}</div>`, "Your practice is paused",
  `<p class="sub">A parent has paused this account. Ask them to turn it back on.</p>${held()}
   <button class="btn big block" data-act="retry-access" data-fk="retry">Try again</button><a class="btn ghost block" href="#signin" data-act="signout-now" data-fk="other">Sign out</a>`)
App.acts["retry-access"] = () => { App.flags.held = false; S.signedIn = true; App.go("library"); App.toast("Welcome back. Your saved answers were sent.") }
App.acts["signout-now"] = () => { S.signedIn = false; S.active = null; App.go("signin") }

/* ── Library ── */
function dueChip(t) {
  if (!t.due || attempts(t.id).length) return ""
  return t.due < TODAY ? `<span class="chip bad">${icon("alert", "sm")}Was due ${day(t.due)}</span>` : `<span class="chip warn">${icon("cal", "sm")}Due ${day(t.due)}</span>`
}
function testCard(t) {
  const A = S.active, running = A?.test === t.id, done = attempts(t.id), saved = S.saved[t.id]
  const blocked = A && !running, offline = App.flags.offline && !saved && !running
  const reason = blocked ? `Finish ${test(A.test).title} first.` : offline ? "Needs a connection. Save it for offline use while you're online." : ""
  const first = BANK[t.secs[0]]
  const actions = running ? `<a class="btn" href="#${A.phase === "run" ? "run" : "rules"}" data-fk="go-${t.id}">Continue</a>`
    : `${done.length ? `<a class="btn sec" href="#result-${done.at(-1).id}" data-fk="res-${t.id}">See result</a>` : ""}
       ${reason ? `<button class="btn ${done.length ? "sec" : ""}" disabled aria-describedby="why-${t.id}">${done.length ? "Try again" : "Start test"}</button>`
        : `<a class="btn ${done.length ? "sec" : ""}" href="#test-${t.id}" data-fk="st-${t.id}">${done.length ? "Try again" : "Start test"}</a>`}`
  return `<article class="card testcard ${running ? "hl" : ""}" aria-labelledby="n-${t.id}">
    <div class="row top"><span class="ticon ${["math", "geometry"].includes(t.secs[0]) ? "clay" : ""}">${icon(first.icon)}</span><div class="grow"><h3 class="h2" id="n-${t.id}">${t.title}</h3><p class="meta">${meta(t)}</p></div></div>
    <div class="chips">${running ? `<span class="chip clay">In progress · ${BANK[t.secs[A.secIdx]].label}</span>` : ""}${dueChip(t)}${done.length ? `<span class="chip teal">Best ${best(t.id)}%</span>` : ""}${saved ? `<span class="chip good">${icon("check", "sm")}Available offline</span>` : ""}</div>
    <div class="actions">${actions}${saved ? "" : `<button class="btn ghost" data-act="save-offline" data-id="${t.id}" data-fk="dl-${t.id}" aria-label="Save ${t.title} for offline use" ${App.flags.offline ? "disabled" : ""}>${icon("download", "sm")}${t.mb} MB</button>`}</div>
    ${reason ? `<p class="reason" id="why-${t.id}">${reason}</p>` : ""}</article>`
}
function statsBlock(cls) {
  const pcts = S.attempts.map((a) => score(a).pct)
  return `<dl class="stats ${cls}"><div><dt>Attempts</dt><dd>${pcts.length}</dd></div><div><dt>Average</dt><dd>${pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : 0}%</dd></div><div><dt>Best</dt><dd>${pcts.length ? Math.max(...pcts) : 0}%</dd></div></dl>`
}
App.routes.library = () => {
  const head = `<div><h1 class="title" tabindex="-1" data-title>Welcome back, Mia</h1><p class="sub">${S.active ? "You have a test in progress." : "You have 2 tests assigned to you."}</p></div>`
  let body
  if (App.flags.loading) body = `<div class="grid two" aria-busy="true" aria-label="Loading tests"><div class="skel"></div><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>`
  else if (App.flags.error) body = `<div class="card empty" role="alert"><span class="ticon clay">${icon("alert", "lg")}</span><p class="h2">The test library could not be loaded</p><p class="sub">Check your connection and try again.</p><button class="btn" data-act="reload" data-fk="reload">Try again</button></div>`
  else if (App.flags.empty) body = `<div class="card empty"><span class="ticon">${icon("book", "lg")}</span><p class="h2">No practice tests yet</p><p class="sub">When a parent assigns one, it appears here.</p></div>`
  else {
    const match = (t) => S.filter === "all" || (S.filter === "done" ? attempts(t.id).length : !attempts(t.id).length)
    const shown = TESTS.filter(match)
    const group = (title, list) => list.length ? `<section class="stack"><h2 class="eyebrow">${title}</h2><div class="grid two">${list.map(testCard).join("")}</div></section>` : ""
    const running = shown.filter((t) => S.active?.test === t.id)
    const assigned = shown.filter((t) => t.due && !running.includes(t) && !attempts(t.id).length).sort((a, b) => a.due.localeCompare(b.due))
    const rest = shown.filter((t) => !running.includes(t) && !assigned.includes(t))
    body = `<div class="seg" role="group" aria-label="Filter tests">${[["all", "All"], ["todo", "To do"], ["done", "Done"]].map(([k, l]) => `<button data-act="filter" data-k="${k}" data-fk="f-${k}" aria-pressed="${S.filter === k}">${l}</button>`).join("")}</div>
      ${shown.length ? group("Carry on", running) + group("Assigned to you", assigned) + group("More practice", rest) : `<div class="card empty"><p class="h2">Nothing here yet</p></div>`}`
  }
  const due = TESTS.filter((t) => t.due && !attempts(t.id).length)
  return { tab: "library", html: `<div class="wrap"><div class="lib"><div class="stack lg">${head}${App.flags.loading || App.flags.error || App.flags.empty ? "" : statsBlock("lib-stats-top")}${body}</div>
    <aside class="lib-side stack" aria-label="Your progress">${statsBlock("")}<div class="card"><h2 class="eyebrow">Coming due</h2>${due.length ? due.map((t) => `<a class="duerow" href="#test-${t.id}"><span>${t.title}</span><span class="chip ${t.due < TODAY ? "bad" : "warn"}">${day(t.due)}</span></a>`).join("") : `<p class="meta">Nothing due.</p>`}</div></aside></div></div>` }
}
App.acts.filter = (el) => { S.filter = el.dataset.k; App.render() }
App.acts.reload = () => { App.flags.error = false; App.flags.loading = true; App.render(); App.later(900, () => { App.flags.loading = false; App.render(true) }) }
App.acts["save-offline"] = (el) => { const id = el.dataset.id; el.disabled = true; el.setAttribute("aria-busy", "true"); el.textContent = "Saving"; App.later(1100, () => { S.saved[id] = true; App.render(); App.toast(`${test(id).title} is saved for offline use.`) }) }
App.acts.update = () => { App.flags.update = false; App.render(); App.toast("Updated to version 4.3.0.", "refresh") }

/* ── Brief and section rules ── */
App.routes.test = (id = "t3") => {
  const t = test(id); if (!t) return App.routes.notfound()
  const n = attempts(id).length + 1, blocked = S.active && S.active.test !== id
  return { bare: true, html: `<div class="frame"><main class="scroll"><div class="wrap narrow stack lg">
    <div><a class="btn ghost" href="#library" data-fk="back">${icon("back")}Back</a></div>
    <div class="stack"><h1 class="title" tabindex="-1" data-title>${t.title}</h1><p class="sub">${t.step} · ${plural(t.secs.length, "section")} · ${plural(minutes(t), "minute")} · Attempt ${n}</p><div class="chips">${dueChip(t)}</div></div>
    <ul class="rules">${t.secs.map((s) => `<li>${icon(BANK[s].icon)}<span class="grow">${BANK[s].label}<br><span class="meta">${plural(BANK[s].qs.length, "question")} · ${BANK[s].minutes} min${BANK[s].forward ? " · forward only" : ""}</span></span></li>`).join("")}</ul>
    <p class="notice info">${icon("shield")}<span>Your answers save as you go. If the app closes, open it again and carry on where you stopped.</span></p>
    ${blocked ? `<p class="notice" id="blocked">Finish ${test(S.active.test).title} first.</p>` : ""}</div></main>
    <div class="actionbar"><button class="btn big" data-act="start" data-id="${id}" data-fk="start" ${blocked ? 'disabled aria-describedby="blocked"' : ""}>Start test</button></div></div>` }
}
App.acts.start = (el) => { begin(el.dataset.id); App.go("rules") }
App.routes.rules = () => {
  if (!S.active) begin("t3")
  const { A, t, sec } = cur()
  return { bare: true, run: true, html: `<div class="frame"><main class="scroll"><div class="wrap narrow stack lg">
    <div class="stack"><p class="eyebrow">${t.title} · Section ${A.secIdx + 1} of ${t.secs.length}</p><h1 class="title" tabindex="-1" data-title>Before you begin: ${sec.label}</h1><p class="sub">${plural(sec.qs.length, "question")} · ${sec.minutes} minutes</p></div>
    <ul class="rules">${(sec.rules || ["Read the passage, then answer.", "You can move between questions.", "You can change an answer until you hand in."]).map((r) => `<li>${icon("check")}<span>${r}</span></li>`).join("")}</ul>
    <p class="meta">${A.secIdx ? "The clock starts when you tap I'm ready." : "The clock starts when you tap I'm ready and keeps running if you leave."}</p></div></main>
    <div class="actionbar"><a class="btn sec fit" href="#library" data-fk="leave">Leave</a><button class="btn big" data-act="ready" data-fk="ready">I'm ready</button></div></div>` }
}
App.acts.ready = () => { startSection(); App.go("run") }

/* ── Runner ── */
const saveState = () => {
  const A = S.active
  if (App.flags.offline) return ["pending", "cloud", A.queue ? `Waiting to send: ${A.queue}` : "Saved on device"]
  if (A.save === "failed") return ["failed", "alert", "Did not save"]
  return A.save === "saving" ? ["saving", "refresh", "Saving…"] : ["saved", "check", "Saved"]
}
const saveHTML = () => { const [s, ic, text] = saveState(); return `<span class="save" id="save" role="status" data-state="${s}">${icon(ic, "sm")}<span>${text}</span></span>` }
function choicesHTML(x, answers, locked) {
  return `<fieldset class="choices ${x.pics ? "pics" : ""}"><legend class="sr">Answer choices</legend>${x.choices.map((c, i) => `<label class="choice"><input type="${x.multi ? "checkbox" : "radio"}" name="${x.id}" value="${i}" data-change="answer" data-fk="c-${x.id}-${i}" ${(answers || []).includes(i) ? "checked" : ""} ${locked ? "disabled" : ""}><span class="dot" aria-hidden="true">${"ABCD"[i]}</span>${x.pics ? `<span class="pic">${pic(c)}</span>` : `<span>${rich(c)}</span>`}</label>`).join("")}</fieldset>`
}
function navigator_(jumpable) {
  const { A, t } = cur()
  return `${t.secs.map((s, si) => `<div class="stack" style="gap:8px"><h3 class="eyebrow">${BANK[s].label}${si < A.secIdx ? " · finished" : si > A.secIdx ? " · not started" : ""}</h3><div class="cells">${BANK[s].qs.map((x, i) => {
    const here = si === A.secIdx && i === A.qi, ans = A.answers[x.id]?.length
    const off = si !== A.secIdx || (BANK[s].forward && !here)
    return `<button class="cell" data-act="goto" data-i="${i}" data-fk="cell-${x.id}" data-s="${ans ? "answered" : "blank"}" ${here ? 'aria-current="true"' : ""} ${off || !jumpable ? "disabled" : ""} aria-label="Question ${i + 1}, ${here ? "you are here" : ans ? "answered" : "not answered"}">${i + 1}</button>` }).join("")}</div></div>`).join("")}
    <div class="legend"><span>Filled: answered</span><span>Dashed: not answered</span><span>Outlined: you are here</span></div>
    ${BANK[t.secs[A.secIdx]].forward ? `<p class="notice">This section runs forward only. The list shows where you are but cannot move you.</p>` : ""}`
}
App.routes.run = () => {
  if (!S.active) ensureRun("t3")
  if (S.active.phase !== "run") startSection()
  const { A, t, sec, key, q: x } = cur()
  const last = A.qi === sec.qs.length - 1, lastSec = A.secIdx === t.secs.length - 1
  const played = A.plays[x.id], playing = A.playing === x.id, locked = x.audio && !played
  const audio = !x.audio ? "" : `<div class="audio"><button class="btn big block" data-act="play" data-fk="play" ${played ? "disabled" : ""}>${playing ? `<span class="eq" aria-hidden="true"><b></b><b></b><b></b></span>Playing…` : played ? `${icon("check")}Played` : `${icon("play")}Play recording`}</button>
    <p class="meta" role="status">${App.flags.playfail && played ? "The recording didn't load, and there are no plays left for this question." : playing ? "Listen carefully." : played ? "Answer now. You cannot come back to this question." : "1 play left. It cannot be paused. Play the recording to unlock the answers."}</p></div>`
  const question = `<div class="stack lg"><p class="eyebrow">${sec.label} · Question ${A.qi + 1} of ${sec.qs.length}</p>
    ${A.save === "failed" && !App.flags.offline ? `<p class="notice bad" role="alert">This answer didn't save. Please tell an adult.</p>` : ""}
    <h1 class="qprompt" tabindex="-1" data-title>${rich(x.prompt)}</h1>${audio}${x.image ? `<div class="qimage pic">${pic(x.image)}</div>` : ""}${x.figure ? figBlock(x.figure) : ""}
    ${x.multi ? `<p class="meta">Select all that apply.</p>` : ""}${choicesHTML(x, A.answers[x.id], locked || playing)}</div>`
  const pane = sec.passage ? `<div class="split" data-scroll="split"><div class="passpane"><details class="passage" ${App.passageOpen === false ? "" : "open"}><summary data-act="passage" data-fk="passage">${icon("book")}<span class="grow">${sec.passage.title}</span><span class="chev">${icon("down")}</span></summary><div class="text">${sec.passage.text.map((p) => `<p>${p}</p>`).join("")}</div></details></div><div class="qpane" data-scroll="q"><div class="wrap">${question}</div></div></div>`
    : `<div class="qpane" data-scroll="q"><div class="wrap">${question}</div></div>`
  const nextBtn = !last ? `<button class="btn" data-act="next" data-fk="next">Next</button>` : !lastSec ? `<button class="btn" data-act="finish-section" data-fk="next">Finish ${sec.label}</button>` : `<a class="btn" href="#hand-in" data-fk="next">Hand in</a>`
  return { bare: true, run: true, html: `<div class="frame"><header class="runtop"><div class="row"><button class="iconbtn" data-act="runmenu" data-fk="menu" aria-label="Open menu">${icon("more")}</button><span class="chip ${["reading", "grammar", "math"].includes(key) ? "clay" : "teal"}">${sec.label}</span><span class="grow"></span>${saveHTML()}<span class="timer" id="timer" aria-label="Time remaining">${icon("clock", "sm")}<span>${clock((A.endAt - Date.now()) / 1000)}</span></span></div>
    <div class="progress" role="progressbar" aria-label="Section progress" aria-valuemin="0" aria-valuemax="${sec.qs.length}" aria-valuenow="${A.qi + 1}"><i style="width:${(100 * (A.qi + 1)) / sec.qs.length}%"></i></div></header>
    <div class="runbody">${pane}<aside class="runside" aria-label="Questions">${navigator_(true)}</aside></div>
    <div class="actionbar"><button class="btn sec fit" data-act="prev" data-fk="prev" aria-label="Previous question" ${A.qi === 0 || sec.forward ? "disabled" : ""}>${icon("back")}</button><button class="btn sec fit jump" data-act="navsheet" data-fk="jump">${icon("grid")}<span>${A.qi + 1}/${sec.qs.length}</span></button>${nextBtn}</div></div>` }
}
App.acts.passage = (el, ev) => { ev.preventDefault(); if (matchMedia("(min-width:768px)").matches) return; const d = el.closest("details"); d.open = !d.open; App.passageOpen = d.open }
App.acts.answer = (el) => {
  const { A, q: x } = cur(), i = +el.value
  const prev = A.answers[x.id] || []
  A.answers[x.id] = x.multi ? (el.checked ? [...prev, i] : prev.filter((v) => v !== i)) : [i]
  if (!A.answers[x.id].length) delete A.answers[x.id]
  if (App.flags.offline) A.queue++; else A.save = "saving"
  App.render()
  if (!App.flags.offline) App.later(500, () => { if (S.active !== A) return; A.save = App.flags.savefail ? "failed" : "saved"; if (location.hash === "#run") App.render() })
}
App.acts.play = () => { const { A, q: x } = cur(); A.plays[x.id] = true; if (App.flags.playfail) return App.render(); A.playing = x.id; App.render(); App.later(2600, () => { if (S.active !== A) return; A.playing = null; if (location.hash === "#run") App.render() }) }
App.acts.next = () => { S.active.qi++; App.passageOpen = undefined; App.render(true) }
App.acts.prev = () => { S.active.qi--; App.render(true) }
App.acts.goto = (el) => { S.active.qi = +el.dataset.i; App.closeLayer(false); App.render(true) }
App.acts.navsheet = () => { const { A, sec } = cur(); App.open({ title: "Questions", body: () => `<p class="meta">${sec.qs.filter((x) => A.answers[x.id]).length} of ${sec.qs.length} answered in this section</p>${navigator_(true)}` }) }
App.acts.runmenu = () => App.open({ title: "Menu", body: () => `<div class="menu"><a href="#library" data-fk="m-leave">${icon("home")}<span>Leave test<small>The clock keeps running while you are away.</small></span></a><button data-act="signout-ask" data-fk="m-out">${icon("logout")}<span>Sign out</span></button></div>` })
App.acts["finish-section"] = () => {
  const { A, sec } = cur(), blank = sec.qs.filter((x) => !A.answers[x.id]).length
  App.confirm({ title: `Finish ${sec.label}?`, text: blank ? `${plural(blank, "question is", "questions are")} still blank. You cannot come back to this section.` : "You cannot come back to this section.", ok: `Finish ${sec.label}`, run: () => { A.secIdx++; A.qi = 0; A.phase = "rules"; App.go("rules") } })
}
setInterval(() => {
  const A = S.active, el = $("#timer"); if (!A || A.phase !== "run" || !el) return
  const left = (A.endAt - Date.now()) / 1000
  el.dataset.low = left <= 60; el.lastElementChild.textContent = clock(left)
  if (left <= 0) timeUp()
}, 1000)
function timeUp() { const A = S.active; S.last = { answered: Object.keys(A.answers).length, total: qsOf(test(A.test)).length, id: submit("expired").id }; App.go("time-up") }

App.routes["hand-in"] = () => {
  if (!S.active) ensureRun("m1")
  const { A, t, sec } = cur(), list = qsOf(t), answered = list.filter((x) => A.answers[x.id]).length
  const blank = sec.qs.map((x, i) => (A.answers[x.id] ? 0 : i + 1)).filter(Boolean)
  const off = App.flags.offline
  return { bare: true, run: true, html: `<div class="frame"><main class="scroll"><div class="wrap narrow stack lg"><div><h1 class="title" tabindex="-1" data-title>Hand in your test?</h1><p class="sub">Once you hand in you cannot change your answers.</p></div>
    <div class="tiles"><div class="tile"><span class="meta">Answered</span><b>${answered}</b></div><div class="tile ${list.length - answered ? "warn" : ""}"><span class="meta">Not answered</span><b>${list.length - answered}</b></div></div>
    ${blank.length ? `<p class="notice">${blank.length === 1 ? "Question" : "Questions"} ${blank.join(", ")} in ${sec.label} ${blank.length === 1 ? "is" : "are"} still blank. You have ${plural(Math.max(1, Math.ceil((A.endAt - Date.now()) / 60000)), "minute")} left.</p>` : ""}
    ${answered ? "" : `<p class="notice bad" role="alert">Nothing answered yet. Answer at least one question before handing in.</p>`}
    ${off ? `<p class="notice" id="offwhy">Handing in needs a connection. Your answers are safe on this device. Reconnect and try again.</p>` : ""}</div></main>
    <div class="actionbar"><a class="btn sec" href="#run" data-fk="keep">Keep working</a><button class="btn" data-act="handin" data-fk="handin" ${!answered || off ? "disabled" : ""} ${off ? 'aria-describedby="offwhy"' : ""}>Hand in</button></div></div>` }
}
App.acts.handin = (el) => { el.disabled = true; el.setAttribute("aria-busy", "true"); el.textContent = "Handing in…"; App.later(900, () => { if (S.active) App.go("result-" + submit().id) }) }
App.routes["time-up"] = () => {
  const l = S.last || { answered: 6, total: 8, id: "a1" }, off = App.flags.offline
  return hero(`<div class="timer" style="align-self:center;width:auto;font-size:28px" data-low="true">00:00</div>`, "Time is up",
    `<p class="sub">Your test was handed in automatically. Everything saved before time ran out has been kept${off ? "." : " and marked."}</p>
     <div class="tiles"><div class="tile"><span class="meta">Answered</span><b>${l.answered}</b></div><div class="tile warn"><span class="meta">Left blank</span><b>${l.total - l.answered}</b></div></div>
     ${off ? `<p class="notice">We'll score it as soon as you're back online.</p><button class="btn big block" data-act="checkagain" data-fk="again">Check again</button>` : `<a class="btn big block" href="#result-${l.id}" data-fk="see">See your result</a>`}`)
}
App.acts.checkagain = () => App.toast("Still offline. Your answers are safe on this device.", "wifioff")

/* ── Result, review, history ── */
App.routes.result = (id = "a2") => {
  const a = S.attempts.find((v) => v.id === id); if (!a) return App.routes.notfound()
  const t = test(a.test), r = score(a)
  const head = r.pct >= 80 ? "Well done!" : r.pct >= 50 ? "Good effort!" : "Keep practising!"
  return { tab: "history", html: `<div class="wrap narrow stack lg" style="text-align:center">
    <div><p class="eyebrow">${t.title} · Attempt ${number(a)}</p><h1 class="title" tabindex="-1" data-title>${head}</h1>${r.pct === best(a.test) && number(a) > 1 ? `<p class="sub">Your best score so far.</p>` : ""}</div>
    <div class="ring" style="--p:${r.pct}%" role="img" aria-label="Score ${r.pct} percent, ${r.correct} of ${r.list.length}"><div><b class="num">${r.pct}%</b><span class="meta num">${r.correct} / ${r.list.length}</span></div></div>
    <div class="chips" style="justify-content:center"><span class="chip good">${r.correct} correct</span><span class="chip bad">${r.wrong} wrong</span><span class="chip">${r.blank} left blank</span>${a.status === "expired" ? `<span class="chip warn">Time ran out</span>` : ""}</div>
    <div class="card stack" style="text-align:left">${t.secs.map((s) => { const idx = r.list.map((x, i) => (x.sec === s ? i : -1)).filter((i) => i >= 0), ok = idx.filter((i) => r.states[i] === "correct").length
      return `<div class="stack" style="gap:6px"><div class="row"><strong class="grow">${BANK[s].label}</strong><span class="num meta">${ok} of ${idx.length}</span></div><div class="bar ${["reading", "grammar", "math"].includes(s) ? "clay" : ""}"><i style="width:${(100 * ok) / idx.length}%"></i></div></div>` }).join("")}</div>
    <div class="actions"><a class="btn sec" href="#library" data-fk="lib">Back to library</a><a class="btn" href="#review-${a.id}-0" data-fk="rev">Review answers</a></div>
    <p class="reason">This is a practice score, not an official TOEFL Primary scaled score.</p></div>` }
}
App.routes.review = (id = "a2", n = "0") => {
  const a = S.attempts.find((v) => v.id === id); if (!a) return App.routes.notfound()
  const r = score(a), i = Math.min(+n, r.list.length - 1), x = r.list[i], state = r.states[i], mine = a.answers[x.id] || []
  const cells = () => `<div class="cells">${r.list.map((y, k) => `<a class="cell" href="#review-${id}-${k}" data-s="${r.states[k]}" data-fk="rc-${k}" ${k === i ? 'aria-current="true"' : ""} aria-label="Question ${k + 1}, ${r.states[k]}">${k + 1}</a>`).join("")}</div><div class="legend"><span>Green: correct</span><span>Red: wrong</span><span>Dashed: left blank</span></div>`
  App.reviewCells = cells
  const chip = { correct: `<span class="chip good">${icon("check", "sm")}Correct</span>`, wrong: `<span class="chip bad">${icon("x", "sm")}Wrong</span>`, blank: `<span class="chip">${icon("minus", "sm")}Left blank</span>` }[state]
  const sec = BANK[x.sec]
  return { bare: true, html: `<div class="frame"><main class="scroll" data-scroll="main"><div class="wrap"><div class="reviewgrid"><div class="stack lg">
    <div class="row wrapf"><a class="btn ghost" href="#result-${id}" data-fk="back">${icon("back")}Back to result</a><span class="grow"></span>${chip}</div>
    <p class="eyebrow">${sec.label} · Question ${i + 1} of ${r.list.length}</p>
    ${sec.passage ? `<details class="passage"><summary>${icon("book")}<span class="grow">${sec.passage.title}</span></summary><div class="text">${sec.passage.text.map((p) => `<p>${p}</p>`).join("")}</div></details>` : ""}
    <h1 class="qprompt" tabindex="-1" data-title>${rich(x.prompt)}</h1>${x.image ? `<div class="qimage pic">${pic(x.image)}</div>` : ""}${x.figure ? figBlock(x.figure) : ""}
    ${x.audio ? `<div class="stack"><button class="btn sec" data-act="replay" data-fk="replay">${icon("headphones")}Replay audio</button><p class="meta">“${x.transcript}”</p></div>` : ""}
    <ul class="choices ${x.pics ? "pics" : ""}" aria-label="Answer choices">${x.choices.map((c, k) => { const ok = x.correct.includes(k), sel = mine.includes(k), v = ok ? "correct" : sel ? "wrong" : ""
      return `<li><div class="choice" ${v ? `data-v="${v}"` : ""}><span class="dot" aria-hidden="true">${"ABCD"[k]}</span>${x.pics ? `<span class="pic">${pic(c)}</span>` : `<span>${rich(c)}</span>`}${v ? `<span class="tag">${sel ? (ok ? "Your answer ✓" : "Your answer ✗") : "Correct answer"}</span>` : ""}</div></li>` }).join("")}</ul>
    ${state === "blank" ? `<p class="notice">Question ${i + 1} was left blank.</p>` : ""}
    ${x.explain ? `<div class="solution"><p class="eyebrow">Worked solution</p><p>${rich(x.explain)}</p></div>` : ""}</div>
    <aside class="card stack" aria-label="Jump to a question"><h2 class="eyebrow">Jump to a question</h2>${cells()}</aside></div></div></main>
    <div class="actionbar">${i ? `<a class="btn sec fit" href="#review-${id}-${i - 1}" data-fk="rprev" aria-label="Previous question">${icon("back")}</a>` : `<button class="btn sec fit" disabled aria-label="Previous question">${icon("back")}</button>`}<button class="btn sec fit jump" data-act="reviewjump" data-fk="rjump">${icon("grid")}${i + 1}/${r.list.length}</button>${i < r.list.length - 1 ? `<a class="btn" href="#review-${id}-${i + 1}" data-fk="rnext">Next</a>` : `<a class="btn" href="#result-${id}" data-fk="rnext">Done</a>`}</div></div>` }
}
App.acts.reviewjump = () => App.open({ title: "Jump to a question", body: () => App.reviewCells() })
App.acts.replay = () => App.toast("Playing the recording (sound is not part of the prototype).", "headphones")
App.routes.history = () => {
  const list = App.flags.empty ? [] : [...S.attempts].reverse()
  return { tab: "history", html: `<div class="wrap stack lg"><div><h1 class="title" tabindex="-1" data-title>Attempt history</h1><p class="sub">Every test you have finished, newest first.</p></div>
    ${list.length ? `<ul class="card flush">${list.map((a) => `<li class="hist"><div><strong>${test(a.test).title}</strong><br><span class="meta">Attempt ${number(a)} · ${day(a.at)}</span></div><span class="chip ${a.status === "expired" ? "warn" : "teal"}">${a.status === "expired" ? "Time ran out" : "Handed in"}</span><strong class="num" style="font-size:20px">${score(a).pct}%</strong><div class="links"><a class="btn sec" href="#result-${a.id}" data-fk="h-r-${a.id}">Result</a><a class="btn ghost" href="#review-${a.id}-0" data-fk="h-v-${a.id}">Review</a></div></li>`).join("")}</ul>`
      : `<div class="card empty"><span class="ticon">${icon("clock", "lg")}</span><p class="h2">No finished attempts yet</p><a class="btn" href="#library">Find a test</a></div>`}</div>` }
}

/* ── Profile ── */
App.routes.profile = () => {
  const saved = TESTS.filter((t) => S.saved[t.id])
  return { tab: "profile", html: `<div class="wrap narrow stack lg"><h1 class="title" tabindex="-1" data-title>Profile</h1>
    <div class="card row"><span class="avatar" style="width:52px;height:52px;font-size:22px">M</span><div class="grow"><p class="h2">Mia Tran</p><p class="meta break">mia@example.com · Step 1 · Signed in with auth.icovn.me</p></div></div>
    <section class="stack"><h2 class="eyebrow">App</h2><div class="card flush">
      <div class="setting"><span class="ticon">${icon("download")}</span><div class="grow"><strong>Home screen app</strong><p class="meta">${S.installed ? "Installed, running as an app" : "Not installed"}</p></div>${S.installed ? `<span class="chip good">Installed</span>` : `<button class="btn sec" data-act="install" data-fk="install">Install</button>`}</div>
      <div class="setting"><span class="ticon">${icon("bell")}</span><div class="grow"><strong>Practice reminders</strong><p class="meta">${S.reminders ? "Daily at 4:30 pm" : "Off"}</p></div><button class="btn sec" data-act="reminders" data-fk="rem" aria-pressed="${S.reminders}">${S.reminders ? "Turn off" : "Turn on"}</button></div>
      <div class="setting"><div class="grow field"><label for="lang">Language</label><select class="input" id="lang" data-change="lang" data-fk="lang">${[["en", "English"], ["de", "Deutsch"], ["es", "Español"], ["fr", "Français"], ["it", "Italiano"], ["ja", "日本語"]].map(([k, l]) => `<option value="${k}" ${S.lang === k ? "selected" : ""}>${l}</option>`).join("")}</select></div></div></div></section>
    <section class="stack"><h2 class="eyebrow">Saved for offline</h2><div class="card flush">${saved.length ? saved.map((t) => `<div class="setting"><div class="grow"><strong>${t.title}</strong><p class="meta">${t.step} · ${t.mb} MB</p></div><button class="iconbtn" data-act="unsave" data-id="${t.id}" data-fk="un-${t.id}" aria-label="Remove ${t.title} from this device">${icon("trash")}</button></div>`).join("") : `<div class="setting"><p class="meta">Nothing saved yet. Use the download button on a test while you're online.</p></div>`}</div></section>
    <p class="meta">Version 4.2.0 · ${App.flags.update ? "update ready" : "up to date"}</p>
    <button class="btn danger sec" data-act="signout-ask" data-fk="so">${icon("logout")}Sign out</button></div>` }
}
App.acts.lang = (el) => { S.lang = el.value; App.toast("Language saved. The prototype text stays in English.") }
App.acts.unsave = (el) => { delete S.saved[el.dataset.id]; App.render(true); App.toast(`${test(el.dataset.id).title} removed from this device.`, "trash") }
App.acts.install = () => App.open({ title: "Add to your home screen", body: () => `<p>Opens full screen, keeps your tests ready offline, and never loses an answer.</p><div class="actions"><button class="btn sec" data-act="close" data-fk="i-no">Not now</button><button class="btn" data-act="do-install" data-fk="i-yes">Install</button></div>` })
App.acts["do-install"] = () => { S.installed = true; App.closeLayer(); App.render(); App.toast("Installed. Open it from your home screen.") }
App.acts.reminders = () => { if (S.reminders) { S.reminders = false; App.render(); return App.toast("Reminders turned off.", "bell") } App.confirm({ title: "Allow reminders?", text: "Primary Practice would like to send a short reminder to practise each afternoon.", ok: "Allow", run: () => { S.reminders = true; App.render(); App.toast("Reminders turned on.", "bell") } }) }
App.acts["signout-ask"] = () => App.confirm({ title: "Sign out?", text: "You will need to sign in again. Tests saved for offline use will be removed from this device.", ok: "Sign out", danger: true, run: () => { S.saved = {}; App.acts["signout-now"]() } })

App.routes["run-error"] = () => hero(`<div class="logo clay" aria-hidden="true">${icon("alert", "lg")}</div>`, "Something went wrong",
  `<p class="sub">Your test could not be loaded. Nothing is lost. Every answer you've given is saved on this device.</p><a class="btn big block" href="#run">Try again</a><a class="btn ghost block" href="#library">Back to library</a>`)
App.routes.notfound = () => hero(`<div class="logo clay" aria-hidden="true">?</div>`, "That page isn't here", `<a class="btn big block" href="#library">Back to library</a>`)

App.guard = (key) => (!S.signedIn && !["signin", "signing-in", "no-access", "paused"].includes(key) ? "signin" : null)
App.after = (key) => { if (key === "signing-in") App.later(900, () => { if (location.hash === "#signing-in") { S.signedIn = true; App.go("library") } }) }
App.onState = (k, on) => { if (k === "offline" && !on && S.active?.queue) { App.toast(`Back online. ${plural(S.active.queue, "answer")} sent.`); S.active.queue = 0; S.active.save = "saved" } }
App.states = [["offline", "Offline"], ["loading", "Library is loading"], ["error", "Library fails to load"], ["empty", "Nothing assigned or finished"], ["savefail", "Answers fail to save"], ["playfail", "Recording fails to play"], ["update", "New version is ready"], ["signerr", "Sign-in cannot start"], ["held", "Answers waiting while access is off"]]
const signed = (fn) => () => { S.signedIn = true; fn && fn() }
App.screens = [
  ["Sign in", [["Sign in", "signin", () => { S.signedIn = false }], ["Signing in", "signing-in"], ["No access", "no-access", () => { S.signedIn = false }], ["Paused by a parent", "paused", () => { S.signedIn = false; App.flags.held = true }]]],
  ["Library", [["Library", "library", signed(() => { S.active = null })], ["With a test in progress", "library", signed(() => ensureRun("t3"))], ["Test brief", "test-t3", signed(() => { S.active = null })], ["History", "history", signed()], ["Profile", "profile", signed()]]],
  ["Taking a test", [["Section rules", "rules", signed(() => begin("t3"))], ["Listening", "run", signed(() => { begin("t3"); startSection() })], ["Picture choices", "run", signed(() => { begin("t3"); startSection(); S.active.qi = 1 })], ["Reading with passage", "run", signed(() => { begin("t3", 1); startSection() })], ["Vocabulary", "run", signed(() => { begin("w1"); startSection() })], ["Grammar", "run", signed(() => { begin("w1", 1); startSection() })], ["Math", "run", signed(() => { begin("m1"); startSection() })], ["One minute left", "run", signed(() => { begin("m1"); startSection(); S.active.endAt = Date.now() + 59000 })], ["Hand in", "hand-in", signed(() => { begin("m1"); startSection(); S.active.answers = { M1: [0] } })], ["Time is up", "time-up", signed(() => { S.active = null })], ["Test fails to load", "run-error", signed()]]],
  ["Afterwards", [["Result", "result-a2", signed()], ["Review", "review-a2-3", signed()], ["Page not found", "notfound", signed()]]],
]
App.start("library")
