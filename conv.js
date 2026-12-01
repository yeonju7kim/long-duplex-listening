const audio = new Audio();
let conv = null, clips = null;
const state = { example: 0, model: 0, time: 0 };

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

function clipFor(sampleId, model, setting, minute) {
  const example = clips.conversations.find(c => c.sample_id === sampleId);
  const m = example && example.models.find(x => x.model === model);
  const row = m && m.rows.find(r => r.setting === setting);
  return row && row.cells.find(c => c.minute === minute && c.file);
}

function render() {
  audio.pause();
  const example = conv.examples[state.example];
  state.model = Math.min(state.model, example.models.length - 1);
  buttons("tabs", conv.examples.map(e => e.label), "example");
  buttons("models", example.models.map(m => m.model), "model");
  buttons("times", conv.times_min.map(t => `${t}분`), "time");

  const model = example.models[state.model];
  const minute = conv.times_min[state.time];
  const from = minute * 60, to = from + conv.window_s;
  const user = example.user.filter(([t]) => t >= from && t < to).map(([t, text]) => ({ t, text, who: "user" }));
  const main = document.getElementById("chat");
  main.innerHTML = "";

  for (const row of model.rows) {
    const column = el("section", "column");
    const head = el("div", "column-head");
    head.append(el("h2", "", row.setting));
    const clip = clipFor(example.sample_id, model.model, row.setting, minute);
    if (clip) {
      const play = el("button", "listen", `▶ 이 시점 15초 듣기 (${mmss(clip.start_s)})`);
      play.addEventListener("click", () => {
        if (!audio.paused && audio.dataset.src === clip.file) { audio.pause(); return; }
        audio.src = audio.dataset.src = clip.file;
        audio.play();
      });
      head.append(play);
    }
    column.append(head);

    const body = el("div", "messages");
    if (row.end_s <= from) {
      body.append(el("p", "empty", `run 종료 (${mmss(row.end_s)}에 끝남)`));
    } else {
      const said = row.utterances.filter(([t]) => t >= from && t < to).map(([t, text]) => ({ t, text, who: "model" }));
      const merged = [...user, ...said].sort((a, b) => a.t - b.t);
      for (const item of merged) {
        const bubble = el("div", `bubble ${item.who}`);
        bubble.append(el("span", "who", `${item.who === "user" ? "사람" : model.model} · ${mmss(item.t)}`));
        bubble.append(el("p", "", item.text));
        body.append(bubble);
      }
      if (!said.length) body.append(el("p", "empty", "이 2분 동안 모델이 아무 말도 하지 않았습니다."));
      if (row.end_s < to) body.append(el("p", "empty", `run이 ${mmss(row.end_s)}에 끝났습니다.`));
    }
    column.append(body);
    main.append(column);
  }
}

Promise.all([fetch("conversation.json").then(r => r.json()), fetch("data.json").then(r => r.json())])
  .then(([c, d]) => { conv = c; clips = d; render(); });
