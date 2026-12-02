/* Admin app. Sample data only. */
const clone = (v) => JSON.parse(JSON.stringify(v))
let serial = 100
const nid = (p) => p + ++serial
const slugify = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")

const Q = (id, prompt, choices, correct, extra = {}) => ({ id, prompt, type: [].concat(correct).length > 1 ? "multi" : "single", points: 1, tags: [], choices: choices.map((t, i) => ({ t, ok: [].concat(correct).includes(i) })), ...extra })
const G = (id, stim, questions) => ({ id, stim, questions })
const SEC = (id, title, type, minutes, groups, extra = {}) => ({ id, title, type, minutes, forward: type === "listening", change: type !== "listening", maxPlays: type === "listening" ? 1 : "", instructions: type === "listening" ? ["Each recording plays one time.", "You cannot go back to a question."] : ["You can move between questions."], groups, ...extra })

const listening = () => SEC("s1", "Listening", "listening", 8, [
  G("g1", { type: "audio", media: "m1" }, [Q("k1", "What is the girl looking for?", ["Her umbrella", "Her book", "Her ball", "Her bike"], 1, { tags: ["details"] })]),
  G("g2", { type: "audio", media: "m2" }, [Q("k2", "Where will the class go on Friday?", ["To the museum", "To the farm", "To the pool", "To the library"], 1)]),
])
const reading = () => SEC("s2", "Reading", "reading", 15, [
  G("g3", { type: "passage", title: "The School Garden", text: "Our class has a small garden behind the library. In March we planted beans, carrots and sunflowers." }, [
    Q("k3", "Where is the garden?", ["Behind the library", "Next to the pool", "On the roof"], 0),
    Q("k4", "Which plants did the class grow? Choose all that apply.", ["Beans", "Carrots", "Roses", "Sunflowers"], [0, 1, 3], { points: 2 }),
  ]),
])
const fractions = () => SEC("s5", "Math", "math", 10, [G("g6", null, [
  Q("k8", "What is $\\frac{1}{4} + \\frac{2}{4}$ ?", ["$\\frac{3}{4}$", "$\\frac{3}{8}$", "$\\frac{1}{2}$"], 0, { locked: true, tags: ["fractions"], explain: "Add the top numbers: $\\frac{1}{4} + \\frac{2}{4} = \\frac{3}{4}$." }),
  Q("k9", "What is $25 \\%$ of $80$ ?", ["$15$", "$20$", "$40$"], 1, { locked: true, tags: ["percentages"], explain: "One quarter of 80 is 20." }),
])])
const geometry = () => SEC("s7", "Geometry", "geometry", 10, [G("g8", null, [
  Q("k12", "What is the area of this rectangle?", ["13 cm²", "40 cm²", "26 cm²", "45 cm²"], 1, { tags: ["area"], figure: { kind: "rect", w: 8, h: 5 }, explain: "Area is length times width: $8 \\times 5 = 40$ square centimetres." }),
  Q("k13", "Two angles of this triangle are 50° and 60°. What is the third angle?", ["60°", "70°", "80°", "110°"], 1, { tags: ["angles"], figure: { kind: "triangle", a: 50, b: 60 }, explain: "The three angles of a triangle add up to 180°, so 180 − 50 − 60 = 70°." }),
  Q("k14", "The radius of this circle is 6 cm. What is its diameter?", ["3 cm", "6 cm", "12 cm", "36 cm"], 2, { tags: ["circles"], figure: { kind: "circle", r: 6 } }),
  Q("k15", "Which picture shows a triangle?", ["pic:square", "pic:triangle", "pic:circle", "pic:hexagon"], 1, { tags: ["shapes"] }),
])])
const words = () => SEC("s6", "Vocabulary", "vocabulary", 6, [G("g7", null, [Q("k10", "You use this when it rains. Which picture is it?", ["pic:sun", "pic:umbrella", "pic:tree", "pic:book"], 1), Q("k11", "The opposite of “early” is …", ["late", "slow", "small"], 0)])])

const practiceTwo = () => { const c = [listening(), reading()]; c[1].groups[0].questions[1].points = 1; return c }
function makeQuizzes() {
  const q1draft = [listening(), reading(), SEC("s3", "Grammar", "grammar", 6, [])]
  q1draft[1].groups[0].questions.push(Q("k5", "Half of 12 is $\\frac{12}{2$ . How many is that?", ["4", "6", "8"], 1))
  return [
    { id: "q1", title: "Practice Test 3", slug: "practice-test-3", level: "Step 1", pub: { v: 2, at: "2026-11-12", content: [listening(), reading()] }, draft: { v: 3, rev: 7, content: q1draft }, visibility: "assigned", assigned: { l1: "2026-12-03", l3: "" }, updated: "2026-11-30" },
    { id: "q2", title: "Fractions and Percentages", slug: "fractions-and-percentages", level: "Step 2", pub: { v: 1, at: "2026-11-20", content: [fractions()] }, draft: null, visibility: "assigned", assigned: { l1: "2026-11-28", l2: "2026-12-07" }, updated: "2026-11-20" },
    { id: "q3", title: "Words and Grammar 1", slug: "words-and-grammar-1", level: "Step 1", pub: { v: 1, at: "2026-11-03", content: [words()] }, draft: null, visibility: "everyone", assigned: {}, updated: "2026-11-03" },
    { id: "q4", title: "Reading Practice", slug: "reading-practice", level: "Step 2", pub: null, draft: { v: 1, rev: 2, content: [reading()] }, visibility: "everyone", assigned: {}, updated: "2026-11-27" },
    { id: "q7", title: "Shapes and Angles", slug: "shapes-and-angles", level: "Step 2", pub: { v: 1, at: "2026-11-30", content: [geometry()] }, draft: { v: 2, rev: 3, content: [geometry()] }, visibility: "assigned", assigned: { l2: "2026-12-10" }, updated: "2026-12-01" },
    { id: "q6", title: "Practice Test 2", slug: "practice-test-2", level: "Step 1", pub: { v: 1, at: "2026-11-05", content: practiceTwo() }, draft: null, visibility: "everyone", assigned: {}, updated: "2026-11-05" },
    { id: "q5", title: "Warm-up Quiz", slug: "warm-up", level: "Step 1", pub: { v: 1, at: "2026-09-02", content: [words()] }, draft: null, archived: true, visibility: "everyone", assigned: {}, updated: "2026-10-01" },
  ]
}
const S = {
  signedIn: true,
  quizzes: makeQuizzes(),
  learners: [
    { id: "l1", name: "Mia Tran", email: "mia@example.com", level: "Step 1", paused: false },
    { id: "l2", name: "Leo Tran", email: "leo@example.com", level: "Step 2", paused: false },
    { id: "l3", name: "Ana Tran", email: "ana@example.com", level: "Step 1", paused: true },
    { id: "l4", name: "Sam Tran", email: "sam@example.com", level: "Step 2", paused: false, self: true },
  ],
  attempts: [
    { id: "r1", learner: "l1", quiz: "q3", v: 1, at: "2026-11-25", pct: 50, picks: [[1], [1]] },
    { id: "r2", learner: "l2", quiz: "q2", v: 1, at: "2026-11-24", pct: 100, picks: [[0], [1]] },
    { id: "r3", learner: "l1", quiz: "q6", v: 1, at: "2026-11-18", pct: 75, picks: [[1], [1], [0], [0, 1]] },
    { id: "r4", learner: "l2", quiz: "q3", v: 1, at: "2026-11-15", pct: 50, picks: [[2], [0]] },
    { id: "r5", learner: "l1", quiz: "q6", v: 1, at: "2026-11-14", pct: 25, picks: [[0], [], [0], [2]] },
  ],
  media: [
    { id: "m1", name: "library-book.mp3", kind: "audio", size: 212, secs: 14, at: "2026-11-01" },
    { id: "m2", name: "farm-trip.mp3", kind: "audio", size: 268, secs: 17, at: "2026-11-01" },
    { id: "m3", name: "school-garden.png", kind: "image", size: 143, pic: "tree", at: "2026-11-04" },
    { id: "m4", name: "weather-report.mp3", kind: "audio", size: 351, secs: 22, at: "2026-11-27" },
    { id: "m5", name: "fruit-bowl.webp", kind: "image", size: 88, pic: "apple", at: "2026-11-28" },
  ],
  requests: [
    { id: "n1", template: "Adding fractions", count: 3, level: "Step 2", status: "ready", at: "2026-11-29" },
    { id: "n2", template: "Percentage of a quantity", count: 5, level: "Step 2", status: "queued", at: "2026-12-01" },
    { id: "n3", template: "Percentage of a quantity", count: 2, level: "Step 1", status: "failed", at: "2026-11-26" },
    { id: "n4", template: "Area of a rectangle", count: 2, level: "Step 2", status: "ready", at: "2026-12-01" },
  ],
  candidates: [
    ["c1", "n1", "in_review", "$\\frac{2}{7} + \\frac{3}{7}$", ["$\\frac{5}{7}$", "$\\frac{5}{14}$", "$\\frac{6}{7}$"], 0, true],
    ["c2", "n1", "in_review", "$\\frac{1}{5} + \\frac{3}{5}$", ["$\\frac{4}{10}$", "$\\frac{4}{5}$", "$\\frac{3}{5}$"], 1, false],
    ["c3", "n1", "approved", "$\\frac{3}{8} + \\frac{2}{8}$", ["$\\frac{5}{8}$", "$\\frac{5}{16}$", "$\\frac{6}{8}$"], 0, true],
    ["c4", "n1", "approved", "$\\frac{4}{9} + \\frac{1}{9}$", ["$\\frac{3}{9}$", "$\\frac{5}{9}$", "$\\frac{5}{18}$"], 1, true],
    ["c5", "n3", "rejected", "$30 \\%$ of $50$", ["$15$", "$30$", "$20$"], 0, true],
  ].map(([id, req, status, expr, choices, correct, valid]) => ({ id, req, status, prompt: `What is ${expr} ?`, choices, correct, valid })).concat([
    { id: "c6", req: "n4", status: "in_review", valid: true, correct: 0, figure: { kind: "rect", w: 9, h: 4 }, prompt: "What is the area of this rectangle?", choices: ["36 cm²", "26 cm²", "13 cm²"] },
    { id: "c7", req: "n4", status: "in_review", valid: true, correct: 0, figure: { kind: "rect", w: 6, h: 3 }, prompt: "What is the area of this rectangle?", choices: ["18 cm²", "18 cm", "9 cm²"] },
  ]),
  filter: { quizzes: "all", media: "all", cands: "in_review", rollup: "quiz", learner: "", quiz: "", qsearch: "", qtype: "", search: "", lsearch: "", msearch: "" },
}
const quiz = (id) => S.quizzes.find((z) => z.id === id)
const learner = (id) => S.learners.find((l) => l.id === id)
const media = (id) => S.media.find((m) => m.id === id)
const count = (content) => content.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.questions.length, 0), 0)
const mins = (content) => content.reduce((n, s) => n + (+s.minutes || 0), 0)
const questionsOf = (content) => content.flatMap((s) => s.groups.flatMap((g) => g.questions.map((x) => ({ x, s, g }))))
const plain = (t) => t.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}?/g, "$1/$2").replace(/\\(times|div)/g, (m, o) => (o === "div" ? "÷" : "×")).replace(/[$\\{}]/g, "").replace(/\s+/g, " ").trim()
const choiceHTML = (t) => t.startsWith("pic:") ? `<span class="pic">${pic(t.slice(4))}</span>` : `<span class="break">${rich(t)}</span>`
const usedBy = (mid) => S.quizzes.reduce((n, z) => n + [z.pub, z.draft].filter(Boolean).flatMap((v) => v.content.flatMap((s) => s.groups)).filter((g) => g.stim?.media === mid).length, 0)

/* The figure and the marked answer must agree. Returns a message, or "" when they do. */
function figMismatch(x) {
  const f = x.figure; if (!f || !figOk(f)) return ""
  const right = x.choices.filter((c) => c.ok).map((c) => String(c.t).trim()), p = x.prompt.toLowerCase()
  let want = ""
  if (f.kind === "rect" && p.includes("area")) want = `${f.w * f.h} cm²`
  else if (f.kind === "rect" && p.includes("perimeter")) want = `${2 * (+f.w + +f.h)} cm`
  else if (f.kind === "triangle" && p.includes("third angle")) want = `${180 - f.a - f.b}°`
  else if (f.kind === "circle" && p.includes("diameter")) want = `${2 * f.r} cm`
  else if (f.kind === "triangle" && p.includes("°") && !p.includes(`${f.a}°`)) return "The angles in the question text do not match the figure."
  return want && !right.includes(want) ? `The marked answer does not match the figure. It should be ${want}.` : ""
}
function violations(z) {
  const out = [], c = z.draft?.content || [], base = `editor-${z.id}`
  if (!c.length) out.push({ text: "The quiz has no sections.", to: base })
  c.forEach((s) => {
    if (!s.groups.length) out.push({ text: `Section “${s.title}” has no questions.`, to: `${base}-s-${s.id}` })
    s.groups.forEach((g) => { if (!g.questions.length) out.push({ text: `A question group in “${s.title}” is empty.`, to: `${base}-g-${g.id}` }) })
  })
  questionsOf(c).forEach(({ x }, i) => {
    const ok = x.choices.filter((ch) => ch.ok).length, to = `${base}-q-${x.id}`
    if (x.choices.length < 2) out.push({ text: `Question ${i + 1} needs at least 2 choices.`, to })
    if (x.type === "single" ? ok !== 1 : ok < 1) out.push({ text: `Question ${i + 1} has the wrong number of correct answers.`, to })
    if (figMismatch(x)) out.push({ text: `Question ${i + 1}: ${figMismatch(x)}`, to })
    if (x.figure && !figOk(x.figure)) out.push({ text: `Question ${i + 1} has a figure whose sizes do not work.`, to })
    if ([x.prompt, ...x.choices.map((ch) => ch.t)].some(badFormula)) out.push({ text: `Question ${i + 1} has a formula that cannot be shown.`, to })
  })
  return out
}

