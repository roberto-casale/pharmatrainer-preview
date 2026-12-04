/* PharmaTrainer (static) — shared script: sounds, pronunciation, figures, the local practice session.
   Nothing is sent anywhere. The device keeps only two temporary values in sessionStorage, gone when the tab
   closes: the mark that the terms were accepted and the study time of the visit (for the study diary). */
"use strict";

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- "Report a mistake": an e-mail to the author, the address assembled here ---------- */
function reportAddress() { return ["RRKazakova", "kpfu.ru"].join("@"); }
document.addEventListener("DOMContentLoaded", () => {
  const topic = document.body.dataset.topic || "";
  const subject = "PharmaTrainer: mistake" + (topic ? " in " + topic : "");
  document.querySelectorAll(".report-link").forEach((a) => {
    a.href = "mailto:" + reportAddress() + "?subject=" + encodeURIComponent(subject);
  });
});

/* ---------- sounds (short synthesized tones; the audio context is born from a tap) ---------- */
let _audio = null;
function prepareAudio() {
  try { _audio = _audio || new (window.AudioContext || window.webkitAudioContext)(); if (_audio.state === "suspended") _audio.resume(); } catch (e) { _audio = null; }
}
function tone(freq, start, length, gain, type) {
  const o = _audio.createOscillator(), g = _audio.createGain();
  o.type = type || "sine"; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, _audio.currentTime + start);
  g.gain.exponentialRampToValueAtTime(gain, _audio.currentTime + start + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, _audio.currentTime + start + length);
  o.connect(g); g.connect(_audio.destination);
  o.start(_audio.currentTime + start); o.stop(_audio.currentTime + start + length + 0.05);
}
function playGood() { if (!_audio) return; tone(660, 0, 0.14, 0.12); tone(880, 0.12, 0.22, 0.12); }
function playBad() { if (!_audio) return; tone(220, 0, 0.28, 0.1, "triangle"); if (navigator.vibrate) navigator.vibrate(90); }

/* ---------- pronunciation: the device's English voice, then the bundled clip, then a message ---------- */
function englishVoices() {
  if (!("speechSynthesis" in window)) return [];
  return speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
}
function voiceScore(v) {
  let score = 0;
  if (/premium/i.test(v.name)) score += 50;
  if (/enhanced|natural|neural/i.test(v.name)) score += 40;
  if (/google/i.test(v.name)) score += 30;
  if (/siri|aria|jenny|guy|ava|zoe|evan|nathan|allison|tom/i.test(v.name)) score += 10;
  if (/^en[-_]US/i.test(v.lang)) score += 8; else if (/^en[-_]GB/i.test(v.lang)) score += 5;
  if (/compact|espeak|eloquence|fred|zarvox|trinoids|whisper|bells|cellos|bad news|good news|bubbles|boing|bahh|jester|organ|superstar|wobble/i.test(v.name)) score -= 60;
  return score;
}
function englishVoice() {
  const voices = englishVoices();
  if (!voices.length) return null;
  return voices.slice().sort((a, b) => voiceScore(b) - voiceScore(a))[0];
}
let _utterance = null;   // kept on purpose: Chrome drops an utterance that is garbage-collected before it is spoken
function speakWithDevice(text) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) { resolve(false); return; }
    const v = englishVoice();
    if (!v) { resolve(false); return; }
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.lang = v.lang; u.rate = 0.88;
    let settled = false, timer = null;
    const finish = (ok) => { if (!settled) { settled = true; clearTimeout(timer); resolve(ok); } };
    u.onstart = () => finish(true);
    u.onend = () => finish(true);
    u.onerror = (e) => finish(e.error === "interrupted" || e.error === "canceled");
    timer = setTimeout(() => { finish(false); speechSynthesis.cancel(); }, 2500);
    _utterance = u;
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      speechSynthesis.cancel();
      setTimeout(() => speechSynthesis.speak(u), 120);
    } else {
      speechSynthesis.speak(u);
    }
  });
}
function nameSlug(text) { return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
let _clip = null;
function playClip(text) {
  return new Promise((resolve) => {
    if (typeof Audio !== "function") { resolve(false); return; }
    const a = new Audio("./audio-" + nameSlug(text) + ".m4a");
    _clip = a;
    a.onerror = () => resolve(false);
    a.play().then(() => resolve(true)).catch(() => resolve(false));
  });
}
async function say(text, auto) {
  if (!text) return;
  if (await speakWithDevice(text)) return;
  if (await playClip(text)) return;
  if (!auto && window.Alpine) Alpine.store("toast").show("Pronunciation is not available for this name on this device: no English voice is installed and there is no recorded clip.");
}

/* Offline use: the service worker caches every file at the first opening (https or localhost only). */
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("./sw.js").catch(() => {}); });
}

