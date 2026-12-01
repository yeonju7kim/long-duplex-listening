const STORE = "collapse-listening-ratings-v1";
const audio = new Audio();
let data = null;
let current = null;      // play button currently sounding
let chain = [];          // remaining buttons of a row being played in order
let ratings = load();

function load() {
  try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { return {}; }
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(ratings)); } catch { /* storage unavailable */ }
  updateCount();
}
function updateCount() {
  document.getElementById("count").textContent = `판단 ${Object.keys(ratings).length}개`;
}
function mmss(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function stop() {
  audio.pause();
  if (current) current.classList.remove("playing"), current.textContent = "▶";
  current = null;
}
function play(button) {
  if (current === button) { chain = []; stop(); return; }
  stop();
  current = button;
  button.classList.add("playing");
  button.textContent = "❚❚";
  audio.src = button.dataset.src;
  audio.play();
}
audio.addEventListener("ended", () => {
  stop();
  const next = chain.shift();
  if (next) play(next);
});

function cell(key, c) {
  const td = document.createElement("td");
  if (c.ended) {
    td.innerHTML = `<div class="ended">대화 끝</div>`;
    return td;
  }
  const box = document.createElement("div");
  box.className = "cell";
  const button = document.createElement("button");
  button.className = "play";
  button.textContent = "▶";
  button.dataset.src = c.file;
  button.setAttribute("aria-label", `${c.minute}분 재생`);
  button.addEventListener("click", () => { chain = []; play(button); });
  box.append(button);
  const when = document.createElement("div");
  when.className = "when";
  when.textContent = mmss(c.start_s);
  box.append(when);
  if (c.voiced < 0.1) {
    const tag = document.createElement("span");
    tag.className = "tag quiet";
    tag.textContent = "거의 무음";
    box.append(tag);
  }
  const rate = document.createElement("div");
  rate.className = "rate";
  const id = `${key}|${c.minute}`;
  for (const v of ["정상", "이상", "붕괴"]) {
    const b = document.createElement("button");
    b.textContent = v;
    b.dataset.v = v;
    if (ratings[id] === v) b.classList.add("on");
    b.addEventListener("click", () => {
      if (ratings[id] === v) delete ratings[id]; else ratings[id] = v;
      rate.querySelectorAll("button").forEach(x => x.classList.toggle("on", ratings[id] === x.dataset.v));
      save();
    });
    rate.append(b);
  }
  box.append(rate);
  td.append(box);
  return td;
}

function render(index) {
  stop(); chain = [];
  document.querySelectorAll("#tabs button").forEach((b, i) => b.setAttribute("aria-selected", i === index));
  const conv = data.conversations[index];
  const main = document.getElementById("content");
  main.innerHTML = "";
  for (const model of conv.models) {
    const section = document.createElement("section");
    section.className = "model";
    section.innerHTML = `<h2>${model.model}</h2>`;
    const scroll = document.createElement("div");
    scroll.className = "scroll";
    const table = document.createElement("table");
    const head = data.times_min.map(t => `<th>${t}분</th>`).join("");
    table.innerHTML = `<thead><tr><th class="setting">설정</th>${head}</tr></thead>`;
    const body = document.createElement("tbody");
    for (const row of model.rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.className = "setting";
      th.textContent = row.setting;
      const chainButton = document.createElement("button");
      chainButton.className = "chain";
      chainButton.textContent = "▶ 이 줄 이어 듣기";
      th.append(chainButton);
      tr.append(th);
      const key = `${conv.sample_id}|${model.model}|${row.setting}`;
      for (const c of row.cells) tr.append(cell(key, c));
      chainButton.addEventListener("click", () => {
        const buttons = [...tr.querySelectorAll(".play")];
        chain = buttons.slice(1);
        play(buttons[0]);
      });
      body.append(tr);
    }
    table.append(body);
    scroll.append(table);
    section.append(scroll);
    main.append(section);
  }
}

function downloadCsv() {
  const rater = document.getElementById("rater").value.trim() || "anonymous";
  const lines = ["rater,example,model,setting,minute,judgement"];
  for (const [id, v] of Object.entries(ratings)) {
    const [example, model, setting, minute] = id.split("|");
    lines.push([rater, example, model, setting, minute, v].map(x => `"${String(x).replace(/"/g, '""')}"`).join(","));
  }
  const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `listening_${rater}.csv`;
  a.click();
}

fetch("data.json").then(r => r.json()).then(json => {
  data = json;
  const tabs = document.getElementById("tabs");
  data.conversations.forEach((conv, i) => {
    const b = document.createElement("button");
    b.textContent = conv.label;
    b.title = `대화 ${conv.sample_id}`;
    b.addEventListener("click", () => render(i));
    tabs.append(b);
  });
  render(0);
  updateCount();
});
document.getElementById("download").addEventListener("click", downloadCsv);
document.getElementById("clear").addEventListener("click", () => {
  if (!confirm("이 브라우저에 저장된 판단을 모두 지울까요?")) return;
  ratings = {}; save();
  render([...document.querySelectorAll("#tabs button")].findIndex(b => b.getAttribute("aria-selected") === "true"));
});