/* ── Shell ── */
const NAV = [["overview", "Overview", "home"], ["quizzes", "Quizzes", "book"], ["questions", "Questions", "list"], ["media", "Media", "image"], ["learners", "Learners", "users"], ["results", "Results", "chart"], ["math", "Math", "calc"]]
App.shell = (v) => {
  if (v.bare) return v.html
  const current = (k) => (v.nav === k ? 'aria-current="page"' : "")
  const offline = App.flags.offline ? `<div class="banner" role="status">${icon("wifioff")}<span>You're offline. Changes cannot be saved until you reconnect.</span></div>` : ""
  const main = v.editor ? `<main class="editorwrap">${v.html}</main>` : `<main class="scroll" data-scroll="main">${v.html}</main>`
  const tabs = NAV.filter((n) => ["overview", "quizzes", "learners", "results"].includes(n[0]))
  return `${offline}<div class="ashell">
    <nav class="side" aria-label="Admin"><div class="mark"><b>P</b><span>Primary Practice<br><small>Admin</small></span></div>${NAV.map(([k, l, ic]) => `<a href="#${k}" data-fk="side-${k}" ${current(k)}>${icon(ic)}${l}</a>`).join("")}<button data-act="account" data-fk="side-acc">${icon("user")}Sam</button></nav>
    <header class="abar">${v.back ? `<a class="iconbtn" href="#${v.back}" aria-label="Back" data-fk="abar-back">${icon("back")}</a>` : ""}<span class="where">${esc(v.title || "Admin")}</span><button class="iconbtn" data-act="account" data-fk="abar-acc" aria-label="Account">${icon("user")}</button></header>
    ${main}
    <nav class="atabs" aria-label="Admin">${tabs.map(([k, l, ic]) => `<a href="#${k}" data-fk="tab-${k}" ${current(k)}>${icon(ic)}${l}</a>`).join("")}<button data-act="more" data-fk="tab-more" ${["questions", "media", "math"].includes(v.nav) ? 'aria-current="page"' : ""}>${icon("dots")}More</button></nav></div>`
}
App.acts.more = () => App.open({ title: "More", body: () => `<div class="menu">${NAV.filter((n) => ["questions", "media", "math"].includes(n[0])).map(([k, l, ic]) => `<a href="#${k}" data-fk="more-${k}">${icon(ic)}<span>${l}</span></a>`).join("")}</div>` })
App.acts.account = () => App.open({ title: "Account", body: () => `<div class="row"><span class="avatar">S</span><div><strong>Sam Tran</strong><p class="meta">sam@example.com · Quiz admin</p></div></div><div class="menu"><button data-act="signout" data-fk="so">${icon("logout")}<span>Sign out</span></button></div>` })
App.acts.signout = () => { S.signedIn = false; App.go("signin") }

const page = (nav, title, html, extra = {}) => ({ nav, title, html: `<div class="wrap ${extra.narrow ? "narrow" : ""} stack lg">${html}</div>`, ...extra })
const head = (title, sub, actions = "") => `<div class="pagehead"><div class="grow"><h1 class="title break" tabindex="-1" data-title>${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ""}</div>${actions ? `<div class="actions">${actions}</div>` : ""}</div>`
const empty = (ic, title, text, action = "") => `<div class="card empty"><span class="ticon">${icon(ic, "lg")}</span><p class="h2">${title}</p>${text ? `<p class="sub">${text}</p>` : ""}${action}</div>`
function gate(noun) {
  if (App.flags.loading) return `<div class="stack" aria-busy="true" aria-label="Loading ${noun}"><div class="skel"></div><div class="skel"></div><div class="skel"></div></div>`
  if (App.flags.error) return `<div class="card empty" role="alert"><span class="ticon clay">${icon("alert", "lg")}</span><p class="h2">Could not load ${noun}</p><button class="btn" data-act="reload" data-fk="reload">Try again</button></div>`
  return ""
}
App.acts.reload = () => { App.flags.error = false; App.flags.loading = true; App.render(); App.later(800, () => { App.flags.loading = false; App.render(true) }) }
const seg = (key, items) => `<div class="seg" role="group" aria-label="Filter">${items.map(([v, l]) => `<button data-act="setfilter" data-k="${key}" data-v="${v}" data-fk="seg-${key}-${v}" aria-pressed="${S.filter[key] === v}">${l}</button>`).join("")}</div>`
App.acts.setfilter = (el) => { S.filter[el.dataset.k] = el.dataset.v; App.render() }
App.acts.selfilter = (el) => { S.filter[el.dataset.k] = el.value; App.render() }
App.acts.search = (el) => { S.filter[el.dataset.k] = el.value; const box = $("#results"); if (box) box.innerHTML = App.results() }
const search = (key, label) => `<div class="search"><label class="sr" for="${key}">${label}</label><input class="input" type="search" id="${key}" placeholder="${label}" value="${esc(S.filter[key])}" data-input="search" data-k="${key}" data-fk="${key}"></div>`
const status = (z) => [z.archived ? `<span class="chip">${icon("archive", "sm")}Archived</span>` : z.pub ? `<span class="chip good">Published v${z.pub.v}</span>` : `<span class="chip warn">Never published</span>`, z.draft ? `<span class="chip clay">Draft v${z.draft.v}</span>` : ""].join("")
const visChip = (z) => z.visibility === "everyone" ? `<span class="chip">Everyone</span>` : `<span class="chip teal">${plural(Object.keys(z.assigned).length, "learner")} assigned</span>`
const blocked = () => App.flags.offline ? (App.toast("You're offline. Nothing was changed.", "wifioff"), true) : false

/* ── Sign-in ── */
const hero = (logo, title, body) => ({ bare: true, html: `<main class="hero">${logo}<h1 class="title" tabindex="-1" data-title>${title}</h1>${body}</main>` })
App.routes.signin = () => hero(`<div class="logo deep" aria-hidden="true">P</div>`, "Primary Practice Admin", `<p class="sub">Manage quizzes, media, learners and results.</p><button class="btn big block" data-act="signin" data-fk="signin">Sign in</button><p class="reason">You will be taken to auth.icovn.me to sign in. Your account needs the quiz admin role.</p>`)
App.acts.signin = () => { S.signedIn = true; App.go("overview") }
App.routes["not-admin"] = () => hero(`<div class="logo clay" aria-hidden="true">${icon("lock", "lg")}</div>`, "This account is not a quiz admin", `<p class="sub">Sign in with an admin account, or ask for the admin role in the sign-in console. A new role can take up to 8 hours to apply, or sign in again.</p><button class="btn big block" data-act="signout" data-fk="other">Use a different account</button>`)

/* ── Overview ── */
App.routes.overview = () => {
  const g = gate("the overview")
  const drafts = S.quizzes.filter((z) => z.draft), review = S.candidates.filter((c) => c.status === "in_review").length
  const overdue = S.quizzes.flatMap((z) => Object.entries(z.assigned).filter(([l, d]) => d && d < TODAY && !S.attempts.some((a) => a.quiz === z.id && a.learner === l)).map(([l, d]) => ({ z, l: learner(l), d })))
  const attention = [
    ...drafts.map((z) => { const n = violations(z).length; return `<a class="item" href="#quiz-${z.id}"><span class="ticon ${n ? "clay" : ""}">${icon(n ? "alert" : "check")}</span><span class="name"><strong>${esc(z.title)}</strong><br><span class="meta">${n ? `Draft has ${plural(n, "problem")} to fix` : "Draft is ready to publish"}</span></span><span class="end">${icon("chev")}</span></a>` }),
    review ? `<a class="item" href="#math-review"><span class="ticon">${icon("calc")}</span><span class="name"><strong>${plural(review, "math question")} to review</strong><br><span class="meta">Nothing is used until you approve it</span></span><span class="end">${icon("chev")}</span></a>` : "",
    ...overdue.map((o) => `<a class="item" href="#learner-${o.l.id}"><span class="ticon clay">${icon("cal")}</span><span class="name"><strong>${esc(o.l.name)} is late</strong><br><span class="meta">${esc(o.z.title)} was due ${day(o.d)}</span></span><span class="end">${icon("chev")}</span></a>`),
  ].join("")
  const tiles = [["Quizzes", S.quizzes.length, "quizzes"], ["Published", S.quizzes.filter((z) => z.pub && !z.archived).length, "quizzes"], ["Drafts", drafts.length, "quizzes"], ["Learners", S.learners.length, "learners"], ["Completed", S.attempts.length, "results"], ["In progress", 1, "results"]]
  return page("overview", "Overview", head("Good morning, Sam", day(TODAY), `<button class="btn" data-act="newquiz" data-fk="new">${icon("plus", "sm")}New quiz</button>`) + (g || `
    <div class="tiles">${tiles.map(([l, n, to]) => `<a class="tile" href="#${to}"><span class="meta">${l}</span><b class="num">${App.flags.empty ? 0 : n}</b></a>`).join("")}</div>
    ${App.flags.empty ? empty("book", "No quizzes yet", "Create one, import a file, or ask Claude to write the first draft.", `<button class="btn" data-act="newquiz" data-fk="new2">New quiz</button>`) : `<div class="columns"><section class="stack"><h2 class="h2">Needs your attention</h2><div class="list">${attention || `<div class="item noicon"><span>Everything is up to date.</span></div>`}</div></section>
    <section class="stack"><div class="row"><h2 class="h2 grow">Recent results</h2><a href="#results">All results</a></div><div class="list">${S.attempts.slice(0, 4).map(attemptRow).join("")}</div></section></div>`}`))
}
const attemptRow = (a) => `<a class="item noicon" href="#attempt-${a.id}"><span class="name"><strong>${esc(learner(a.learner).name)}</strong><br><span class="meta">${esc(quiz(a.quiz)?.title || "Deleted quiz")} v${a.v} · ${day(a.at)}</span></span><strong class="num" style="font-size:19px">${a.pct}%</strong></a>`

/* ── Quizzes ── */
function quizList() {
  const f = S.filter.quizzes, term = S.filter.search.toLowerCase()
  const list = App.flags.empty ? [] : S.quizzes.filter((z) => (f === "all" || (f === "draft" ? z.draft && !z.archived : f === "published" ? z.pub && !z.archived : z.archived)) && z.title.toLowerCase().includes(term))
  if (!list.length) return empty("search", "No quizzes match", "Change the filter or search for another title.")
  return `<div class="list"><div class="item table listhead" aria-hidden="true"><span class="ticon"></span><span>Quiz</span><span class="cols"><span>Status</span><span>Who sees it</span><span>Updated</span></span></div>${list.map((z) => { const c = (z.draft || z.pub).content
    return `<a class="item table" href="#quiz-${z.id}" data-fk="z-${z.id}"><span class="ticon ${["math", "geometry"].includes(c[0]?.type) ? "clay" : ""}">${icon(["math", "geometry"].includes(c[0]?.type) ? "calc" : "book")}</span><span class="name"><strong>${esc(z.title)}</strong><br><span class="meta">${z.level} · ${plural(count(c), "question")} · ${mins(c)} min</span></span><span class="cols"><span class="chips">${status(z)}</span><span>${visChip(z)}</span><span class="meta">${day(z.updated)}</span></span><span class="end">${icon("chev")}</span></a>` }).join("")}</div>`
}
App.routes.quizzes = () => { App.results = quizList; return page("quizzes", "Quizzes", head("Quizzes", "Published versions never change. Edit them through a draft.", `<button class="btn" data-act="newquiz" data-fk="new">${icon("plus", "sm")}New quiz</button><a class="btn sec" href="#import" data-fk="imp">${icon("upload", "sm")}Import</a>`) + (gate("quizzes") || `<div class="filters">${search("search", "Search quizzes")}${seg("quizzes", [["all", "All"], ["draft", "Drafts"], ["published", "Published"], ["archived", "Archived"]])}</div><div id="results">${quizList()}</div>`)) }
App.acts.newquiz = () => App.open({ title: "New quiz", body: () => `<form data-submit="create" class="stack" novalidate><div class="field"><label for="nq-title">Title</label><input class="input" id="nq-title" name="title" autofocus data-fk="nq-title" aria-describedby="nq-err" placeholder="Practice Test 4"><p class="err" id="nq-err" role="alert"></p></div><div class="field"><label for="nq-level">Level</label><select class="input" id="nq-level" name="level" data-fk="nq-level"><option>Step 1</option><option>Step 2</option></select></div><div class="actions"><button class="btn sec" type="button" data-act="close" data-fk="nq-no">Cancel</button><button class="btn" type="submit" data-fk="nq-yes">Create draft</button></div></form>` })
App.acts.create = (f) => {
  const title = f.elements.title.value.trim()
  const fail = (m) => { $("#nq-err").textContent = m; f.elements.title.setAttribute("aria-invalid", "true"); f.elements.title.focus() }
  if (!title) return fail("Enter a title.")
  if (S.quizzes.some((z) => z.slug === slugify(title))) return fail("A quiz with this title already exists.")
  if (blocked()) return
  const z = { id: nid("q"), title, slug: slugify(title) || nid("quiz"), level: f.elements.level.value, pub: null, draft: { v: 1, rev: 1, content: [] }, visibility: "everyone", assigned: {}, updated: TODAY }
  S.quizzes.unshift(z); App.go(`editor-${z.id}`); App.toast("Draft created. Add a section to begin.")
}

