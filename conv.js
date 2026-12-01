// The user and model clips share the run's timeline, so playing them together
// replays the conversation. The user clip is the clock; the model clip follows.
const user = new Audio(), model = new Audio();
const mute = { user: false, model: false };
let graph = null, conv = null, playing = null;
const state = { source: 0, example: 0, model: 0, time: 0 };
// LLM-partner runs take turns with the model; the CANDOR replay is a recorded
// person who keeps talking regardless of the model.
const SOURCES = [
  { label: "LLM 상대와 대화 (20분)", file: "agent.json", partner: "LLM 상대" },
  { label: "CANDOR 녹음 재생 (60분)", file: "conversation.json", partner: "사람" },
];
const loaded = {};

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

// Pan the user left and the model right so overlapping speech stays separable.
function connect() {
  if (graph) return graph.context.resume();
  const context = new AudioContext();
  graph = { context };
  for (const [key, audio, pan] of [["user", user, -0.6], ["model", model, 0.6]]) {
    const gain = context.createGain();
    gain.gain.value = mute[key] ? 0 : 1;
    context.createMediaElementSource(audio)
      .connect(new StereoPannerNode(context, { pan })).connect(gain).connect(context.destination);
    graph[key] = gain;
  }
}

function stop() {
  user.pause(); model.pause();
  if (playing) playing.button.textContent = "▶ 2분 함께 듣기";
  document.querySelectorAll(".bubble.now").forEach(b => b.classList.remove("now"));
  playing = null;
}

function play(column, offset) {
  connect();
  if (playing !== column) {
    stop();
    user.src = column.userClip;
    model.src = column.modelClip;
    playing = column;
  }
  user.currentTime = model.currentTime = offset;
  user.play(); model.play();
}

function tick() {
  if (!playing) return;
  const offset = user.currentTime;
  if (!model.ended && Math.abs(model.currentTime - offset) > 0.3 && offset < model.duration) {
    model.currentTime = offset;
  }
  playing.button.textContent = `⏸ ${mmss(offset)} / ${mmss(conv.window_s)}`;
  const now = playing.from + offset;
  for (const who of ["user", "model"]) {
    const said = playing.bubbles.filter(b => b.who === who && b.t <= now);
    const last = said[said.length - 1];
    const current = last && now - last.t < 15 ? last : null;
    playing.bubbles.forEach(b => b.who === who && b !== current && b.node.classList.remove("now"));
    if (current && !current.node.classList.contains("now")) {
      current.node.classList.add("now");
      const box = current.node.parentElement;  // follow along inside the column only
      box.scrollTop = current.node.offsetTop - box.offsetTop - box.clientHeight / 3;
    }
  }
}
user.addEventListener("timeupdate", () => { if (!user.paused) tick(); });
user.addEventListener("ended", stop);

function buttons(id, labels, key) {
  const nav = document.getElementById(id);
  nav.innerHTML = "";
  labels.forEach((label, i) => {
    const b = el("button", "", label);
    b.setAttribute("aria-selected", i === state[key]);
    b.addEventListener("click", () => { state[key] = i; render(); });
    nav.append(b);
  });
}

function muteButtons() {
  const nav = document.getElementById("mute");
  nav.innerHTML = "";
  for (const [key, label] of [["user", "상대 소리 (왼쪽)"], ["model", "모델 소리 (오른쪽)"]]) {
    const b = el("button", "", `${mute[key] ? "🔇" : "🔊"} ${label}`);
    b.setAttribute("aria-selected", !mute[key]);
    b.addEventListener("click", () => {
      mute[key] = !mute[key];
      if (graph) graph[key].gain.value = mute[key] ? 0 : 1;
      muteButtons();
    });
    nav.append(b);
  }
}

function sourceButtons() {
  const nav = document.getElementById("source");
  nav.innerHTML = "";
  SOURCES.forEach((source, i) => {
    const b = el("button", "", source.label);
    b.setAttribute("aria-selected", i === state.source);
    b.addEventListener("click", () => {
      Object.assign(state, { source: i, example: 0, model: 0, time: 0 });
      load();
    });
    nav.append(b);
  });
}

function load() {
  const source = SOURCES[state.source];
  loaded[source.file] ??= fetch(source.file).then(r => r.json());
  loaded[source.file].then(c => { conv = c; render(); });
}

function render() {
  stop();
  sourceButtons();
  const partner = SOURCES[state.source].partner;
  state.time = Math.min(state.time, conv.times_min.length - 1);
  const example = conv.examples[state.example];
  state.model = Math.min(state.model, example.models.length - 1);
  buttons("tabs", conv.examples.map(e => e.label), "example");
  buttons("models", example.models.map(m => m.model), "model");
  buttons("times", conv.times_min.map(t => `${t}분`), "time");
  muteButtons();

  const group = example.models[state.model];
  const minute = conv.times_min[state.time];
  const from = minute * 60, to = from + conv.window_s;
  const main = document.getElementById("chat");
  main.innerHTML = "";

  for (const row of group.rows) {
    const node = el("section", "column");
    const head = el("div", "column-head");
    head.append(el("h2", "", row.setting));
    // Agent runs carry their own partner per row; CANDOR shares one recording.
    const userClip = (row.user_audio || example.user_audio)[minute];
    const column = { from, bubbles: [], userClip, modelClip: row.audio[minute] };
    if (column.modelClip && column.userClip) {
      column.button = el("button", "listen", "▶ 2분 함께 듣기");
      column.button.addEventListener("click", () => {
        if (playing === column && !user.paused) {
          user.pause(); model.pause();
          column.button.textContent = `▶ ${mmss(user.currentTime)}부터 이어 듣기`;
        } else play(column, playing === column ? user.currentTime : 0);
      });
      head.append(column.button);
    }
    node.append(head);

    const body = el("div", "messages");
    if (row.end_s <= from) {
      body.append(el("p", "empty", `run 종료 (${mmss(row.end_s)}에 끝남)`));
    } else {
      const userSaid = (row.user || example.user).filter(([t]) => t >= from && t < to)
        .map(([t, text]) => ({ t, text, who: "user" }));
      const said = row.utterances.filter(([t]) => t >= from && t < to).map(([t, text]) => ({ t, text, who: "model" }));
      for (const item of [...userSaid, ...said].sort((a, b) => a.t - b.t)) {
        const bubble = el("div", `bubble ${item.who}`);
        bubble.append(el("span", "who", `${item.who === "user" ? partner : group.model} · ${mmss(item.t)}`));
        bubble.append(el("p", "", item.text));
        if (column.button) {
          bubble.classList.add("seek");
          bubble.title = "여기서부터 듣기";
          bubble.addEventListener("click", () => play(column, Math.max(0, item.t - from - 0.5)));
        }
        column.bubbles.push({ ...item, node: bubble });
        body.append(bubble);
      }
      if (!said.length) body.append(el("p", "empty", "이 2분 동안 모델이 아무 말도 하지 않았습니다."));
      if (row.end_s < to) body.append(el("p", "empty", `run이 ${mmss(row.end_s)}에 끝났습니다.`));
    }
    node.append(body);
    main.append(node);
  }
}

load();
