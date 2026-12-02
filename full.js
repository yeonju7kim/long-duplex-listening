// One player for all runs; switching runs keeps the position. The transcript
// beside it follows playback, and clicking a line seeks there.
const audio = new Audio();
const mute = { user: false, model: false };
let graph = null, data = null, current = null, lines = [];
const state = { example: 0, text: "asr" };
const $ = id => document.getElementById(id);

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
  transcript();
}

// Whisper hears the actual audio; the run's own log is what each side meant to say.
function transcript() {
  const { model, row } = current;
  const texts = {
    asr: row.asr && { user: row.asr.user, model: row.asr.model },
    log: { user: row.user, model: row.utterances },
  };
  if (!texts[state.text]) state.text = "log";
  const pick = $("tsource");
  pick.innerHTML = "";
  for (const [key, label] of [["asr", "Whisper로 받아 적은 글"], ["log", "대화 기록"]]) {
    const b = el("button", "", label);
    b.setAttribute("aria-selected", key === state.text);
    b.disabled = !texts[key];
    if (!texts[key]) b.title = "아직 받아 적는 중";
    b.addEventListener("click", () => { state.text = key; transcript(); });
    pick.append(b);
  }
  const box = $("tlines");
  box.innerHTML = "";
  const chosen = texts[state.text];
  lines = [...chosen.user.map(([t, text]) => ({ t, text, who: "user" })),
           ...chosen.model.map(([t, text]) => ({ t, text, who: "model" }))].sort((a, b) => a.t - b.t);
  for (const line of lines) {
    line.node = el("div", "bubble seek " + line.who);
    line.node.append(el("span", "who", `${line.who === "user" ? "LLM 상대" : model} · ${mmss(line.t)}`));
    line.node.append(el("p", "", line.text));
    line.node.addEventListener("click", () => { audio.currentTime = Math.max(0, line.t - 0.3); audio.play(); });
    box.append(line.node);
  }
  $("transcript").hidden = false;
  follow(true);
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
fetch("full.json?v=12021800").then(r => r.json()).then(d => { data = d; render(); });
