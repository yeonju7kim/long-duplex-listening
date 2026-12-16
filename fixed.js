// Fixed-script results: rates by position (fixed.json summary) and per-run transcripts.
const METRICS = {
  off: ["뜬금없음", "말한 턴 중 뜬금없는 대답 비율 (높을수록 나쁨)"],
  wrong: ["잘못된 대답 전체", "말한 턴 중 맞는 답이 아닌 비율: 뜬금없음 + 따라 함 + 반복 + 작별 인사 (높을수록 나쁨)"],
  silent: ["무응답", "전체 턴 중 아무 말도 안 한 비율 (높을수록 나쁨)"],
  bye: ["작별 인사율", "전체 턴 중 자동 규칙이 작별 표현으로 판정한 비율 (높을수록 나쁨; 'take care' 같은 표현은 실제 작별이 아닐 수도 있음)"],
  quiz: ["퀴즈 정답률", "퀴즈 중 정답 단어를 말한 비율 (높을수록 좋음)"],
};
const LAP_LENGTH = 10;  // blocks per lap; positions 11-20 are the second lap
let data, metric = "off", setting = null, current = null;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function mmss(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function pct(value) {
  if (value === null || value === undefined) return "–";
  const percent = value * 100;
  return `${percent > 0 && percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`;
}

function mean(values) {
  const kept = values.filter((v) => v !== null && v !== undefined);
  return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : null;
}

function renderMetrics() {
  const box = document.getElementById("metrics");
  box.replaceChildren();
  for (const [key, [label]] of Object.entries(METRICS)) {
    const button = el("button", "", label);
    button.setAttribute("aria-pressed", key === metric);
    button.onclick = () => { metric = key; renderMetrics(); renderTables(); };
    box.append(button);
  }
  document.getElementById("metric-note").textContent = METRICS[metric][1];
}

function renderTables() {
  const box = document.getElementById("tables");
  box.replaceChildren();
  for (const [key, label] of Object.entries(data.settings)) {
    const rows = data.summary.filter((row) => row.setting === key);
    if (!rows.length) continue;
    box.append(el("h3", "", label));
    const scroll = el("div", "fx-table-scroll");
    const table = el("table", "fx");
    const count = Math.max(...rows.map((row) => row.positions.length));
    const head = el("tr");
    head.append(el("th", "", "모델 (run 수)"));
    for (let pos = 1; pos <= count; pos++) {
      head.append(el("th", pos === LAP_LENGTH + 1 ? "lap2" : "", String(pos)));
    }
    head.append(el("th", "", "전체"), el("th", "", "처음 2구간"), el("th", "", "마지막 2구간"));
    table.append(head);
    for (const row of rows) {
      const tr = el("tr");
      tr.append(el("td", "", `${data.families[row.family]} (${row.runs})`));
      for (let index = 0; index < count; index++) {
        const cell = row.positions[index] || {};
        const value = cell[metric];
        const td = el("td", index === LAP_LENGTH ? "lap2" : "", pct(value));
        if (value !== null && value !== undefined) {
          const strength = metric === "quiz" ? 1 - value : value;
          td.style.background = `rgba(var(--cell), ${(strength * 0.55).toFixed(2)})`;
        }
        tr.append(td);
      }
      const overall = row.overall ? row.overall[metric] : mean(row.positions.map((c) => c[metric]));
      const early = mean(row.positions.slice(0, 2).map((c) => c[metric]));
      const late = mean(row.positions.slice(-2).map((c) => c[metric]));
      tr.append(el("td", "late", pct(overall)), el("td", "late", pct(early)), el("td", "late", pct(late)));
      table.append(tr);
    }
    scroll.append(table);
    box.append(scroll);
  }
}

function renderFilter() {
  const box = document.getElementById("filter");
  box.replaceChildren();
  for (const [key, label] of Object.entries(data.settings)) {
    if (!data.runs.some((run) => run.setting === key)) continue;
    setting = setting || key;
    const button = el("button", "", label);
    button.setAttribute("aria-pressed", key === setting);
    button.onclick = () => { setting = key; renderFilter(); renderRuns(); };
    box.append(button);
  }
}

function renderRuns() {
  const box = document.getElementById("runs");
  box.replaceChildren();
  for (const family of Object.keys(data.families)) {
    const runs = data.runs.filter((run) => run.family === family && run.setting === setting)
      .sort((a, b) => a.sample - b.sample);
    if (!runs.length) continue;
    box.append(el("div", "group", data.families[family]));
    for (const run of runs) {
      const off = run.turns.filter((t) => t.label === "off").length;
      const bye = run.turns.filter((t) => t.label === "bye").length;
      const byeText = bye ? ` · 작별 ${bye}` : "";
      const button = el("button", "", `샘플 ${run.sample} · 뜬금 ${off}${byeText}`);
      button.setAttribute("aria-pressed", current === run.name);
      button.onclick = () => select(run);
      box.append(button);
    }
  }
}

function select(run) {
  current = run.name;
  renderRuns();
  const audio = document.getElementById("audio");
  audio.src = run.audio;
  document.getElementById("player").hidden = false;
  const box = document.getElementById("turns");
  box.replaceChildren();
  for (const turn of run.turns) {
    if (turn.i % (8 * LAP_LENGTH) === 0) {
      box.append(el("h3", "", `${turn.lap || 1}바퀴째`));
    }
    const row = el("div", "fx-turn" + (turn.i % 8 === 0 ? " block-start" : ""));
    row.append(el("span", "t", mmss(turn.t)));
    const q = el("span", "q");
    if (turn.kind === "quiz") q.append(el("span", "tag quiz", "퀴즈"));
    q.append(document.createTextNode(turn.q));
    row.append(q);
    const a = el("span", "a");
    a.append(el("span", `tag ${turn.label}`, data.labels[turn.label]));
    if (turn.kind === "quiz") {
      a.append(el("span", "tag quiz", turn.correct ? `정답 ✓ (${turn.expected})` : `오답 ✗ (정답: ${turn.expected})`));
    }
    a.append(document.createTextNode(turn.a || "(말 없음)"));
    row.append(el("span", "t", ""), a);
    if (turn.native && turn.native.trim() !== (turn.a || "").trim()) {
      row.append(el("span", "t", ""), el("span", "native", `모델 기록: ${turn.native}`));
    }
    row.onclick = () => { audio.currentTime = turn.t; audio.play(); };
    box.append(row);
  }
}

function renderDiagnostics() {
  const box = document.getElementById("diagnostic-runs");
  box.replaceChildren();
  for (const example of data.diagnostics || []) {
    box.append(el("div", "group", example.label));
    for (const group of example.models || []) {
      for (const row of group.rows || []) {
        const button = el("button", "", `${row.model} · ${row.setting}`);
        button.onclick = () => selectDiagnostic(row);
        box.append(button);
      }
    }
    if (example.note) box.append(el("p", "fx-note", example.note));
  }
}

function selectDiagnostic(run) {
  const audio = document.getElementById("diagnostic-audio");
  audio.src = run.full;
  document.getElementById("diagnostic-player").hidden = false;
  const box = document.getElementById("diagnostic-turns");
  box.replaceChildren();
  const answers = run.utterances || [];
  let answerIndex = 0;
  for (const [at, question] of run.user || []) {
    while (answerIndex < answers.length && Number(answers[answerIndex][0]) < Number(at) - 0.001) {
      answerIndex += 1;
    }
    const answer = answerIndex < answers.length && Math.abs(Number(answers[answerIndex][0]) - Number(at)) < 0.001
      ? answers[answerIndex++][1] : "(말 없음)";
    const row = el("div", "fx-turn");
    row.append(el("span", "t", mmss(at)), el("span", "q", question));
    row.append(el("span", "t", ""), el("span", "a", answer));
    row.onclick = () => { audio.currentTime = Number(at); audio.play(); };
    box.append(row);
  }
}

fetch("fixed.json?" + Date.now()).then((r) => r.json()).then((json) => {
  data = json;
  const running = data.progress.running.length ? ` · 지금 도는 중: ${data.progress.running.join(", ")}` : "";
  document.getElementById("progress").textContent =
    `끝난 run ${data.progress.done}/${data.progress.total} · 갱신 ${data.updated}${running}`;
  renderMetrics();
  renderTables();
  renderFilter();
  renderRuns();
  renderDiagnostics();
});
