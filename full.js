// One player for all runs; switching runs keeps the position. The transcript
// beside it follows playback, and clicking a line seeks there.
const audio = new Audio();
const mute = { user: false, model: false };
let graph = null, data = null, current = null, lines = [], summaries = {};
const state = { example: 0, text: "asr" };
const $ = id => document.getElementById(id);
// Problems marked on each model line: [kind, time of the line it repeats].
const KINDS = {
  off: "뜬금없음", silent: "무응답", echo: "상대 말 따라 함",
  self: "자기 말 반복", bye: "작별 인사",
};
// A logged model line whose sound (Whisper on the model channel over the same span) shares
// less than this word-level agreement with the text; scored in build_gemini.py.
const SPLIT = 0.5;
const splitAt = row => (row.heard || []).map(([, score]) => score !== null && score < SPLIT);

function mmss(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Left channel is the partner, right is the model; each gets its own gain.
function connect() {
  if (graph) return graph.context.resume();
  const context = new AudioContext();
  const split = context.createChannelSplitter(2), merge = context.createChannelMerger(2);
  context.createMediaElementSource(audio).connect(split);
  graph = { context };
  for (const [key, channel] of [["user", 0], ["model", 1]]) {
    const gain = context.createGain();
    gain.gain.value = mute[key] ? 0 : 1;
    split.connect(gain, channel);
    gain.connect(merge, 0, channel);
    graph[key] = gain;
  }
  merge.connect(context.destination);
}

function start(example, model, row) {
  connect();
  const at = audio.src ? audio.currentTime : 0;
  current = { example, model, row };
  audio.src = row.full;
  audio.addEventListener("loadedmetadata", () => {
    audio.currentTime = at < audio.duration - 1 ? at : 0;  // a shorter run restarts
    audio.play();
  }, { once: true });
  $("player").hidden = false;
  $("seek").max = Math.floor(row.end_s);
  $("now").textContent = `${example.label} · ${model} · ${row.setting}`;
  jumps();
  mark();
  summary();
  transcript();
}

// What goes wrong in this run, written by Claude from its transcripts (summaries.json,
// keyed by the run's mp3 name). Hidden when the run was redone after it was written.
function summary() {
  const { row } = current;
  const s = summaries[row.full.split("/").pop().replace(/\.mp3$/, "")];
  const box = $("summary");
  box.hidden = !(s && s.end_s === row.end_s && row.asr && s.n_lines === row.asr.model.length);
  if (box.hidden) return;
  $("summary-head").textContent = s.headline;
  const list = $("summary-points");
  list.innerHTML = "";
  for (const [t, text] of s.points) {
    const at = el("button", "", mmss(t));
    at.addEventListener("click", () => { audio.currentTime = Math.max(0, t - 0.3); audio.play(); });
    const item = el("li");
    item.append(at, text);
    list.append(item);
  }
}

// Whisper hears the actual audio; the run's own log is what each side meant to say.
function transcript() {
  const { model, row } = current;
  const texts = {
    asr: row.asr && { user: row.asr.user, model: row.asr.model },
    log: { user: row.user, model: row.utterances },
    // The log's model lines, each with what was actually heard; partner lines as heard.
    both: row.heard && { user: row.asr.user, model: row.utterances },
  };
  if (!texts[state.text]) state.text = "log";
  const pick = $("tsource");
  pick.innerHTML = "";
  for (const [key, label] of [["asr", "Whisper로 받아 적은 글"], ["log", "대화 기록"], ["both", "글과 소리 함께"]]) {
    const b = el("button", "", label);
    b.setAttribute("aria-selected", key === state.text);
    b.disabled = !texts[key];
    if (!texts[key]) b.title = "아직 받아 적는 중";
    b.addEventListener("click", () => { state.text = key; transcript(); });
    pick.append(b);
  }
  const box = $("tlines");
  box.innerHTML = "";
  const both = state.text === "both";
  const chosen = texts[state.text], marks = (row.marks && row.marks[both ? "log" : state.text]) || [];
  const split = both ? splitAt(row) : [];
  const habit = habits(chosen.model);
  lines = [...chosen.user.map(([t, text]) => ({ t, text, who: "user" })),
           ...chosen.model.map(([t, text], i) => ({ t, text, who: "model", mark: marks[i], habit: habit.lines[i],
                                                    heard: both ? row.heard[i] : null, split: split[i] })),
           ...(row.silent_turns || []).map(t => ({ t, text: "(말 없음)", who: "model",
                                                   mark: ["silent", null], habit: null }))]
    .sort((a, b) => a.t - b.t);
  for (const line of lines) {
    line.node = el("div", "bubble seek " + line.who);
    line.node.append(el("span", "who", `${line.who === "user" ? "LLM 상대" : model} · ${mmss(line.t)}`));
    if (line.mark) {
      const [kind, at] = line.mark;
      line.node.classList.add("mistake", kind);
      const tag = el("span", "mistake-tag " + kind, KINDS[kind]);
      if (at !== null) {  // the earlier line it repeats; click to hear that one
        const ref = el("button", "", `← ${mmss(at)}`);
        ref.title = `${mmss(at)}에 ${kind === "echo" ? "상대가" : "모델이"} 한 말`;
        ref.addEventListener("click", e => { e.stopPropagation(); audio.currentTime = Math.max(0, at - 0.3); audio.play(); });
        tag.append(ref);
      }
      line.node.append(tag);
    }
    if (line.split) {
      line.node.classList.add("mistake", "split");
      const score = line.heard[1];
      line.node.append(el("span", "mistake-tag split",
        line.heard[0] ? `글≠소리 · 일치 ${Math.round(score * 100)}%` : "글≠소리 · 소리 없음"));
    }
    if (line.heard) line.node.append(el("span", "said-label", "대화 기록 (모델이 쓴 글)"));
    line.node.append(line.habit ? marked(line.text, line.habit) : el("p", "", line.text));
    if (line.heard) {
      line.node.append(el("span", "said-label", "실제 소리 (Whisper)"),
                       el("p", "heard", line.heard[0] || "(들리는 말 없음)"));
    }
    line.node.addEventListener("click", () => { audio.currentTime = Math.max(0, line.t - 0.3); audio.play(); });
    box.append(line.node);
  }
  $("transcript").hidden = false;
  habitLine(habit, chosen.model);
  timeline(marks, chosen.model, split);
  follow(true);
}

// Where the marked lines fall in the run, as ticks under the seek bar.
function timeline(marks, said, split) {
  const strip = $("marks");
  strip.innerHTML = "";
  const end = current.row.end_s;
  split.forEach((on, i) => {
    if (!on) return;
    const tick = el("span", "tick split");
    tick.style.left = `${(100 * said[i][0]) / end}%`;
    tick.title = `${mmss(said[i][0])} 글≠소리`;
    strip.append(tick);
  });
  marks.forEach((mark, i) => {
    if (!mark) return;
    const tick = el("span", "tick " + mark[0]);
    tick.style.left = `${(100 * said[i][0]) / end}%`;
    tick.title = `${mmss(said[i][0])} ${KINDS[mark[0]]}`;
    strip.append(tick);
  });
  for (const at of current.row.silent_turns || []) {
    const tick = el("span", "tick silent");
    tick.style.left = `${(100 * at) / end}%`;
    tick.title = `${mmss(at)} ${KINDS.silent}`;
    strip.append(tick);
  }
  strip.hidden = !strip.childElementCount;
}
$("marks").addEventListener("click", e => {
  const box = e.currentTarget.getBoundingClientRect();
  audio.currentTime = ((e.clientX - box.left) / box.width) * current.row.end_s;
  audio.play();
});

// Per run, how many model lines carry each mark (Whisper text when there is one).
function counts(row) {
  const marks = (row.marks && (row.marks.asr || row.marks.log)) || [];
  const node = el("span", "counts");
  if (row.quality_counts) {
    for (const kind of Object.keys(KINDS)) {
      const n = Number(row.quality_counts[kind] || 0);
      node.append(el("span", `count ${kind}${n ? "" : " zero"}`, `${KINDS[kind]} ${n}`));
    }
  } else {
    for (const kind of Object.keys(KINDS)) {
      const n = marks.filter(m => m && m[0] === kind).length;
      if (n) node.append(el("span", "count " + kind, `${KINDS[kind]} ${n}`));
    }
  }
  const n = splitAt(row).filter(Boolean).length;
  if (n) node.append(el("span", "count split", `글≠소리 ${n}`));
  const habit = habits((row.asr && row.asr.model) || row.utterances);
  for (const [side, label] of HABIT_LABELS) {
    const n = habit.lines.filter(h => h[side]).length;
    if (n) node.append(el("span", "count habit", `${label} ${n}`));
  }
  return node;
}

// Habitual openings and endings: a line's first two words, or the last three words of
// its final sentence, shared by at least HABIT_MIN lines and HABIT_SHARE of the run's
// model lines.  Each span is [key, start, end] in the line's text.
const HABIT_MIN = 4, HABIT_SHARE = 0.1;
const HABIT_LABELS = [["open", "같은 시작"], ["close", "같은 끝"]];
function wordsIn(text, offset = 0) {
  return [...text.toLowerCase().matchAll(/[a-z0-9']+/g)]
    .map(m => [m[0], offset + m.index, offset + m.index + m[0].length]);
}
function habits(said) {
  const lines = said.map(([, text]) => {
    const words = wordsIn(text);
    const sentences = [...text.matchAll(/[^.?!]+/g)].map(m => wordsIn(m[0], m.index)).filter(s => s.length);
    const end = sentences.length ? sentences[sentences.length - 1].slice(-3) : [];
    return {
      open: words.length >= 3 ? [`${words[0][0]} ${words[1][0]}`, words[0][1], words[1][2]] : null,
      close: end.length === 3 ? [end.map(w => w[0]).join(" "), end[0][1], end[2][2]] : null,
    };
  });
  const keep = {};
  for (const [side] of HABIT_LABELS) {
    const n = new Map();
    for (const h of lines) if (h[side]) n.set(h[side][0], (n.get(h[side][0]) || 0) + 1);
    keep[side] = new Map([...n].filter(([, c]) => c >= HABIT_MIN && c >= HABIT_SHARE * said.length));
    for (const h of lines) if (h[side] && !keep[side].has(h[side][0])) h[side] = null;
  }
  return { lines, keep };
}

// The line's text with its habitual opening and ending wrapped in <mark>.
function marked(text, habit) {
  const p = el("p");
  let at = 0;
  for (const span of [habit.open, habit.close]) {
    if (!span || span[1] < at) continue;  // an ending inside the opening stays unmarked
    p.append(text.slice(at, span[1]), el("mark", "habit", text.slice(span[1], span[2])));
    at = span[2];
  }
  p.append(text.slice(at));
  return p;
}

// Above the transcript: each habitual phrase as first said, with how many lines use it.
function habitLine(habit, said) {
  const box = $("habits");
  box.innerHTML = "";
  for (const [side, label] of HABIT_LABELS) {
    const phrases = [...habit.keep[side]].sort((a, b) => b[1] - a[1]);
    if (!phrases.length) continue;
    box.append(el("b", "", `자주 쓰는 ${side === "open" ? "시작" : "끝"}`));
    for (const [key, n] of phrases) {
      const i = habit.lines.findIndex(h => h[side] && h[side][0] === key);
      const [, start, end] = habit.lines[i][side];
      box.append(el("mark", "habit", said[i][1].slice(start, end)), el("span", "", `${n}줄`));
    }
  }
  box.hidden = !box.childElementCount;
}

// Scroll only when the current line changes, so reading ahead is not undone.
let shown = null;
function follow(jump) {
  const now = audio.currentTime;
  let last = null;
  for (const line of lines) if (line.t <= now) last = line;
  for (const line of lines) line.node.classList.toggle("now", line === last);
  if (last && (jump || last !== shown)) {
    const box = $("tlines");  // positioned, so offsetTop is relative to it
    box.scrollTop = last.node.offsetTop - box.clientHeight / 3;
  }
  shown = last;
}

function mark() {
  document.querySelectorAll(".run").forEach(b => {
    const on = current && b.row === current.row;
    b.classList.toggle("playing", on && !audio.paused);
    b.classList.toggle("loaded", on);
  });
  $("toggle").textContent = audio.paused ? "▶" : "⏸";
}

function jumps() {
  const nav = $("jumps");
  nav.innerHTML = "";
  for (let minute = 0; minute < data.minutes; minute += 5) {
    const b = el("button", "", `${minute}분`);
    b.disabled = minute * 60 >= current.row.end_s;
    b.addEventListener("click", () => { audio.currentTime = minute * 60; audio.play(); });
    nav.append(b);
  }
}

function muteButtons() {
  const nav = $("mute");
  nav.innerHTML = "";
  for (const [key, label] of [["user", "상대 (왼쪽)"], ["model", "모델 (오른쪽)"]]) {
    const b = el("button", "", `${mute[key] ? "🔇" : "🔊"} ${label}`);
    b.setAttribute("aria-pressed", !mute[key]);
    b.addEventListener("click", () => {
      mute[key] = !mute[key];
      if (graph) graph[key].gain.value = mute[key] ? 0 : 1;
      muteButtons();
    });
    nav.append(b);
  }
}

audio.addEventListener("timeupdate", () => {
  if (!current) return;
  $("clock").textContent = `${mmss(audio.currentTime)} / ${mmss(current.row.end_s)}`;
  if (!$("seek").matches(":active")) $("seek").value = audio.currentTime;
  follow(false);
});
audio.addEventListener("seeked", () => follow(true));
audio.addEventListener("play", mark);
audio.addEventListener("pause", mark);
$("seek").addEventListener("input", e => { audio.currentTime = +e.target.value; });
$("toggle").addEventListener("click", () => { connect(); audio.paused ? audio.play() : audio.pause(); });
$("back").addEventListener("click", () => { audio.currentTime = Math.max(0, audio.currentTime - 10); });
$("ahead").addEventListener("click", () => { audio.currentTime += 10; });

// Mean text-sound agreement per model and setting, per 5 minutes (full.json "agreement").
function agreementTable() {
  const box = $("agreement");
  if (!data.agreement || !data.agreement.length) return;
  const table = el("table", "agree");
  const head = el("tr");
  head.append(el("th", "", "모델"), el("th", "", "설정"));
  const bins = data.agreement[0].bins.length, size = data.agree_bin_s / 60;
  for (let b = 0; b < bins; b++) head.append(el("th", "", `${b * size}–${(b + 1) * size}분`));
  table.append(head);
  let last = null;
  for (const row of data.agreement) {
    const tr = el("tr", row.model === last ? "" : "first");
    tr.append(el("td", "", row.model === last ? "" : row.model), el("td", "", row.setting));
    last = row.model;
    row.bins.forEach((value, b) => {
      const td = el("td", "num", value === null ? "–" : `${Math.round(value * 100)}%`);
      if (value !== null) {
        td.style.setProperty("--gap", (1 - value).toFixed(2));
        td.classList.add(value < SPLIT ? "low" : "fill");
        td.title = `${row.lines[b]}줄 평균`;
      }
      tr.append(td);
    });
    table.append(tr);
  }
  box.append(table);
  box.hidden = false;
}

function render() {
  const tabs = $("tabs");
  tabs.innerHTML = "";
  data.examples.forEach((example, i) => {
    const b = el("button", "", example.label);
    b.setAttribute("aria-selected", i === state.example);
    b.addEventListener("click", () => { state.example = i; render(); });
    tabs.append(b);
  });

  const example = data.examples[state.example];
  const main = $("runs");
  main.innerHTML = "";
  for (const group of example.models) {
    const node = el("section", "model");
    node.append(el("h2", "", group.model));
    const list = el("div", "run-list");
    for (const row of group.rows) {
      const b = el("button", "run");
      b.row = row;
      b.append(el("span", "run-name", row.setting));
      if (!row.complete) b.append(el("span", "when", `${mmss(row.end_s)}에 끝남`));
      b.append(counts(row));
      b.addEventListener("click", () => {
        if (current && current.row === row) audio.paused ? audio.play() : audio.pause();
        else start(example, group.model, row);
      });
      list.append(b);
    }
    node.append(list);
    main.append(node);
  }
  // Same model and setting in another conversation: carry over at the same moment.
  if (current && current.example !== example) {
    const group = example.models.find(m => m.model === current.model);
    const row = group && group.rows.find(r => r.setting === current.row.setting);
    if (row) start(example, group.model, row);
  }
  mark();
}

muteButtons();
Promise.all([
  fetch("full.json?v=12162310").then(r => r.json()),
  fetch("summaries.json?v=12111800").then(r => (r.ok ? r.json() : {})).catch(() => ({})),
]).then(([d, s]) => { data = d; summaries = s; agreementTable(); render(); });