App.routes.quiz = (id = "q1", tab = "content") => {
  const z = quiz(id); if (!z) return App.routes.notfound()
  const c = (z.draft || z.pub).content
  const main = z.draft ? `<a class="btn" href="#editor-${id}" data-fk="edit">${icon("pen", "sm")}Edit draft</a><button class="btn sec" data-act="publish" data-id="${id}" data-fk="pub">Publish…</button>` : `<button class="btn" data-act="revise" data-id="${id}" data-fk="revise">${icon("pen", "sm")}Revise</button>`
  const tabs = `<nav class="seg" aria-label="Quiz sections">${[["content", "Content"], ["learners", "Who sees it"], ["versions", "Versions"]].map(([k, l]) => `<a href="#quiz-${id}-${k}" data-fk="qt-${k}" ${tab === k ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`
  let body
  if (tab === "learners") body = assignmentTab(z)
  else if (tab === "versions") body = `<div class="list">${z.draft ? `<a class="item noicon" href="#editor-${id}"><span><strong>Version ${z.draft.v}</strong><br><span class="meta">Draft · revision ${z.draft.rev}</span></span><span class="chip clay">Draft</span></a>` : ""}${z.pub ? Array.from({ length: z.pub.v }, (_, i) => z.pub.v - i).map((v) => `<div class="item noicon"><span><strong>Version ${v}</strong><br><span class="meta">${plural(S.attempts.filter((a) => a.quiz === id && a.v === v).length, "attempt")} · cannot be changed</span></span><span class="chip ${v === z.pub.v ? "good" : ""}">${v === z.pub.v ? "Live" : "Replaced"}</span></div>`).join("") : ""}</div>`
  else { const n = z.draft ? violations(z).length : 0
    body = `${n ? `<div class="notice">${icon("alert")}<span class="grow">The draft has ${plural(n, "problem")}. Fix ${n === 1 ? "it" : "them"} before publishing.</span><a class="btn sec" href="#validate-${id}">Show</a></div>` : ""}${z.draft && z.pub ? `<p class="meta">Showing draft v${z.draft.v}. Learners still see v${z.pub.v}.</p>` : ""}
      ${c.length ? `<div class="list">${c.map((s) => `<a class="item" href="#${z.draft ? `editor-${id}-s-${s.id}` : `question-${id}-${s.groups[0]?.questions[0]?.id}`}"><span class="ticon ${["math", "geometry"].includes(s.type) ? "clay" : ""}">${icon({ listening: "headphones", reading: "book", math: "calc", geometry: "shapes", grammar: "list", vocabulary: "pen" }[s.type])}</span><span class="name"><strong>${esc(s.title)}</strong><br><span class="meta">${plural(count([s]), "question")} · ${s.minutes} min${s.forward ? " · forward only" : ""}</span></span><span class="end">${icon("chev")}</span></a>`).join("")}</div>` : empty("list", "No sections yet", "Add a section in the editor.", `<a class="btn" href="#editor-${id}">Open editor</a>`)}` }
  return page("quizzes", z.title, `<div class="stack">${head(esc(z.title), `${z.level} · ${plural(count(c), "question")} · ${mins(c)} minutes`, `${main}<button class="btn ghost" data-act="quizmenu" data-id="${id}" data-fk="qmenu" aria-label="More actions">${icon("dots")}More</button>`)}<div class="chips">${status(z)}${visChip(z)}</div></div>${tabs}${body}`, { back: "quizzes" })
}
App.acts.revise = (el) => { if (blocked()) return; const z = quiz(el.dataset.id); z.draft = { v: z.pub.v + 1, rev: 1, content: clone(z.pub.content) }; App.go(`editor-${z.id}`); App.toast(`Draft v${z.draft.v} created from v${z.pub.v}. Worked solutions were copied.`) }
App.acts.quizmenu = (el) => {
  const z = quiz(el.dataset.id)
  const item = (act, ic, label, why, cls = "") => `<button class="${cls}" data-act="${act}" data-id="${z.id}" data-fk="m-${act}" ${why ? "disabled" : ""}>${icon(ic)}<span>${label}${why ? `<small>${why}</small>` : ""}</span></button>`
  App.open({ title: z.title, body: () => `<div class="menu">${item("export", "download", "Export as JSON")}${item("archive", "archive", z.archived ? "Unarchive" : "Archive")}${item("deldraft", "trash", "Delete draft", !z.draft ? "There is no draft." : !z.pub ? "This draft is the only version. Delete the quiz instead." : "")}${item("delquiz", "trash", "Delete quiz", z.pub ? "Published quizzes keep results. Archive it instead." : "", "bad")}</div>` })
}
App.acts.export = (el) => { const z = quiz(el.dataset.id), c = (z.pub || z.draft).content
  const json = JSON.stringify({ title: z.title, slug: z.slug, level: z.level, durationSeconds: mins(c) * 60, sections: c.map((s) => ({ title: s.title, type: s.type, durationSeconds: s.minutes * 60, questions: questionsOf([s]).map(({ x }) => ({ questionKey: x.id, prompt: x.prompt, choices: x.choices })) })) }, null, 2)
  App.open({ title: "Export", wide: true, body: () => `<pre class="code" data-copyable tabindex="0">${esc(json)}</pre><p class="hint">Worked solutions of generated math questions are not included.</p><div class="actions"><button class="btn" data-act="copy" data-text="${esc(json)}" data-fk="cp">${icon("copy", "sm")}Copy JSON</button></div>` }) }
App.acts.archive = (el) => { const z = quiz(el.dataset.id); App.closeLayer()
  if (z.archived) { z.archived = false; App.render(); return App.toast("Back in the library.") }
  App.confirm({ title: `Archive “${z.title}”?`, text: "Learners no longer see it and cannot start it. Past results stay. Attempts in progress can finish.", ok: "Archive", danger: true, run: () => { if (blocked()) return; z.archived = true; App.render(); App.toast("Archived.", "archive") } }) }
App.acts.deldraft = (el) => { const z = quiz(el.dataset.id); App.closeLayer(); App.confirm({ title: `Delete draft v${z.draft.v}?`, text: `All changes in this draft are lost. Version ${z.pub.v} stays live.`, ok: "Delete draft", danger: true, run: () => { if (blocked()) return; z.draft = null; App.go(`quiz-${z.id}`); App.toast("Draft deleted.", "trash") } }) }
App.acts.delquiz = (el) => { const z = quiz(el.dataset.id); App.closeLayer(); App.confirm({ title: `Delete “${z.title}”?`, text: "It has never been published. This cannot be undone.", ok: "Delete quiz", danger: true, run: () => { if (blocked()) return; S.quizzes = S.quizzes.filter((v) => v !== z); App.go("quizzes"); App.toast("Quiz deleted.", "trash") } }) }
App.acts.publish = (el) => {
  const z = quiz(el.dataset.id)
  App.open({ title: `Publish version ${z.draft.v}`, body: () => { const v = violations(z)
    if (App.flags.conflict) return conflictNotice(z.id)
    return v.length ? `<p class="notice bad">${icon("alert")}<span>Fix ${plural(v.length, "problem")} before publishing.</span></p>${violationList(v)}<div class="actions"><button class="btn" disabled>Publish</button></div>`
      : `<p class="notice good">${icon("check")}<span>No problems found in revision ${z.draft.rev}.</span></p><dl class="kv"><dt>Questions</dt><dd>${count(z.draft.content)}</dd><dt>Duration</dt><dd>${mins(z.draft.content)} minutes</dd><dt>Who sees it</dt><dd>${visChip(z)}</dd></dl><p>A published version cannot be changed. Attempts already started keep the old version.</p><div class="actions"><button class="btn sec" data-act="close" data-fk="p-no">Cancel</button><button class="btn" data-act="dopublish" data-id="${z.id}" data-fk="p-yes">Publish v${z.draft.v}</button></div>` } })
}
App.acts.dopublish = (el) => { if (blocked()) return; const z = quiz(el.dataset.id); z.pub = { v: z.draft.v, at: TODAY, content: z.draft.content }; z.draft = null; z.updated = TODAY; App.go(`quiz-${z.id}`); App.toast(`Version ${z.pub.v} is live.`) }
const violationList = (v) => `<div class="list">${v.map((p) => `<a class="item noicon" href="#${p.to}"><span class="name">${esc(p.text)}</span>${icon("chev")}</a>`).join("")}</div>`
App.routes.validate = (id = "q1") => { const z = quiz(id); if (!z?.draft) return App.routes.notfound(); const v = violations(z)
  return page("quizzes", "Check draft", head("Check draft", `${esc(z.title)} · v${z.draft.v} · revision ${z.draft.rev}`) + (v.length ? violationList(v) : empty("check", "Ready to publish", "No problems found.", `<button class="btn" data-act="publish" data-id="${id}" data-fk="pub">Publish…</button>`)), { back: `editor-${id}`, narrow: true }) }

App.routes.import = () => page("quizzes", "Import", head("Import a quiz", "Paste a quiz document or choose a .json file. It arrives as a draft.") + `<form data-submit="import" class="card stack" novalidate>
  <div class="row wrapf"><span class="btn sec filebtn">${icon("upload", "sm")}Choose file<input type="file" accept=".json,application/json" data-change="importfile" aria-label="Choose a JSON file"></span><button class="btn ghost" type="button" data-act="sample" data-fk="sample">Use a sample</button></div>
  <div class="field"><label for="json">Quiz document</label><textarea class="input mono" id="json" name="json" rows="10" data-input="keepjson" data-fk="json" spellcheck="false" aria-describedby="imp-err">${esc(S.json || "")}</textarea><div id="imp-err" role="alert">${S.jsonErr ? `<p class="notice bad">${icon("alert")}<span>${S.jsonErr}</span></p>` : ""}</div></div>
  <div class="actions"><button class="btn" type="submit" data-fk="do-import">Import as draft</button></div></form>`, { back: "quizzes", narrow: true })
App.acts.keepjson = (el) => { S.json = el.value }
App.acts.sample = () => { S.json = JSON.stringify({ title: "Weather Words", slug: "weather-words", level: "Step 1", sections: [{ title: "Vocabulary", type: "vocabulary", minutes: 5, questions: [{ prompt: "Which word means very cold?", choices: ["freezing", "warm", "dry"], correct: 0 }] }] }, null, 2); S.jsonErr = ""; App.render() }
App.acts.importfile = (el) => { const f = el.files[0]; if (!f) return; if (f.size > 262144) { S.jsonErr = "The file is larger than 256 KB."; return App.render() } f.text().then((t) => { S.json = t; S.jsonErr = ""; App.render() }) }
App.acts.import = () => {
  const fail = (m) => { S.jsonErr = m; App.render(); $("#json").focus() }
  let d; try { d = JSON.parse(S.json || "") } catch (e) { return fail("This is not valid JSON. " + esc(e.message)) }
  if (!d?.title || !d?.slug || !Array.isArray(d.sections) || !d.sections.length) return fail("The document needs a title, a slug and at least one section.")
  let z = S.quizzes.find((v) => v.slug === d.slug)
  if (z?.draft) return fail(`“${esc(z.title)}” already has a draft. Delete that draft first.`)
  if (blocked()) return
  const content = d.sections.map((s) => SEC(nid("s"), String(s.title || "Section"), ["listening", "reading", "vocabulary", "grammar", "math", "geometry"].includes(s.type) ? s.type : "vocabulary", +s.minutes || 5, [G(nid("g"), null, (s.questions || []).map((x) => Q(nid("k"), String(x.prompt || "Question"), (x.choices || []).map((c) => String(c.label ?? c.t ?? c)), x.correct ?? 0)))]))
  if (z) z.draft = { v: z.pub.v + 1, rev: 1, content }
  else { z = { id: nid("q"), title: String(d.title), slug: String(d.slug), level: d.level === "Step 2" ? "Step 2" : "Step 1", pub: null, draft: { v: 1, rev: 1, content }, visibility: "everyone", assigned: {}, updated: TODAY }; S.quizzes.unshift(z) }
  S.json = ""; S.jsonErr = ""; App.go(`quiz-${z.id}`); App.toast("Imported as a draft.")
}

/* ── Assignment ── */
const assignState = (z, lid) => S.attempts.some((a) => a.quiz === z.id && a.learner === lid) ? `<span class="chip good">Done</span>` : z.assigned[lid] && z.assigned[lid] < TODAY ? `<span class="chip bad">Overdue</span>` : `<span class="chip">Not started</span>`
function assignmentTab(z) {
  const ids = Object.keys(z.assigned)
  return `<fieldset class="card stack"><legend class="sr">Who sees this quiz</legend><h2 class="h2">Who sees this quiz</h2>${[["everyone", "Everyone", "All learners with access see it in their library."], ["assigned", "Only assigned learners", "Hidden from everyone else."]].map(([v, l, d]) => `<label class="pickrow"><input type="radio" name="vis" value="${v}" data-change="visibility" data-id="${z.id}" data-fk="vis-${v}" ${z.visibility === v ? "checked" : ""}><span><strong>${l}</strong><br><span class="meta">${d}</span></span></label>`).join("")}</fieldset>
    <div class="row"><h2 class="h2 grow">${z.visibility === "assigned" ? "Assigned learners" : "Due dates"}</h2><button class="btn sec" data-act="assignlearners" data-id="${z.id}" data-fk="assign">${icon("plus", "sm")}Assign</button></div>
    ${ids.length ? `<div class="list">${ids.map((lid) => { const l = learner(lid); return `<div class="item noicon"><a class="name" href="#learner-${lid}"><strong>${esc(l.name)}</strong></a><button class="iconbtn" data-act="unassign" data-id="${z.id}" data-l="${lid}" data-fk="un-${lid}" aria-label="Unassign ${esc(l.name)}">${icon("x")}</button><div class="cols">${assignState(z, lid)}${l.paused ? `<span class="chip warn">Paused</span>` : ""}<label class="row meta">Due<input class="input" type="date" style="width:auto" value="${z.assigned[lid]}" data-change="due" data-id="${z.id}" data-l="${lid}" data-fk="due-${lid}"></label></div></div>` }).join("")}</div>`
      : empty("users", "Nobody is assigned", z.visibility === "assigned" ? "No learner can see this quiz yet." : "Assign a learner to give them a due date.")}<p class="hint">A due date is shown to the learner. It never blocks them.</p>`
}
App.acts.visibility = (el) => { if (blocked()) return App.render(); quiz(el.dataset.id).visibility = el.value; App.render(); App.toast(el.value === "everyone" ? "Everyone can see it now." : "Only assigned learners can see it.") }
App.acts.due = (el) => { if (blocked()) return App.render(); quiz(el.dataset.id).assigned[el.dataset.l] = el.value; App.render(); App.toast("Due date saved.") }
App.acts.unassign = (el) => { const z = quiz(el.dataset.id), l = learner(el.dataset.l); App.confirm({ title: `Unassign ${l.name}?`, text: z.visibility === "assigned" ? "The quiz leaves their library. An attempt in progress can still finish, and past results stay." : "The due date is removed.", ok: "Unassign", danger: true, run: () => { if (blocked()) return; delete z.assigned[l.id]; App.render(); App.toast("Unassigned.") } }) }
const assignForm = (rows, extra) => `<form data-submit="doassign" ${extra} class="stack" novalidate><fieldset class="stack" style="gap:8px"><legend class="sr">Choose</legend>${rows}</fieldset><div class="field"><label for="due-new">Due date (optional)</label><input class="input" type="date" id="due-new" name="due" min="${TODAY}" data-fk="due-new"></div><p class="err" id="as-err" role="alert"></p><div class="actions"><button class="btn sec" type="button" data-act="close" data-fk="as-no">Cancel</button><button class="btn" type="submit" data-fk="as-yes">Assign</button></div></form>`
const pickRow = (value, title, sub) => `<label class="pickrow"><input type="checkbox" name="pick" value="${value}" data-fk="pick-${value}"><span><strong>${esc(title)}</strong><br><span class="meta">${esc(sub)}</span></span></label>`
App.acts.assignlearners = (el) => { const z = quiz(el.dataset.id), left = S.learners.filter((l) => !(l.id in z.assigned))
  App.open({ title: "Assign learners", body: () => left.length ? assignForm(left.map((l) => pickRow(l.id, l.name, `${l.level}${l.paused ? " · paused" : ""}`)).join(""), `data-quiz="${z.id}"`) : `<p>Every learner is already assigned.</p>` }) }
App.acts.doassign = (f) => { const picks = $$("[name=pick]:checked", f).map((i) => i.value); if (!picks.length) { $("#as-err").textContent = "Choose at least one."; return } if (blocked()) return
  const due = f.elements.due.value; picks.forEach((p) => { if (f.dataset.quiz) quiz(f.dataset.quiz).assigned[p] = due; else quiz(p).assigned[f.dataset.learner] = due }); App.closeLayer(); App.render(); App.toast(`Assigned ${plural(picks.length, f.dataset.quiz ? "learner" : "quiz", f.dataset.quiz ? "learners" : "quizzes")}.`) }

/* ── Draft editor ── */
const find = (z, kind, id) => { for (const s of z.draft.content) { if (kind === "s" && s.id === id) return { s, list: z.draft.content }; for (const g of s.groups) { if (kind === "g" && g.id === id) return { s, g, list: s.groups }; for (const x of g.questions) if (kind === "q" && x.id === id) return { s, g, x, list: g.questions } } } return null }
const bump = (z) => { z.draft.rev++; z.updated = TODAY }
const conflictNotice = (id) => `<div class="notice bad" role="alert">${icon("alert")}<span class="grow"><strong>This draft changed while you were editing.</strong><br>Claude saved revision ${quiz(id).draft.rev + 1}. Your change was not saved.</span><button class="btn sec" data-act="loadlatest" data-id="${id}" data-fk="latest">Load latest</button></div>`
App.acts.loadlatest = (el) => { const z = quiz(el.dataset.id); App.flags.conflict = false; bump(z); App.edit = null; App.closeLayer(false); App.render(true); App.toast(`Showing revision ${z.draft.rev}.`, "refresh") }
/* Every write goes through here so offline and conflicts behave the same. */
function write(z, fn) { if (blocked()) return false; if (App.flags.conflict) { App.conflictFor = z.id; App.render(); $("#app .detail")?.scrollTo(0, 0); App.toast("Not saved. The draft changed.", "alert"); return false } fn(); bump(z); return true }

function outline(z, kind, sel) {
  const base = `editor-${z.id}`
  const moves = (k, id, i, n, label) => `<button class="iconbtn" data-act="move" data-z="${z.id}" data-kind="${k}" data-id="${id}" data-d="-1" data-fk="up-${id}" aria-label="Move ${esc(label)} up" ${i ? "" : "disabled"}>${icon("up", "sm")}</button><button class="iconbtn" data-act="move" data-z="${z.id}" data-kind="${k}" data-id="${id}" data-d="1" data-fk="down-${id}" aria-label="Move ${esc(label)} down" ${i < n - 1 ? "" : "disabled"}>${icon("down", "sm")}</button>`
  const node = (cls, k, id, ic, label, i, n) => `<div class="node ${cls}"><a href="#${base}-${k}-${id}" data-fk="n-${id}" ${kind === k && sel === id ? 'aria-current="true"' : ""}>${icon(ic, "sm")}<span>${esc(label)}</span></a>${moves(k, id, i, n, label)}</div>`
  let number = 0
  return `<div class="stack"><a class="btn ghost" href="#${base}-settings" data-fk="settings">${icon("pen", "sm")}Quiz title and level</a>
  ${z.draft.content.map((s, si) => `<div class="sectionblock">${node("sec", "s", s.id, { listening: "headphones", reading: "book", math: "calc", geometry: "shapes", grammar: "list", vocabulary: "pen" }[s.type], `${s.title} · ${s.minutes} min`, si, z.draft.content.length)}
    ${s.groups.map((g, gi) => `${node("grp", "g", g.id, g.stim?.type === "audio" ? "headphones" : g.stim ? "image" : "list", g.stim ? g.stim.title || media(g.stim.media)?.name || `${g.stim.type} material` : "Questions without material", gi, s.groups.length)}
      ${g.questions.map((x, qi) => node("que", "q", x.id, x.locked ? "lock" : "chev", `${++number}. ${plain(x.prompt)}`, qi, g.questions.length)).join("")}
      <div class="node que"><button class="addrow" data-act="addq" data-z="${z.id}" data-id="${g.id}" data-fk="addq-${g.id}">${icon("plus", "sm")}Add question</button></div>`).join("")}
    <div class="node grp"><button class="addrow" data-act="addg" data-z="${z.id}" data-id="${s.id}" data-fk="addg-${s.id}">${icon("plus", "sm")}Add question group</button></div></div>`).join("")}
  <button class="btn sec block" data-act="adds" data-z="${z.id}" data-fk="adds">${icon("plus", "sm")}Add section</button></div>`
}
App.acts.move = (el) => { const z = quiz(el.dataset.z); write(z, () => { const f = find(z, el.dataset.kind, el.dataset.id), item = f[{ s: "s", g: "g", q: "x" }[el.dataset.kind]], i = f.list.indexOf(item), j = i + +el.dataset.d; [f.list[i], f.list[j]] = [f.list[j], f.list[i]] }) && App.render() }
App.acts.adds = (el) => { const z = quiz(el.dataset.z), id = nid("s"); write(z, () => z.draft.content.push(SEC(id, "New section", "vocabulary", 5, []))) && App.go(`editor-${z.id}-s-${id}`) }
App.acts.addg = (el) => { const z = quiz(el.dataset.z), id = nid("g"); write(z, () => find(z, "s", el.dataset.id).s.groups.push(G(id, null, []))) && App.go(`editor-${z.id}-g-${id}`) }
App.acts.addq = (el) => { const z = quiz(el.dataset.z), id = nid("k"); write(z, () => find(z, "g", el.dataset.id).g.questions.push(Q(id, "New question", ["First choice", "Second choice"], 0))) && App.go(`editor-${z.id}-q-${id}`) }

const field = (id, label, html, hint = "") => `<div class="field"><label for="${id}">${label}</label>${html}${hint ? `<p class="hint">${hint}</p>` : ""}</div>`
const inp = (path, value, extra = "") => `<input class="input" id="f-${path}" data-input="edit" data-path="${path}" data-fk="f-${path}" value="${esc(value)}" ${extra}>`
const select = (path, value, options) => `<select class="input" id="f-${path}" data-change="edit" data-path="${path}" data-fk="f-${path}">${options.map((o) => { const [v, l] = [].concat(o).length > 1 ? o : [o, o]; return `<option value="${v}" ${String(value) === String(v) ? "selected" : ""}>${l}</option>` }).join("")}</select>`
const check = (path, value, label) => `<label class="check"><input type="checkbox" data-change="edit" data-path="${path}" data-fk="f-${path}" ${value ? "checked" : ""}>${label}</label>`
App.acts.edit = (el) => { App.edit.dirty = true; const st = $("#edstatus"); if (st) st.textContent = st.textContent.replace(/ · (saved|unsaved changes)$/, " · unsaved changes"); const parts = el.dataset.path.split("."), last = parts.pop(); let o = App.edit.data; parts.forEach((p) => { o = o[p] }); o[last] = el.type === "checkbox" ? el.checked : el.value
  const p = $("#livepreview"); if (p) p.innerHTML = learnerPreview(); const fp = $("#figpreview"); if (fp) fp.innerHTML = figPreview(App.edit.data.figure); $$("[data-formula]").forEach((n) => { n.innerHTML = formulaState(n.dataset.formula) })
  if (el.tagName === "SELECT") App.render() }
const saveBar = (z, extra = "") => `<div class="stickyactions"><div id="form-errors" role="alert">${(App.edit.errors || []).length ? `<div class="notice bad">${icon("alert")}<span>${App.edit.errors.map(esc).join("<br>")}</span></div>` : ""}</div><div class="actions">${extra}<button class="btn" type="submit" data-fk="save">Save</button></div></div>`
const formulaState = (path) => { const parts = path.split("."); let v = App.edit.data; parts.forEach((p) => { v = v[p] }); if (!String(v).includes("$")) return ""; return badFormula(v) ? `<span class="err">This formula cannot be shown. Check the braces and $ signs.</span>` : `<span class="hint">Shows as: ${rich(v)}</span>` }

function learnerPreview() {
  const e = App.edit; if (!e || e.kind !== "q") return `<p class="meta">Select a question to see what learners see.</p>`
  const x = e.data, g = e.g
  return `<div class="learner">${g.stim?.type === "audio" ? `<div class="btn block" style="pointer-events:none">${icon("play")}Play recording</div>` : g.stim?.text ? `<div class="card"><strong>${esc(g.stim.title || "Passage")}</strong><p>${esc(g.stim.text)}</p></div>` : ""}<p class="lprompt">${rich(x.prompt)}</p>${x.figure ? figBlock(x.figure) : ""}${x.type === "multi" ? `<p class="meta">Select all that apply.</p>` : ""}${x.choices.map((c, i) => `<div class="lchoice"><b>${"ABCDEFGH"[i] || i + 1}</b>${choiceHTML(c.t)}</div>`).join("")}</div>`
}
App.acts.preview = () => App.open({ title: "What learners see", body: () => learnerPreview() })

const FIGS = [["", "No figure"], ["rect", "Rectangle with two sides"], ["triangle", "Triangle with two known angles"], ["circle", "Circle with a radius"], ["angle", "One angle"]]
const FIGDEF = { rect: { kind: "rect", w: 8, h: 5 }, triangle: { kind: "triangle", a: 50, b: 60 }, circle: { kind: "circle", r: 6 }, angle: { kind: "angle", deg: 40 } }
const FIGFIELDS = { rect: [["w", "Length (cm)"], ["h", "Width (cm)"]], triangle: [["a", "First angle (°)"], ["b", "Second angle (°)"]], circle: [["r", "Radius (cm)"]], angle: [["deg", "Angle (°), or ? to ask for it"]] }
const figPreview = (f) => `${figBlock(f)}${figOk(f) ? `<p class="hint">Learners who cannot see it hear: “${esc(figAlt(f))}”</p>` : ""}`
const figForm = (x) => { const f = x.figure
  return `<fieldset class="stack"><legend class="h2">Figure</legend><p class="hint">Drawn from the numbers, so the picture always matches the question. “Not drawn to scale” is added under it.</p>
  ${field("f-figkind", "Shape", `<select class="input" id="f-figkind" data-change="figkind" data-fk="f-figkind">${FIGS.map(([v, l]) => `<option value="${v}" ${(f?.kind || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
  ${f ? `<div class="grid two">${FIGFIELDS[f.kind].map(([k, l]) => field(`f-figure.${k}`, l, inp(`figure.${k}`, f[k], f.kind === "angle" ? "" : 'type="number" min="1" inputmode="decimal"'))).join("")}</div><div class="stack" id="figpreview">${figPreview(f)}</div>` : ""}</fieldset>` }
App.acts.figkind = (el) => { App.edit.dirty = true; const x = App.edit.data; if (el.value) x.figure = clone(FIGDEF[el.value]); else delete x.figure; App.render() }
function questionForm(z) {
  const x = App.edit.data
  if (x.locked) return `<p class="notice info">${icon("lock")}<span>This generated question has a checked answer and worked solution, so its text is locked. You can move it, or remove it and add a new one.</span></p><div class="card">${learnerPreview()}</div><div class="solution card"><p class="eyebrow">Worked solution</p><p>${rich(x.explain)}</p></div><div class="actions"><button class="btn danger sec" type="button" data-act="remove" data-z="${z.id}" data-kind="q" data-id="${x.id}" data-fk="remove">${icon("trash", "sm")}Remove question</button></div>`
  return `<form data-submit="saveq" class="stack lg" novalidate>
    ${field("f-prompt", "Question", `<textarea class="input" id="f-prompt" data-input="edit" data-path="prompt" data-fk="f-prompt" rows="3">${esc(x.prompt)}</textarea><div data-formula="prompt">${formulaState("prompt")}</div>`, "Put a formula between $ signs, for example $\\frac{1}{2}$.")}
    ${figForm(x)}
    <div class="grid two">${field("f-type", "Answer type", select("type", x.type, [["single", "One correct answer"], ["multi", "Several correct answers"]]))}${field("f-points", "Points", inp("points", x.points, 'type="number" min="1" inputmode="numeric"'))}</div>
    ${field("f-tags", "Tags", inp("tags", x.tags), "Separate with commas.")}
    <fieldset class="stack"><legend class="h2">Choices</legend><p class="hint">Mark the correct ${x.type === "multi" ? "answers" : "answer"}.</p>
    ${x.choices.map((c, i) => `<div class="choiceedit ${c.ok ? "ok" : ""}"><input type="${x.type === "multi" ? "checkbox" : "radio"}" name="correct" data-change="correct" data-i="${i}" data-fk="ok-${i}" ${c.ok ? "checked" : ""} aria-label="Choice ${i + 1} is correct">
      <div class="stack" style="gap:4px"><label class="sr" for="f-choices.${i}.t">Choice ${i + 1} text</label>${c.t.startsWith("pic:") ? `<div class="row"><span class="pic" style="width:44px;height:44px">${pic(c.t.slice(4))}</span>${select(`choices.${i}.t`, c.t, Object.keys(PICS).map((k) => [`pic:${k}`, `Picture: ${k}`]))}</div>` : inp(`choices.${i}.t`, c.t)}<div data-formula="choices.${i}.t">${formulaState(`choices.${i}.t`)}</div></div>
      <div class="tools"><button class="iconbtn" type="button" data-act="cmove" data-i="${i}" data-d="-1" data-fk="cup-${i}" aria-label="Move choice ${i + 1} up" ${i ? "" : "disabled"}>${icon("up", "sm")}</button><button class="iconbtn" type="button" data-act="cmove" data-i="${i}" data-d="1" data-fk="cdown-${i}" aria-label="Move choice ${i + 1} down" ${i < x.choices.length - 1 ? "" : "disabled"}>${icon("down", "sm")}</button><button class="iconbtn" type="button" data-act="cdel" data-i="${i}" data-fk="cdel-${i}" aria-label="Remove choice ${i + 1}">${icon("trash", "sm")}</button></div></div>`).join("")}
    <button class="btn ghost" type="button" data-act="cadd" data-fk="cadd">${icon("plus", "sm")}Add choice</button></fieldset>
    ${saveBar(z, `<button class="btn danger sec" type="button" data-act="remove" data-z="${z.id}" data-kind="q" data-id="${x.id}" data-fk="remove">Remove</button><button class="btn sec belowwide" type="button" data-act="preview" data-fk="prev">${icon("eye", "sm")}Preview</button>`)}</form>`
}
App.acts.correct = (el) => { App.edit.dirty = true; const x = App.edit.data, i = +el.dataset.i; x.choices.forEach((c, k) => { c.ok = x.type === "multi" ? (k === i ? el.checked : c.ok) : k === i }); App.render() }
App.acts.cmove = (el) => { App.edit.dirty = true; const l = App.edit.data.choices, i = +el.dataset.i, j = i + +el.dataset.d; [l[i], l[j]] = [l[j], l[i]]; App.render() }
App.acts.cdel = (el) => { App.edit.dirty = true; App.edit.data.choices.splice(+el.dataset.i, 1); App.render(); $('[data-fk="cadd"]')?.focus() }
App.acts.cadd = () => { App.edit.dirty = true; App.edit.data.choices.push({ t: "", ok: false }); App.render(); $(`[data-fk="f-choices.${App.edit.data.choices.length - 1}.t"]`)?.focus() }
function commit(z, errors, message) {
  App.edit.errors = errors
  if (errors.length) { App.render(); $("#form-errors")?.scrollIntoView({ block: "nearest" }); return }
  const e = App.edit
  if (write(z, () => { if (e.kind === "settings") { z.title = e.data.title.trim(); z.level = e.data.level } else Object.assign(e.target, clone(e.data)) })) { e.dirty = false; App.render(); App.toast(`${message} Revision ${z.draft.rev}.`) }
}
App.acts.saveq = () => { const z = quiz(App.edit.quiz), x = App.edit.data, err = []
  if (!x.prompt.trim()) err.push("Enter the question.")
  if (x.choices.length < 2) err.push("Add at least 2 choices.")
  if (x.choices.some((c) => !c.t.trim())) err.push("Every choice needs text.")
  const ok = x.choices.filter((c) => c.ok).length
  if (x.type === "single" && ok !== 1) err.push("Mark exactly one correct answer.")
  if (x.type === "multi" && !ok) err.push("Mark at least one correct answer.")
  if (!(+x.points >= 1)) err.push("Points must be 1 or more.")
  if (figMismatch(x)) err.push(figMismatch(x))
  if (x.figure && !figOk(x.figure)) err.push("Check the figure sizes. Angles in a triangle must add up to less than 180.")
  commit(z, err, "Question saved.") }

function sectionForm(z) {
  const s = App.edit.data
  return `<form data-submit="saves" class="stack lg" novalidate>${field("f-title", "Section title", inp("title", s.title))}
    <div class="grid two">${field("f-type", "Type", select("type", s.type, [["listening", "Listening"], ["reading", "Reading"], ["vocabulary", "Vocabulary"], ["grammar", "Grammar"], ["math", "Math"], ["geometry", "Geometry"]]))}${field("f-minutes", "Time limit (minutes)", inp("minutes", s.minutes, 'type="number" min="1" inputmode="numeric"'), `The quiz total is the sum of its sections: ${mins(z.draft.content)} minutes now.`)}</div>
    <div class="card"><h2 class="h2">Rules</h2>${check("forward", s.forward, "Forward only (no going back)")}${check("change", s.change, "Learners may change an answer")}${s.type === "listening" ? field("f-maxPlays", "Plays per recording", inp("maxPlays", s.maxPlays, 'type="number" min="1" inputmode="numeric" placeholder="Unlimited"'), "Leave empty for no limit.") : ""}</div>
    ${field("f-ins", "Instructions shown before the section", `<textarea class="input" id="f-ins" data-input="instructions" data-fk="f-ins" rows="3">${esc(s.instructions.join("\n"))}</textarea>`, "One instruction per line.")}
    ${saveBar(z, `<button class="btn danger sec" type="button" data-act="remove" data-z="${z.id}" data-kind="s" data-id="${s.id}" data-fk="remove">Remove section</button>`)}</form>`
}
App.acts.instructions = (el) => { App.edit.data.instructions = el.value.split("\n") }
App.acts.saves = () => { const z = quiz(App.edit.quiz), s = App.edit.data, err = []
  if (!s.title.trim()) err.push("Enter a section title.")
  if (!(+s.minutes >= 1)) err.push("The time limit must be at least 1 minute.")
  s.minutes = +s.minutes || s.minutes; s.instructions = s.instructions.map((t) => t.trim()).filter(Boolean)
  commit(z, err, "Section saved.") }
function groupForm(z) {
  const d = App.edit.data, st = d.stim, type = st?.type || "none", max = App.edit.s.maxPlays
  const wantsMedia = ["audio", "image", "mixed"].includes(type), kind = type === "audio" ? "audio" : "image", chosen = media(st?.media)
  return `<form data-submit="saveg" class="stack lg" novalidate>
    ${field("f-stim", "Material shown with these questions", `<select class="input" id="f-stim" data-change="stimtype" data-fk="f-stim">${[["none", "None"], ["audio", "Recording"], ["passage", "Reading passage"], ["image", "Picture"], ["mixed", "Passage and picture"]].map(([v, l]) => `<option value="${v}" ${type === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
    ${st ? field("f-stim.title", "Title (optional)", inp("stim.title", st.title || "")) : ""}
    ${["passage", "mixed"].includes(type) ? field("f-stim.text", "Passage", `<textarea class="input" id="f-stim.text" rows="6" data-input="edit" data-path="stim.text" data-fk="f-stim.text">${esc(st.text || "")}</textarea>`) : ""}
    ${wantsMedia ? `<div class="field"><span class="label">${kind === "audio" ? "Recording" : "Picture"}</span><div class="card row wrapf"><span class="ticon">${icon(kind === "audio" ? "headphones" : "image")}</span><span class="grow break">${chosen ? esc(chosen.name) : "Nothing chosen"}</span><button class="btn sec" type="button" data-act="pickmedia" data-kind="${kind}" data-fk="pick">${chosen ? "Change" : "Choose"}</button></div></div>` : ""}
    ${type === "audio" ? field("f-stim.maxPlays", "Plays for this recording", inp("stim.maxPlays", st.maxPlays || "", `type="number" min="1" inputmode="numeric" placeholder="Same as section (${max || "unlimited"})"`), "A recording may only be stricter than its section.") : ""}
    <p class="meta">${plural(d.questions.length, "question")} in this group.</p>
    ${saveBar(z, `<button class="btn danger sec" type="button" data-act="remove" data-z="${z.id}" data-kind="g" data-id="${d.id}" data-fk="remove">Remove group</button>`)}</form>`
}
App.acts.stimtype = (el) => { const d = App.edit.data; d.stim = el.value === "none" ? null : { ...(d.stim || {}), type: el.value, media: undefined }; App.render() }
App.acts.saveg = () => { const z = quiz(App.edit.quiz), st = App.edit.data.stim, max = +App.edit.s.maxPlays, err = []
  if (st && ["audio", "image"].includes(st.type) && !st.media) err.push(`Choose a ${st.type === "audio" ? "recording" : "picture"}.`)
  if (st && ["passage", "mixed"].includes(st.type) && !st.text?.trim()) err.push("Enter the passage.")
  if (st?.maxPlays && max && +st.maxPlays > max) err.push(`This recording can have at most ${plural(max, "play")}, the section limit.`)
  commit(z, err, "Group saved.") }
App.acts.pickmedia = (el) => { const kind = el.dataset.kind; App.open({ title: kind === "audio" ? "Choose a recording" : "Choose a picture", body: () => `${S.media.filter((m) => m.kind === kind).map((m) => `<button class="pickrow" data-act="picked" data-id="${m.id}" data-fk="pm-${m.id}" style="background:none;text-align:left"><span class="ticon">${icon(kind === "audio" ? "headphones" : "image")}</span><span class="grow break"><strong>${esc(m.name)}</strong><br><span class="meta">${m.size} KB</span></span></button>`).join("")}<button class="btn sec" data-act="upload" data-fk="pm-up">${icon("upload", "sm")}Upload a new file</button>` }) }
App.acts.picked = (el) => { App.edit.data.stim.media = el.dataset.id; App.closeLayer(false); App.render(); $('[data-fk="pick"]')?.focus() }

App.acts.remove = (el) => { const z = quiz(el.dataset.z), { kind, id } = el.dataset, label = { s: "section and everything in it", g: "group and its questions", q: "question" }[kind]
  App.confirm({ title: `Remove this ${{ s: "section", g: "group", q: "question" }[kind]}?`, text: `The ${label} will be removed from the draft. Published versions are not affected.`, ok: "Remove", danger: true, run: () => { if (write(z, () => { const f = find(z, kind, id); f.list.splice(f.list.indexOf(f[{ s: "s", g: "g", q: "x" }[kind]]), 1) })) { App.edit = null; App.go(`editor-${z.id}`); App.toast("Removed.", "trash") } } }) }

App.routes.editor = (id = "q1", kind = "", sel = "") => {
  const z = quiz(id); if (!z?.draft) return App.routes.notfound()
  const key = `${id}-${kind}-${sel}`
  if (App.edit?.key !== key) {
    App.edit = null
    if (kind === "settings") App.edit = { key, kind, quiz: id, data: { title: z.title, level: z.level } }
    else if (kind) { const f = find(z, kind, sel); if (f) { const target = { s: f.s, g: f.g, q: f.x }[kind]; const data = clone(target); if (kind === "q") data.tags = [].concat(data.tags).join(", "); App.edit = { key, kind, quiz: id, target, data, s: f.s, g: f.g } } }
  }
  const e = App.edit
  const title = !e ? "Draft overview" : { q: "Question", s: "Section", g: "Question group", settings: "Quiz title and level" }[e.kind]
  const form = !e ? empty("pen", "Choose something to edit", "Pick a section, group or question from the outline.") : e.kind === "q" ? questionForm(z) : e.kind === "s" ? sectionForm(z) : e.kind === "g" ? groupForm(z)
    : `<form data-submit="savesettings" class="stack lg" novalidate>${field("f-title", "Title", inp("title", e.data.title))}${field("f-level", "Level", select("level", e.data.level, ["Step 1", "Step 2"]))}${saveBar(z)}</form>`
  const n = violations(z).length
  return { nav: "quizzes", title: kind ? title : z.title, back: kind ? `editor-${id}` : `quiz-${id}`, editor: true, html: `
    <div class="edhead"><a class="iconbtn" href="#quiz-${id}" aria-label="Back to quiz" data-fk="toquiz">${icon("back")}</a><div class="grow"><strong class="break">${esc(z.title)}</strong><p class="meta" id="edstatus" role="status">Draft v${z.draft.v} · revision ${z.draft.rev} · ${App.edit?.dirty ? "unsaved changes" : "saved"}</p></div>
      <a class="btn sec" href="#validate-${id}" data-fk="check">${icon(n ? "alert" : "check", "sm")}${n ? plural(n, "problem") : "Check"}</a><button class="btn" data-act="publish" data-id="${id}" data-fk="pub">Publish…</button></div>
    <div class="editor" data-sel="${kind ? 1 : 0}"><div class="outline" data-scroll="outline">${outline(z, kind, sel)}</div>
      <section class="detail" data-scroll="detail-${sel || kind}" aria-label="${title}"><div class="wrap narrow stack lg">${App.conflictFor === id && App.flags.conflict ? conflictNotice(id) : ""}${kind ? `<a class="btn ghost phoneonly" style="align-self:flex-start" href="#editor-${id}">${icon("back", "sm")}Outline</a>` : ""}<h1 class="title" tabindex="-1" data-title>${title}</h1>${form}</div></section>
      <aside class="preview" aria-label="Learner preview"><div class="stack"><h2 class="eyebrow">What learners see</h2><div id="livepreview">${learnerPreview()}</div></div></aside></div>` }
}
App.acts.savesettings = () => { const z = quiz(App.edit.quiz); commit(z, App.edit.data.title.trim() ? [] : ["Enter a title."], "Saved.") }

/* ── Questions across quizzes ── */
function questionList() {
  const term = S.filter.qsearch.toLowerCase(), type = S.filter.qtype
  const rows = App.flags.empty ? [] : S.quizzes.flatMap((z) => questionsOf((z.draft || z.pub).content).map((r) => ({ z, ...r }))).filter((r) => r.x.prompt.toLowerCase().includes(term) && (!type || r.s.type === type))
  if (!rows.length) return empty("search", "No questions match", "Try fewer words or another section type.")
  return `<p class="meta" role="status">${plural(rows.length, "question")}</p><div class="list">${rows.map(({ z, s, x }) => `<a class="item noicon" href="#${z.draft ? `editor-${z.id}-q-${x.id}` : `question-${z.id}-${x.id}`}"><span class="name"><strong>${rich(x.prompt)}</strong></span>${icon("chev")}<span class="cols"><span class="chip ${["math", "geometry", "reading", "grammar"].includes(s.type) ? "clay" : "teal"}">${s.title}</span><span class="meta">${esc(z.title)}</span>${z.draft ? `<span class="chip warn">Draft</span>` : `<span class="chip good">Published</span>`}</span></a>`).join("")}</div>`
}
App.routes.questions = () => { App.results = questionList; return page("questions", "Questions", head("Questions", "Every question in the latest version of each quiz.") + (gate("questions") || `<div class="filters">${search("qsearch", "Search question text")}<label class="sr" for="qtype">Section type</label><select class="input" id="qtype" data-change="selfilter" data-k="qtype" data-fk="qtype">${[["", "All types"], ["listening", "Listening"], ["reading", "Reading"], ["vocabulary", "Vocabulary"], ["grammar", "Grammar"], ["math", "Math"], ["geometry", "Geometry"]].map(([v, l]) => `<option value="${v}" ${S.filter.qtype === v ? "selected" : ""}>${l}</option>`).join("")}</select></div><div id="results" class="stack">${questionList()}</div>`)) }
App.routes.question = (zid = "q2", kid = "k8") => {
  const z = quiz(zid), hit = z && questionsOf((z.pub || z.draft).content).find((r) => r.x.id === kid); if (!hit) return App.routes.notfound()
  return page("questions", "Question", head("Question", `${esc(z.title)} · ${hit.s.title}`, z.draft ? `<a class="btn" href="#editor-${zid}-q-${kid}">Edit in draft</a>` : `<button class="btn" data-act="revise" data-id="${zid}" data-fk="revise">Revise quiz to edit</button>`) + `<p class="notice info">${icon("lock")}<span>This is the published version. It cannot be changed.</span></p><div class="card learner"><p class="lprompt">${rich(hit.x.prompt)}</p>${hit.x.figure ? figBlock(hit.x.figure) : ""}${hit.x.choices.map((c, i) => `<div class="lchoice ${c.ok ? "ok" : ""}"><b>${"ABCDEFGH"[i]}</b>${choiceHTML(c.t)}${c.ok ? `<span class="chip good" style="margin-left:auto">Correct</span>` : ""}</div>`).join("")}</div>${hit.x.explain ? `<div class="card"><p class="eyebrow">Worked solution</p><p>${rich(hit.x.explain)}</p></div>` : ""}`, { back: "questions", narrow: true })
}

/* ── Media ── */
function mediaList() {
  const f = S.filter.media, term = S.filter.msearch.toLowerCase()
  const list = App.flags.empty ? [] : S.media.filter((m) => (f === "all" || m.kind === f) && m.name.toLowerCase().includes(term))
  if (!list.length) return empty("image", "No files here", "Upload a recording or a picture.", `<button class="btn" data-act="upload" data-fk="up2">Upload</button>`)
  return `<div class="mediagrid">${list.map((m) => `<article class="card stack"><div class="thumb">${m.kind === "audio" ? `<button class="btn sec" data-act="playmedia" data-id="${m.id}" data-fk="play-${m.id}" aria-pressed="${App.playing === m.id}">${App.playing === m.id ? `${icon("pause", "sm")}Playing` : `${icon("play", "sm")}Play ${clock(m.secs || 12)}`}</button>` : `<span class="pic">${pic(m.pic || "book")}</span>`}</div><div><strong class="break">${esc(m.name)}</strong><p class="meta">${m.size} KB · ${day(m.at)}</p></div><div class="row"><span class="chip ${usedBy(m.id) ? "teal" : ""}">${usedBy(m.id) ? `Used ${usedBy(m.id)}×` : "Not used"}</span><span class="grow"></span><button class="iconbtn" data-act="copy" data-text="${esc(m.name)}" data-fk="cp-${m.id}" aria-label="Copy file name ${esc(m.name)}">${icon("copy", "sm")}</button></div><span class="sr" data-copyable>${esc(m.name)}</span></article>`).join("")}</div>`
}
App.routes.media = () => { App.results = mediaList; return page("media", "Media", head("Media", "MP3, WAV, PNG, JPEG or WebP, up to 20 MB each.", `<button class="btn" data-act="upload" data-fk="up">${icon("upload", "sm")}Upload</button>`) + (gate("media") || `<div class="filters">${search("msearch", "Search file names")}${seg("media", [["all", "All"], ["audio", "Recordings"], ["image", "Pictures"]])}</div><div id="results">${mediaList()}</div>`)) }
App.acts.playmedia = (el) => { const id = el.dataset.id; App.playing = App.playing === id ? null : id; App.render(); if (App.playing) App.later(2500, () => { if (App.playing === id) { App.playing = null; if (location.hash === "#media") App.render() } }) }
const TYPES = { mp3: "audio", wav: "audio", png: "image", jpg: "image", jpeg: "image", webp: "image" }
const dropZone = (ctx) => `<div class="drop" data-drop="${ctx}">${icon("upload", "lg")}<strong>Drop a file here</strong><span class="btn filebtn">Choose file<input type="file" data-change="file" data-ctx="${ctx}" accept=".mp3,.wav,.png,.jpg,.jpeg,.webp" aria-label="Choose a file to upload"></span><span class="hint">MP3, WAV, PNG, JPEG or WebP, up to 20 MB</span></div>
  <div class="row wrapf"><span class="meta">No file at hand?</span><button class="btn ghost" data-act="samplefile" data-ctx="${ctx}" data-fk="sf">Use a sample file</button></div><div id="upstate" role="status"></div>`
App.acts.upload = () => App.open({ title: "Upload media", body: () => dropZone("library") })
function sendFile(name, size, ctx) {
  const box = $("#upstate"); if (!box) return
  const fail = (m) => { box.innerHTML = `<p class="notice bad">${icon("alert")}<span>${esc(m)}</span></p>` }
  const kind = TYPES[name.split(".").pop().toLowerCase()]
  if (!kind) return fail(`${name} is not a supported type.`)
  if (ctx === "ticket" && kind !== "audio") return fail("This upload expects a recording (MP3 or WAV).")
  if (size > 20 * 1024 * 1024) return fail(`${name} is larger than 20 MB.`)
  if (blocked()) return
  const same = S.media.find((m) => m.name === name)
  if (same && ctx !== "ticket") return fail(`This file already exists as ${same.name}.`)
  box.innerHTML = `<p class="meta">Uploading ${esc(name)}…</p><div class="bar" role="progressbar" aria-label="Upload progress" aria-valuemin="0" aria-valuemax="100" aria-valuetext="Uploading"><i style="width:0;transition:width 1.2s linear"></i></div>`
  requestAnimationFrame(() => requestAnimationFrame(() => { const i = $(".bar i", box); if (i) i.style.width = "100%" }))
  App.later(1300, () => {
    if (!box.isConnected) return
    if (App.flags.uploadfail) return fail("The upload failed. Check your connection and choose the file again.")
    const m = same || { id: nid("m"), name, kind, size: Math.max(1, Math.round(size / 1024)), secs: 12, pic: "book", at: TODAY }
    if (!same) S.media.unshift(m)
    if (ctx === "ticket") { S.ticketDone = m.name; App.render(true) }
    else if (App.edit?.data?.stim && location.hash.includes("-g-")) { if (m.kind === (App.edit.data.stim.type === "audio" ? "audio" : "image")) App.edit.data.stim.media = m.id; App.closeLayer(); App.render(); App.toast(`${name} uploaded and chosen.`) }
    else { App.closeLayer(); App.render(); App.toast(`${name} uploaded.`) }
  })
}
App.acts.file = (el) => { const f = el.files[0]; if (f) sendFile(f.name, f.size, el.dataset.ctx) }
App.acts.samplefile = (el) => sendFile(`new-recording-${++serial}.mp3`, 184000, el.dataset.ctx)
for (const type of ["dragover", "dragleave", "drop"]) document.addEventListener(type, (ev) => { const z = ev.target.closest?.("[data-drop]"); if (!z) return; ev.preventDefault(); z.classList.toggle("over", type === "dragover"); const f = ev.dataTransfer?.files[0]; if (type === "drop" && f) sendFile(f.name, f.size, z.dataset.drop) })
App.routes["upload-ticket"] = () => {
  const bad = App.flags.ticketexpired ? ["This upload link has expired", "Links last 10 minutes. Ask Claude for a new one."] : App.flags.ticketused && !S.ticketDone ? ["This upload link was already used", "Each link accepts one file. Ask Claude for a new one."] : null
  const body = bad ? empty("clock", bad[0], bad[1], `<a class="btn" href="#media">Go to media</a>`)
    : S.ticketDone ? empty("check", "Uploaded", `Claude can now use <strong class="break">${esc(S.ticketDone)}</strong>. Return to your chat.`, `<a class="btn" href="#media">See it in media</a>`)
      : `<div class="card"><dl class="kv"><dt>Asked by</dt><dd>Claude, signed in as you</dd><dt>File type</dt><dd>Recording (MP3 or WAV)</dd><dt>Expires in</dt><dd><span class="mono" id="ticket">${clock(((S.ticketEnd ||= Date.now() + 600000) - Date.now()) / 1000)}</span> · works once</dd></dl></div>${dropZone("ticket")}`
  return page("media", "Upload for Claude", head("Upload for Claude", "Claude asked for a file. Choose it here.") + body, { back: "media", narrow: true })
}
setInterval(() => { const t = $("#ticket"); if (t) t.textContent = clock((S.ticketEnd - Date.now()) / 1000) }, 1000)

/* ── Learners ── */
const dueCount = (lid) => S.quizzes.filter((z) => lid in z.assigned).length
const lastAttempt = (lid) => S.attempts.filter((a) => a.learner === lid).map((a) => a.at).sort().at(-1)
function learnerList() {
  const term = S.filter.lsearch.toLowerCase()
  const list = App.flags.empty ? [] : S.learners.filter((l) => (l.name + l.email).toLowerCase().includes(term))
  if (!list.length) return empty("users", "No learners found", "Learners appear here after their first sign-in.")
  return `<div class="list"><div class="item table listhead" aria-hidden="true"><span class="ticon"></span><span>Learner</span><span class="cols"><span>Access</span><span>Assigned</span><span>Last attempt</span></span></div>${list.map((l) => `<a class="item table" href="#learner-${l.id}" data-fk="l-${l.id}"><span class="avatar" style="width:44px;height:44px">${esc(l.name[0] || "?")}</span><span class="name"><strong>${esc(l.name)}</strong>${l.self ? " (you)" : ""}<br><span class="meta break">${l.email} · ${l.level}</span></span><span class="cols"><span class="chip ${l.paused ? "warn" : "good"}">${l.paused ? "Paused" : "Active"}</span><span class="meta">${plural(dueCount(l.id), "quiz", "quizzes")}</span><span class="meta">${lastAttempt(l.id) ? day(lastAttempt(l.id)) : "None yet"}</span></span><span class="end">${icon("chev")}</span></a>`).join("")}</div>`
}
App.routes.learners = () => { App.results = learnerList; return page("learners", "Learners", head("Learners", "A learner appears after their first sign-in.", `<button class="btn" data-act="invite" data-fk="invite">${icon("plus", "sm")}Invite</button>`) + (gate("learners") || `<div class="filters">${search("lsearch", "Search name or email")}</div><div id="results">${learnerList()}</div>`)) }
App.acts.invite = () => { const url = "https://auth.icovn.me/admin/users/new"; App.open({ title: "Invite a learner", body: () => `<p>Accounts and roles are managed in the sign-in console.</p><ol class="stack" style="list-style:decimal;padding-left:20px"><li>Create the person there and share the invitation code.</li><li>Give them the <strong>student</strong> role on Quiz.</li><li>Ask them to sign in once. They then appear in this list.</li></ol><div class="card stack"><span class="mono break" data-copyable>${url}</span><button class="btn sec" data-act="copy" data-text="${url}" data-fk="cp-url">${icon("copy", "sm")}Copy address</button></div>` }) }
App.routes.learner = (id = "l1") => {
  const l = learner(id); if (!l) return App.routes.notfound()
  const mine = S.quizzes.filter((z) => id in z.assigned), history = S.attempts.filter((a) => a.learner === id)
  return page("learners", l.name, `<div class="stack">${head(esc(l.name), `<span class="break">${l.email}</span>`)}<div class="chips"><span class="chip ${l.paused ? "warn" : "good"}">${l.paused ? "Paused" : "Active"}</span><span class="chip">${l.level}</span></div></div>
    <div class="columns"><div class="stack lg"><section class="stack"><div class="row"><h2 class="h2 grow">Assigned quizzes</h2><button class="btn sec" data-act="assignquiz" data-l="${id}" data-fk="aq">${icon("plus", "sm")}Assign</button></div>
      ${mine.length ? `<div class="list">${mine.map((z) => `<div class="item noicon"><a class="name" href="#quiz-${z.id}-learners"><strong>${esc(z.title)}</strong></a><button class="iconbtn" data-act="unassign" data-id="${z.id}" data-l="${id}" data-fk="un-${z.id}" aria-label="Unassign ${esc(z.title)}">${icon("x")}</button><div class="cols">${assignState(z, id)}<label class="row meta">Due<input class="input" type="date" style="width:auto" value="${z.assigned[id]}" data-change="due" data-id="${z.id}" data-l="${id}" data-fk="due-${z.id}"></label></div></div>`).join("")}</div>` : empty("cal", "Nothing assigned", "They still see quizzes that are open to everyone.")}</section>
      <section class="stack"><h2 class="h2">Attempts</h2>${history.length ? `<div class="list">${history.map(attemptRow).join("")}</div>` : empty("clock", "No attempts yet", "")}</section></div>
    <div class="stack lg"><form class="card stack" data-submit="saveprofile" data-l="${id}" novalidate><h2 class="h2">Profile</h2>${field("p-name", "Name", `<input class="input" id="p-name" name="name" data-fk="p-name" value="${esc(l.name)}" aria-describedby="p-err"><p class="err" id="p-err" role="alert"></p>`)}${field("p-level", "Level", `<select class="input" id="p-level" name="level" data-fk="p-level">${["Step 1", "Step 2"].map((v) => `<option ${l.level === v ? "selected" : ""}>${v}</option>`).join("")}</select>`)}<div class="actions"><button class="btn" type="submit" data-fk="p-save">Save profile</button></div></form>
      <div class="card stack"><h2 class="h2">Access</h2><p>${l.paused ? "Paused. They cannot open or start anything. Work saved on their device is kept and sent after you resume." : "Active. They can sign in and practise."}</p>
        <button class="btn ${l.paused ? "" : "danger sec"}" data-act="pause" data-l="${id}" data-fk="pause" ${l.self ? 'disabled aria-describedby="selfwhy"' : ""}>${l.paused ? `${icon("play", "sm")}Resume access` : `${icon("pause", "sm")}Pause access`}</button>${l.self ? `<p class="reason" id="selfwhy">You cannot pause your own profile.</p>` : ""}<p class="hint">Roles are managed in the sign-in console. A role change can take up to 8 hours.</p></div></div></div>`, { back: "learners" })
}
App.acts.saveprofile = (f) => { const name = f.elements.name.value.trim(); if (!name) { $("#p-err").textContent = "Enter a name."; f.elements.name.setAttribute("aria-invalid", "true"); return f.elements.name.focus() } if (blocked()) return; Object.assign(learner(f.dataset.l), { name, level: f.elements.level.value }); App.render(); App.toast("Profile saved.") }
App.acts.pause = (el) => { const l = learner(el.dataset.l); if (l.paused) { if (blocked()) return; l.paused = false; App.render(); return App.toast(`${l.name} can practise again.`) } App.confirm({ title: `Pause ${l.name}?`, text: "They are stopped at their next action. Nothing is deleted.", ok: "Pause access", danger: true, run: () => { if (blocked()) return; l.paused = true; App.render(); App.toast("Access paused.", "pause") } }) }
App.acts.assignquiz = (el) => { const lid = el.dataset.l, left = S.quizzes.filter((z) => z.pub && !z.archived && !(lid in z.assigned)); App.open({ title: "Assign quizzes", body: () => left.length ? assignForm(left.map((z) => pickRow(z.id, z.title, `${z.level} · ${z.visibility === "everyone" ? "open to everyone" : "assigned only"}`)).join(""), `data-learner="${lid}"`) : `<p>All published quizzes are already assigned.</p>` }) }

/* ── Results ── */
function resultsFrame(tab, html) {
  return page("results", "Results", head("Results", "Finished attempts only.") + `<nav class="seg" aria-label="Result views"><a href="#results" ${tab === "list" ? 'aria-current="page"' : ""}>Attempts</a><a href="#results-summary" ${tab === "sum" ? 'aria-current="page"' : ""}>Summaries</a></nav>` + (gate("results") || html))
}
App.routes.results = () => {
  const { learner: l, quiz: z } = S.filter, list = App.flags.empty ? [] : S.attempts.filter((a) => (!l || a.learner === l) && (!z || a.quiz === z))
  const pick = (k, label, options) => `<label class="sr" for="r-${k}">${label}</label><select class="input" id="r-${k}" data-change="selfilter" data-k="${k}" data-fk="r-${k}"><option value="">${label}</option>${options.map((o) => `<option value="${o.id}" ${S.filter[k] === o.id ? "selected" : ""}>${esc(o.name || o.title)}</option>`).join("")}</select>`
  return resultsFrame("list", `<div class="filters">${pick("learner", "All learners", S.learners)}${pick("quiz", "All quizzes", S.quizzes)}</div>${list.length ? `<div class="list">${list.map(attemptRow).join("")}</div>` : empty("chart", "No results match", "Finished attempts appear here.")}`)
}
App.routes["results-summary"] = () => {
  const data = { quiz: [["Fractions and Percentages", 100, 1], ["Words and Grammar 1", 50, 2], ["Practice Test 2", 50, 2]], version: [["Fractions and Percentages v1", 100, 1], ["Words and Grammar 1 v1", 50, 2], ["Practice Test 2 v1", 50, 2]], section: [["Math", 100, 1], ["Vocabulary", 50, 2], ["Listening", 50, 2], ["Reading", 50, 2]], question: [["Which plants did the class grow?", 0, 2], ["Where will the class go on Friday?", 50, 2], ["What is the girl looking for?", 50, 2], ["Where is the garden?", 100, 2]] }
  const rows = App.flags.empty ? [] : data[S.filter.rollup]
  return resultsFrame("sum", `${seg("rollup", [["quiz", "Quiz"], ["version", "Version"], ["section", "Section"], ["question", "Question"]])}${rows.length ? `<div class="card stack lg">${rows.map(([l, p, n]) => `<div class="stack" style="gap:6px"><div class="row"><strong class="grow break">${l}</strong><span class="meta num">${plural(n, "attempt")}</span><strong class="num">${p}%</strong></div><div class="bar ${p < 50 ? "clay" : ""}" role="img" aria-label="${p} percent correct"><i style="width:${p}%"></i></div></div>`).join("")}</div>` : empty("chart", "No summaries yet", "")}`)
}
App.routes.attempt = (id = "r3") => {
  const a = S.attempts.find((v) => v.id === id); if (!a) return App.routes.notfound()
  const z = quiz(a.quiz), list = z?.pub ? questionsOf(z.pub.content) : []
  return page("results", "Attempt", head(`${esc(learner(a.learner).name)} · ${a.pct}%`, `${esc(z?.title || "")} v${a.v} · ${day(a.at)}`, `<a class="btn sec" href="#learner-${a.learner}">Learner</a>`) + `<p class="notice info">${icon("shield")}<span>Read only. Opening this attempt is recorded in the audit log.</span></p>
    ${list.map(({ x, s }, i) => { const mine = a.picks[i] || [], right = x.choices.every((c, k) => c.ok === mine.includes(k))
      return `<article class="card learner"><div class="row"><span class="eyebrow grow">${s.title} · Question ${i + 1}</span><span class="chip ${!mine.length ? "" : right ? "good" : "bad"}">${!mine.length ? "Left blank" : right ? `Correct · ${x.points} pt` : "Wrong · 0 pt"}</span></div><p class="lprompt">${rich(x.prompt)}</p>${x.figure ? figBlock(x.figure) : ""}${x.choices.map((c, k) => `<div class="lchoice ${c.ok ? "ok" : mine.includes(k) ? "no" : ""}"><b>${"ABCDEFGH"[k]}</b>${choiceHTML(c.t)}${mine.includes(k) || c.ok ? `<span class="meta" style="margin-left:auto">${mine.includes(k) ? "Their answer" : "Correct"}</span>` : ""}</div>`).join("")}</article>` }).join("")}`, { back: "results", narrow: true })
}

/* ── Math generation ── */
const CSTATUS = { in_review: ["warn", "To review"], approved: ["good", "Approved"], rejected: ["bad", "Rejected"], again: ["", "Asked again"], imported: ["teal", "In a quiz"] }
const mathTabs = (tab) => `<nav class="seg" aria-label="Math views">${[["math", "Requests"], ["math-review", "Review"], ["math-import", "Make a quiz"]].map(([r, l]) => `<a href="#${r}" ${tab === r ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`
const mathFrame = (tab, html) => page("math", "Math", head("Math questions", "Generated, checked, then approved by you.", `<a class="btn" href="#math-new">${icon("spark", "sm")}New request</a>`) + mathTabs(tab) + (gate("math questions") || html))
App.routes.math = () => mathFrame("math", S.requests.length && !App.flags.empty ? `<div class="list">${S.requests.map((r) => `<${r.status === "ready" ? `a href="#math-review"` : "div"} class="item noicon"><span><strong>${r.template}</strong><br><span class="meta">${plural(r.count, "question")} · ${r.level} · ${day(r.at)}</span></span><span class="chip ${{ ready: "good", queued: "warn", failed: "bad" }[r.status]}">${{ ready: "Ready", queued: "Generating", failed: "Failed" }[r.status]}</span></${r.status === "ready" ? "a" : "div"}>`).join("")}</div>` : empty("calc", "No requests yet", "Ask for a first set of questions."))
App.routes["math-new"] = () => page("math", "New request", head("New request", "Four question patterns are available today.") + `<form class="card stack lg" data-submit="request" novalidate>
  ${field("t", "Pattern", `<select class="input" id="t" name="template" data-fk="t"><option>Adding fractions</option><option>Percentage of a quantity</option><option>Area of a rectangle</option><option>Angles in a triangle</option></select>`)}
  <div class="grid two">${field("n", "How many (1 to 20)", `<input class="input" id="n" name="count" type="number" min="1" max="20" value="5" inputmode="numeric" data-fk="n" aria-describedby="n-err"><p class="err" id="n-err" role="alert"></p>`)}${field("lv", "Level", `<select class="input" id="lv" name="level" data-fk="lv"><option>Step 1</option><option>Step 2</option></select>`)}</div>
  ${field("tags", "Learning goals", `<input class="input" id="tags" name="tags" value="fractions" data-fk="tags">`, "Separate with commas. Difficulty is introductory. Language is English.")}
  <fieldset><legend class="h2">Worked solutions</legend><label class="check"><input type="radio" name="sol" checked>Show after the test</label><label class="check"><input type="radio" name="sol">Keep hidden</label></fieldset>
  <div class="actions"><button class="btn" type="submit" data-fk="send">Generate</button></div></form>`, { back: "math", narrow: true })
App.acts.request = (f) => { const n = +f.elements.count.value; if (!Number.isInteger(n) || n < 1 || n > 20) { $("#n-err").textContent = "Choose a number from 1 to 20."; return f.elements.count.focus() } if (blocked()) return
  const r = { id: nid("n"), template: f.elements.template.value, count: n, level: f.elements.level.value, status: "queued", at: TODAY }; S.requests.unshift(r); App.go("math"); App.toast("Request sent.")
  App.later(3000, () => { r.status = "ready"; const frac = r.template.startsWith("Adding"), kind = r.template.startsWith("Area") ? "rect" : r.template.startsWith("Angles") ? "tri" : ""; for (let i = 0; i < n; i++) { const a = i + 1
    if (kind) { const w = 4 + a * 2, h = 3 + a, p = 40 + a * 10, q2 = 50 + a * 5, third = 180 - p - q2
      S.candidates.push(kind === "rect" ? { id: nid("c"), req: r.id, status: "in_review", valid: true, correct: 0, figure: { kind: "rect", w, h }, prompt: "What is the area of this rectangle?", choices: [`${w * h} cm²`, `${2 * (w + h)} cm²`, `${w + h} cm²`] } : { id: nid("c"), req: r.id, status: "in_review", valid: true, correct: 0, figure: { kind: "triangle", a: p, b: q2 }, prompt: `Two angles of this triangle are ${p}° and ${q2}°. What is the third angle?`, choices: [`${third}°`, `${180 - p}°`, `${third + 10}°`] }); continue }
    S.candidates.push({ id: nid("c"), req: r.id, status: "in_review", valid: true, correct: 0, prompt: frac ? `What is $\\frac{${a}}{11} + \\frac{2}{11}$ ?` : `What is $${a * 10} \\%$ of $60$ ?`, choices: frac ? [`$\\frac{${a + 2}}{11}$`, `$\\frac{${a + 2}}{22}$`, `$\\frac{${a + 3}}{11}$`] : [`$${a * 6}$`, `$${a * 10}$`, `$${a * 6 + 4}$`] }) } if (location.hash === "#math") App.render() }) }
App.routes["math-review"] = () => { const list = App.flags.empty ? [] : S.candidates.filter((c) => c.status === S.filter.cands)
  return mathFrame("math-review", `${seg("cands", [["in_review", "To review"], ["approved", "Approved"], ["rejected", "Rejected"]])}${list.length ? `<div class="list">${list.map((c) => `<a class="item noicon" href="#candidate-${c.id}" data-fk="c-${c.id}"><span class="name"><strong>${rich(c.prompt)}</strong></span>${icon("chev")}<span class="cols"><span class="chip ${CSTATUS[c.status][0]}">${CSTATUS[c.status][1]}</span>${c.valid ? `<span class="chip good">Checks passed</span>` : `<span class="chip bad">A check failed</span>`}</span></a>`).join("")}</div>` : empty("check", "Nothing in this list", S.filter.cands === "in_review" ? "New questions appear here when a request is ready." : "")}`) }
App.routes.candidate = (id = "c1") => {
  const c = S.candidates.find((v) => v.id === id); if (!c) return App.routes.notfound()
  const open = c.status === "in_review", checks = [["Answer recomputed", true], ["Exactly one correct choice", true], ["Wording matches the pattern", c.valid], ["Formulas can be shown", true], ...(c.figure ? [["Figure matches the numbers", true]] : [])]
  return page("math", "Review question", head("Review question", `<span class="chip ${CSTATUS[c.status][0]}">${CSTATUS[c.status][1]}</span>`) + `<div class="columns"><div class="stack lg"><div class="card learner"><p class="eyebrow">What learners see</p><p class="lprompt">${rich(c.prompt)}</p>${c.figure ? figBlock(c.figure) : ""}${c.choices.map((t, i) => `<div class="lchoice ${i === c.correct ? "ok" : ""}"><b>${"ABC"[i]}</b>${choiceHTML(t)}${i === c.correct ? `<span class="chip good" style="margin-left:auto">Correct</span>` : ""}</div>`).join("")}</div><div class="card"><p class="eyebrow">Worked solution</p><p>Work out the expression, then pick the matching choice: ${rich(c.choices[c.correct])}.</p></div></div>
    <div class="stack lg"><div class="card stack"><h2 class="h2">Checks</h2>${checks.map(([l, ok]) => `<div class="row"><span class="chip ${ok ? "good" : "bad"}">${icon(ok ? "check" : "x", "sm")}${ok ? "Passed" : "Failed"}</span><span>${l}</span></div>`).join("")}</div>
    <details class="card"><summary class="h2" style="cursor:pointer;min-height:32px">Where it came from</summary><dl class="kv" style="margin-top:10px"><dt>Request</dt><dd>${c.req}</dd><dt>Generator</dt><dd>local · template-v1</dd><dt>Content hash</dt><dd class="mono">9f2c4a1e…${c.id}</dd></dl><pre class="code" tabindex="0">${esc(JSON.stringify({ prompt: c.prompt, choices: c.choices, answerIndex: c.correct }, null, 2))}</pre></details>
    ${open ? `<form class="card stack" data-submit="noop" novalidate>${field("reason", "Note (optional)", `<textarea class="input" id="reason" data-fk="reason" rows="2"></textarea>`)}<div class="actions"><button class="btn" type="button" data-act="review" data-id="${id}" data-v="approved" data-fk="approve" ${c.valid ? "" : 'disabled aria-describedby="whyno"'}>Approve</button><button class="btn sec" type="button" data-act="review" data-id="${id}" data-v="again" data-fk="again">Ask again</button><button class="btn danger sec" type="button" data-act="review" data-id="${id}" data-v="rejected" data-fk="reject">Reject</button></div>${c.valid ? "" : `<p class="reason" id="whyno">A failed check blocks approval.</p>`}</form>` : `<p class="notice info">${icon("check")}<span>Reviewed by Sam Tran.</span></p>`}</div></div>`, { back: "math-review" })
}
App.acts.noop = () => {}
App.acts.review = (el) => { if (blocked()) return; const c = S.candidates.find((v) => v.id === el.dataset.id); c.status = el.dataset.v; const next = S.candidates.find((v) => v.status === "in_review"); App.go(next ? `candidate-${next.id}` : "math-review"); App.toast(`${CSTATUS[c.status][1]}.${next ? " Showing the next one." : ""}`) }
App.routes["math-import"] = () => { const ready = App.flags.empty ? [] : S.candidates.filter((c) => c.status === "approved")
  return mathFrame("math-import", ready.length ? `<form class="card stack lg" data-submit="mathimport" novalidate><fieldset class="stack" style="gap:8px"><legend class="h2">Approved questions</legend>${ready.map((c) => `<label class="pickrow"><input type="checkbox" name="pick" value="${c.id}" checked data-fk="mi-${c.id}"><strong>${rich(c.prompt)}</strong></label>`).join("")}</fieldset>
    ${field("mt", "Quiz title", `<input class="input" id="mt" name="title" value="${ready.every((c) => c.figure) ? "Shape Practice" : "Fraction Practice"}" data-fk="mt">`)}<div class="grid two">${field("mm", "Time limit (minutes)", `<input class="input" id="mm" name="minutes" type="number" min="1" value="10" data-fk="mm">`)}${field("ml", "Level", `<select class="input" id="ml" name="level" data-fk="ml"><option>Step 1</option><option>Step 2</option></select>`)}</div><p class="err" id="mi-err" role="alert"></p><div class="actions"><button class="btn" type="submit" data-fk="mi-go">Create draft quiz</button></div></form>` : empty("calc", "No approved questions", "Approve questions first.", `<a class="btn" href="#math-review">Review questions</a>`)) }
App.acts.mathimport = (f) => { const picks = $$("[name=pick]:checked", f).map((i) => i.value), title = f.elements.title.value.trim(), m = +f.elements.minutes.value
  const err = !picks.length ? "Choose at least one question." : !title ? "Enter a quiz title." : S.quizzes.some((z) => z.slug === slugify(title)) ? "A quiz with this title already exists." : m < 1 ? "The time limit must be at least 1 minute." : ""
  if (err) { $("#mi-err").textContent = err; return } if (blocked()) return
  const geo = picks.every((pid) => S.candidates.find((v) => v.id === pid)?.figure)
  const qs = picks.map((pid) => { const c = S.candidates.find((v) => v.id === pid); c.status = "imported"; return Q(nid("k"), c.prompt, c.choices, c.correct, { locked: true, figure: c.figure, explain: `The answer is ${c.choices[c.correct]}.` }) })
  const z = { id: nid("q"), title, slug: slugify(title), level: f.elements.level.value, pub: null, draft: { v: 1, rev: 1, content: [geo ? SEC(nid("s"), "Geometry", "geometry", m, [G(nid("g"), null, qs)]) : SEC(nid("s"), "Math", "math", m, [G(nid("g"), null, qs)])] }, visibility: "everyone", assigned: {}, updated: TODAY }
  S.quizzes.unshift(z); App.go(`quiz-${z.id}`); App.toast("Draft quiz created.") }

App.routes.notfound = () => page("overview", "Not found", empty("search", "That page isn't here", "It may have been deleted.", `<a class="btn" href="#overview">Go to overview</a>`))
App.guard = (key) => (!S.signedIn && !["signin", "not-admin"].includes(key) ? "signin" : null)
App.after = () => { if (!location.hash.startsWith("#editor")) { App.edit = null; App.conflictFor = null } }
App.onState = (k, on) => { if (k === "conflict" && !on) App.conflictFor = null; if (k.startsWith("ticket")) S.ticketDone = null }
App.states = [["loading", "Lists are loading"], ["error", "Lists fail to load"], ["empty", "Nothing created yet"], ["offline", "Offline"], ["conflict", "Claude changed the draft (next save conflicts)"], ["uploadfail", "Uploads fail"], ["ticketexpired", "Upload link expired"], ["ticketused", "Upload link already used"]]
const signed = (fn) => () => { S.signedIn = true; fn && fn() }
const reset = () => { S.quizzes = makeQuizzes() }
const draft = signed(() => { if (!quiz("q1")?.draft) reset(); App.edit = null })
const go = (label, hash, fn) => [label, hash, signed(fn)]
App.screens = [
  ["Sign in", [["Sign in", "signin", () => { S.signedIn = false }], ["Not an admin", "not-admin", () => { S.signedIn = false }]]],
  ["Overview", [go("Overview", "overview")]],
  ["Quizzes", [go("Quiz list", "quizzes"), ["New quiz", "quizzes", signed(() => setTimeout(() => App.acts.newquiz(), 50))], go("Import", "import"), ["Quiz with draft", "quiz-q1", draft], go("Published quiz", "quiz-q2", reset), ["Who sees it", "quiz-q1-learners", draft], ["Versions", "quiz-q1-versions", draft], ["Publish, blocked", "quiz-q1", signed(() => { reset(); setTimeout(() => App.acts.publish({ dataset: { id: "q1" } }), 50) })], ["Publish, ready", "quiz-q4", signed(() => { reset(); setTimeout(() => App.acts.publish({ dataset: { id: "q4" } }), 50) })]]],
  ["Editor", [["Outline", "editor-q1", draft], ["Question", "editor-q1-q-k4", draft], ["Formula problem", "editor-q1-q-k5", draft], ["Locked math question", "editor-q2-q-k8", signed(() => { reset(); const z = quiz("q2"); z.draft = { v: 2, rev: 1, content: clone(z.pub.content) } })], ["Question with a figure", "editor-q7-q-k13", draft], ["Section", "editor-q1-s-s1", draft], ["Group with recording", "editor-q1-g-g1", draft], ["Group with passage", "editor-q1-g-g3", draft], ["Title and level", "editor-q1-settings", draft], ["Check draft", "validate-q1", draft]]],
  ["Questions and media", [go("All questions", "questions"), go("Published question", "question-q2-k8", reset), go("Media", "media"), go("Upload for Claude", "upload-ticket", () => { S.ticketDone = null; S.ticketEnd = 0 })]],
  ["Learners and results", [go("Learners", "learners"), go("Learner", "learner-l1"), go("Paused learner", "learner-l3"), go("Your own profile", "learner-l4"), go("Attempts", "results"), go("Summaries", "results-summary"), go("Attempt detail", "attempt-r3", reset)]],
  ["Math", [go("Requests", "math"), go("New request", "math-new"), go("Review queue", "math-review"), go("Review a question", "candidate-c1"), go("Review a figure question", "candidate-c6"), go("Failed check", "candidate-c2"), go("Make a quiz", "math-import")]],
]
/* Leaving the editor with unsaved changes asks first. */
document.addEventListener("click", (ev) => {
  const link = ev.target.closest('a[href^="#"]')
  if (!link || !App.edit?.dirty || ev.defaultPrevented || link.getAttribute("href") === location.hash) return
  ev.preventDefault(); ev.stopPropagation()
  const to = link.getAttribute("href")
  App.confirm({ title: "Discard unsaved changes?", text: "You changed this item and have not saved it. If you leave now, the changes are lost.", ok: "Discard changes", danger: true, run: () => { App.edit.dirty = false; location.hash = to } })
}, true)
App.start("overview")