/* ---------- the session: drawn from the topic's question bank ---------- */
const MULTI_LIMIT = 2;   // at most this many "match" and this many "tree" questions per session

function buildSession(bankData, unit, size) {
  const wanted = new Set(unit.items);
  const byItem = new Map();
  bankData.questions.forEach((q) => {
    if (!wanted.has(q.primary)) return;
    if (!byItem.has(q.primary)) byItem.set(q.primary, []);
    byItem.get(q.primary).push(q);
  });
  const items = shuffle([...byItem.keys()]);
  const steps = [], used = { match: 0, tree: 0 }, taken = new Set(), kinds = {};
  for (let round = 0; round < 4 && steps.length < size; round++) {
    for (const item of items) {
      if (steps.length >= size) break;
      // a question not asked yet, of a kind not asked yet for this item when possible, within the limits
      let candidates = byItem.get(item).filter((q) => !taken.has(q.id) && !(q.kind in used && used[q.kind] >= MULTI_LIMIT));
      const fresh = candidates.filter((q) => !(kinds[item] || []).includes(q.kind));
      if (fresh.length) candidates = fresh;
      if (!candidates.length) continue;
      const q = shuffle(candidates)[0];
      taken.add(q.id);
      if (q.kind in used) used[q.kind] += 1;
      kinds[item] = (kinds[item] || []).concat(q.kind);
      steps.push(q);
    }
  }
  return shuffle(steps);
}

function advice(accuracy) {
  if (accuracy < 70) return "Repeat this unit tomorrow.";
  if (accuracy < 90) return "Repeat this unit in 3 days.";
  return "Repeat this unit in a week, and again in 2–3 weeks.";
}

const ACCEPTED = "pt.accepted";   // a mark in sessionStorage, gone when the tab closes
function hasAccepted() { try { return sessionStorage.getItem(ACCEPTED) === "1"; } catch (e) { return false; } }

/* ---------- study time: the minutes this visit has been on screen, counted on the device only ----------
   The study diary asks students for the time spent on the site. The count runs only while the page is visible
   (a locked phone or another app pauses it), starts after the terms are accepted, and lives in sessionStorage
   next to the acceptance mark, so it survives moving between pages and disappears when the tab is closed. */
const TIME = "pt.time";
const TICK_MS = 5000;
let _timeSeconds = (() => { try { return Math.max(0, Number(sessionStorage.getItem(TIME)) || 0); } catch (e) { return 0; } })();
let _timeLast = null;   // when the last tick found the page visible, its time; null while hidden or before acceptance
function timeCounting() { return document.visibilityState === "visible" && hasAccepted(); }
function timeTick() {
  const now = Date.now();
  if (_timeLast !== null) _timeSeconds += Math.min(Math.max(0, now - _timeLast), 2 * TICK_MS) / 1000;
  _timeLast = timeCounting() ? now : null;
  try { sessionStorage.setItem(TIME, String(Math.round(_timeSeconds))); } catch (e) { /* private mode: the count lives in this page only */ }
  if (window.Alpine && Alpine.store("time")) Alpine.store("time").seconds = hasAccepted() ? Math.floor(_timeSeconds) : null;
}
function studySeconds() { timeTick(); return _timeSeconds; }
document.addEventListener("visibilitychange", timeTick);
window.addEventListener("pagehide", timeTick);
setInterval(timeTick, TICK_MS);
timeTick();   // start counting from the opening of the page, not from the first tick

document.addEventListener("alpine:init", () => {
  // The first screen: the terms must be accepted before anything else, once per visit.
  Alpine.data("gate", () => ({
    accepted: hasAccepted(),
    init() { if (!this.accepted) document.body.classList.add("no-scroll"); },
    accept() {
      try { sessionStorage.setItem(ACCEPTED, "1"); } catch (e) { /* private mode: the gate shows again on the next page */ }
      this.accepted = true;
      document.body.classList.remove("no-scroll");
      timeTick();
    },
  }));

  // The study time shown in the top bar and at the end of a session.
  Alpine.store("time", {
    seconds: hasAccepted() ? Math.floor(_timeSeconds) : null,
    get minutes() { return this.seconds === null ? 0 : Math.floor(this.seconds / 60); },
    label() { return "Study time: " + this.minutes + " min"; },
  });

  Alpine.store("toast", {
    text: "", _timer: null,
    show(text) { this.text = text; clearTimeout(this._timer); this._timer = setTimeout(() => { this.text = ""; }, 4000); },
  });

  // The author's figures on the notes page: a "hide the names" toggle and a full-screen viewer with zoom.
  Alpine.data("figures", (figures) => ({
    figures, blank: {}, busy: {}, current: null, width: 0, fit: 0, pinch: null,
    init() {
      const box = this.$refs.scroll;
      const dist = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      box.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 2) return;
        this.pinch = { d: dist(e), w: this.width, sl: box.scrollLeft, st: box.scrollTop,
                       x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 };
      }, { passive: true });
      box.addEventListener("touchmove", (e) => {
        if (e.touches.length !== 2 || !this.pinch) return;
        e.preventDefault();
        this.setWidth(this.pinch.w * dist(e) / this.pinch.d, this.pinch);
      }, { passive: false });
      box.addEventListener("touchend", () => { this.pinch = null; }, { passive: true });
      setTimeout(() => this.figures.forEach((f) => { if (f.blank) new Image().src = "./" + f.blank; }), 1500);
    },
    src(i) { const f = this.figures[i]; return "./" + (this.blank[i] && f.blank ? f.blank : f.file); },
    toggle(i, hide) {
      if (!this.figures[i].blank || !!this.blank[i] === hide) return;
      this.blank[i] = hide; this.busy[i] = "loading";
    },
    loaded(i) { this.busy[i] = false; },
    failed(i) { this.busy[i] = "failed"; },
    busyText(i) { return this.busy[i] === "failed" ? "The figure could not be loaded: check the connection and try again." : "Loading the figure…"; },
    title() { return this.current === null ? "" : this.figures[this.current].title; },
    open(i) { this.current = i; this.fit = window.innerWidth; this.width = this.fit; document.body.classList.add("no-scroll"); },
    close() { this.current = null; document.body.classList.remove("no-scroll"); },
    ref(x, y) {
      const box = this.$refs.scroll, r = box.getBoundingClientRect();
      return { w: this.width, sl: box.scrollLeft, st: box.scrollTop, x: x ?? r.left + r.width / 2, y: y ?? r.top + r.height / 2 };
    },
    setWidth(w, from) {
      const box = this.$refs.scroll, r = box.getBoundingClientRect();
      w = Math.round(Math.min(Math.max(w, this.fit), 6000));
      if (w === this.width) return;
      const k = w / from.w, ax = from.x - r.left, ay = from.y - r.top;
      this.width = w;
      this.$nextTick(() => { box.scrollLeft = (from.sl + ax) * k - ax; box.scrollTop = (from.st + ay) * k - ay; });
    },
    zoomIn() { this.setWidth(this.width * 1.25, this.ref()); },
    zoomOut() { this.setWidth(this.width / 1.25, this.ref()); },
    toggleZoom(e) { this.setWidth(this.width > this.fit * 1.1 ? this.fit : this.fit * 2.5, this.ref(e.clientX, e.clientY)); },
  }));

  Alpine.data("practice", () => ({
    slug: "", unit: "all", size: 10, title: "", unitName: "",
    bank: null, steps: [], stepIndex: 0, planned: 0,   // never call the index "i": x-for loop variables named i would shadow it
    phase: "loading", error: "",
    selected: null, picked: [],
    pairs: {}, leftSel: null,
    placed: {}, pickId: null,
    result: null,
    firstTry: 0, answered: 0, summary: null, startSeconds: 0,

    get step() { return this.steps[this.stepIndex] || null; },
    get total() { return this.planned; },
    /* the bar counts first-time questions; a repeated question does not move it */
    get done() { return Math.min(this.planned, this.answered + (this.phase === "feedback" && this.step && !this.step.review ? 1 : 0)); },
    get percent() { return this.total ? Math.round(100 * this.done / this.total) : 0; },
    countText() {
      if (!this.step || !this.total || (this.phase !== "question" && this.phase !== "feedback")) return "";
      if (this.step.review) {
        const left = this.steps.slice(this.stepIndex).filter((s) => s.review).length;
        return "Once more · " + left + " to go";
      }
      return "Question " + Math.min(this.answered + 1, this.total) + " of " + this.total;
    },

    async init() {
      const p = new URLSearchParams(location.search);
      this.slug = p.get("topic") || ""; this.unit = p.get("sub") || "all";
      this.size = Number(p.get("size")) === 20 ? 20 : 10;
      document.body.dataset.topic = this.slug;
      await this.load();
    },

    async load() {
      this.phase = "loading";
      try {
        if (!/^[a-z0-9-]+$/.test(this.slug)) throw new Error("Topic not found.");
        const r = await fetch("./bank-" + this.slug + ".json");
        if (!r.ok) throw new Error("Topic not found.");
        this.bank = await r.json();
        this.title = this.bank.title;
        document.body.dataset.topic = this.title;
        document.title = this.title + " · PharmaTrainer";
        this.start();
      } catch (e) { this.error = e.message || "The questions could not be loaded: check the connection and try again."; this.phase = "error"; }
    },

    start() {
      const unit = this.bank.subchapters.find((s) => s.id === this.unit) || this.bank.subchapters[0];
      this.unitName = unit.name;
      this.steps = buildSession(this.bank, unit, this.size);
      this.planned = this.steps.length;
      this.stepIndex = 0; this.answered = 0; this.firstTry = 0; this.summary = null;
      this.startSeconds = studySeconds();
      if (!this.planned) { this.error = "There is nothing to practise here yet."; this.phase = "error"; return; }
      this.resetStep(); this.phase = "question";
    },

    resetStep() {
      this.selected = null; this.picked = []; this.pairs = {}; this.leftSel = null;
      this.placed = {}; this.pickId = null; this.result = null;
    },

    /* --- answering --- */
    canCheck() {
      const s = this.step;
      if (!s) return false;
      if (s.options) return this.selected !== null;
      if (s.kind === "spell") return this.picked.length === s.tiles.length;
      if (s.kind === "match") return Object.keys(this.pairs).length === s.left.length;
      if (s.kind === "tree") return s.columns.every((c, ci) => this.placedIn(ci).length === c.slots);
      return false;
    },
    evaluate() {
      const s = this.step;
      if (s.options) return this.selected === s.answer;
      if (s.kind === "spell") return this.picked.map((t) => s.tiles[t]).join("").toLowerCase() === s.answer;
      if (s.kind === "match") return s.left.every((_, li) => this.pairs[li] === s.answer[li]);
      if (s.kind === "tree") return s.columns.every((c, ci) => this.placedIn(ci).every((id) => c.accept.includes(id)));
      return false;
    },
    check() {
      if (!this.canCheck()) return;
      prepareAudio();
      const correct = this.evaluate();
      this.result = { correct };
      this.phase = "feedback";
      if (correct) playGood(); else playBad();
      if (correct && this.step.say) say(this.step.say, true);
    },
    answerText() {
      const s = this.step;
      if (!s) return "";
      if (s.options) return s.options[s.answer];
      if (s.kind === "spell") return s.word;
      return "";
    },
    next() {
      const s = this.step;
      if (!s || !this.result) return;
      if (!s.review) {
        this.answered += 1;
        if (this.result.correct) this.firstTry += 1;
        else this.steps.push({ ...s, review: true });   // a wrong answer comes back once, at the end of the session
      }
      this.resetStep();
      this.stepIndex += 1;
      if (this.stepIndex >= this.steps.length) this.finish();
      else this.phase = "question";
    },
    finish() {
      const accuracy = this.planned ? Math.round(100 * this.firstTry / this.planned) : 0;
      const seconds = Math.max(0, studySeconds() - this.startSeconds);
      this.summary = { questions: this.planned, correct: this.firstTry, accuracy, advice: advice(accuracy),
                       minutes: seconds < 60 ? "<1" : String(Math.round(seconds / 60)) };
      this.phase = "done";
    },
    restart() { this.start(); },

    /* --- multiple choice --- */
    optionClass(i) {
      const s = this.step;
      if (!s || this.phase !== "feedback") return { selected: this.selected === i };
      if (i === s.answer) return { right: true };
      if (i === this.selected) return { wrong: true };
      return {};
    },

    /* --- spelling --- */
    pick(i) { if (!this.picked.includes(i)) this.picked = [...this.picked, i]; },
    unpick(i) { this.picked = this.picked.filter((x) => x !== i); },
    tile(i) { const s = this.step; return s && s.tiles ? s.tiles[i] : ""; },
    freeSlots() { const s = this.step; return s && s.tiles ? Math.max(0, s.tiles.length - this.picked.length) : 0; },

    /* --- matching: tap a drug, then its group --- */
    tapLeft(li) {
      if (this.pairs[li] !== undefined) { delete this.pairs[li]; this.pairs = { ...this.pairs }; return; }
      this.leftSel = this.leftSel === li ? null : li;
    },
    tapRight(rj) {
      const owner = Object.keys(this.pairs).find((li) => this.pairs[li] === rj);
      if (owner !== undefined) { delete this.pairs[owner]; this.pairs = { ...this.pairs }; return; }
      if (this.leftSel === null) return;
      this.pairs = { ...this.pairs, [this.leftSel]: rj };
      this.leftSel = null;
    },
    pairOwner(rj) { const o = Object.keys(this.pairs).find((li) => this.pairs[li] === rj); return o === undefined ? null : Number(o); },
    pairNo(side, idx) {
      if (side === "left") return this.pairs[idx] !== undefined ? idx + 1 : 0;
      const o = this.pairOwner(idx);
      return o === null ? 0 : o + 1;
    },
    matchClass(side, idx) {
      const s = this.step;
      if (!s || !s.answer) return {};
      const feedback = this.phase === "feedback";
      const n = this.pairNo(side, idx);
      const cls = { paired: n > 0, ["pair-" + n]: n > 0 };
      if (side === "left") {
        if (feedback) { cls.right = this.pairs[idx] === s.answer[idx]; cls.wrong = this.pairs[idx] !== s.answer[idx]; }
        else cls.selected = this.leftSel === idx;
        return cls;
      }
      const o = this.pairOwner(idx);
      if (feedback && o !== null) { cls.right = s.answer[o] === idx; cls.wrong = s.answer[o] !== idx; }
      return cls;
    },
    matchHint() {
      const s = this.step;
      if (!s || !s.left || this.phase !== "question") return "";
      if (this.leftSel !== null) return "Now tap the group of " + s.left[this.leftSel] + ".";
      const n = Object.keys(this.pairs).length;
      if (n === 0) return "Tap a drug, then tap its group. Each pair gets a number.";
      if (n < s.left.length) return "Tap a numbered item to undo that pair.";
      return "All matched: check your answer.";
    },

    /* --- classification tree: pick a name, then tap a group --- */
    placedIn(ci) { return Object.keys(this.placed).filter((id) => this.placed[id] === ci); },
    nameOf(id) { const b = ((this.step && this.step.bank) || []).find((x) => x.id === id); return b ? b.name : id; },
    dropInto(ci) {
      if (this.pickId === null || this.phase !== "question") return;
      if (this.placedIn(ci).length >= this.step.columns[ci].slots) { Alpine.store("toast").show("That group is full: remove a name first."); return; }
      this.placed = { ...this.placed, [this.pickId]: ci };
      this.pickId = null;
    },
    unplace(id) { if (this.phase !== "question") return; const p = { ...this.placed }; delete p[id]; this.placed = p; },
    treeChipClass(id, ci) {
      if (this.phase !== "feedback" || !this.step || !this.step.columns || !this.step.columns[ci]) return {};
      return this.step.columns[ci].accept.includes(id) ? { right: true } : { wrong: true };
    },

    /* --- keyboard on a computer: 1-4 choose, Enter checks or continues --- */
    key(e) {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      const s = this.step;
      if (!s) return;
      if (e.key === "Enter") {
        if (this.phase === "feedback") { this.next(); e.preventDefault(); }
        else if (this.phase === "question" && this.canCheck()) { this.check(); e.preventDefault(); }
        return;
      }
      if (this.phase !== "question") return;
      if (s.options && /^[1-9]$/.test(e.key) && Number(e.key) <= s.options.length) { this.selected = Number(e.key) - 1; return; }
      if (s.kind === "spell") {
        if (e.key === "Backspace") { this.picked = this.picked.slice(0, -1); e.preventDefault(); return; }
        if (/^[a-z]$/i.test(e.key)) {
          const idx = s.tiles.findIndex((t, i) => t.toLowerCase() === e.key.toLowerCase() && !this.picked.includes(i));
          if (idx >= 0) this.pick(idx);
        }
      }
    },
  }));
});
