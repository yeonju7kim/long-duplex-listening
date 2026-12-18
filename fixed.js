// Fixed-script results: rates by position (fixed.json summary) and per-run transcripts.
const METRICS = {
  off: ["뜬금없음", "말한 턴 중 뜬금없는 대답 비율 (높을수록 나쁨)"],
  wrong: ["잘못된 대답 전체", "말한 턴 중 맞는 답이 아닌 비율: 뜬금없음 + 따라 함 + 반복 + 작별 인사 (높을수록 나쁨)"],
  silent: ["무응답", "전체 턴 중 아무 말도 안 한 비율 (높을수록 나쁨)"],
  bye: ["작별 인사율", "전체 턴 중 자동 규칙이 작별 표현으로 판정한 비율 (높을수록 나쁨; 'take care' 같은 표현은 실제 작별이 아닐 수도 있음)"],
  quiz: ["퀴즈 정답률", "퀴즈 중 정답 단어를 말한 비율 (높을수록 좋음)"],
};
const LAP_LENGTH = 10;  // blocks per lap; positions 11-20 are the second lap
const DIAGNOSTIC_SETTING = "system_prompt_fixed";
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

function errorClass(turn) {
  return turn.label !== "ok" || (turn.kind === "quiz" && turn.correct === false) ? " error" : "";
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
      const late = mean((row.late_positions || row.positions.slice(-2)).map((c) => c[metric]));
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
  const settings = Object.entries(data.settings);
  for (const [key, label] of settings) {
    if (key === DIAGNOSTIC_SETTING) {
      const button = el("button", "", label);
      button.setAttribute("aria-pressed", key === setting);
      button.onclick = () => { setting = key; current = null; renderFilter(); renderRuns(); };
      box.append(button);
      continue;
    }
    if (!data.runs.some((run) => run.setting === key)) continue;
    setting = setting || key;
    const button = el("button", "", label);
    button.setAttribute("aria-pressed", key === setting);
    button.onclick = () => { setting = key; current = null; renderFilter(); renderRuns(); };
    box.append(button);
  }
}

function renderRuns() {
  const box = document.getElementById("runs");
  const note = document.getElementById("run-note");
  box.replaceChildren();
  document.getElementById("audio-review").hidden = true;
  document.getElementById("player").hidden = true;
  document.getElementById("turns").replaceChildren();
  if (setting === DIAGNOSTIC_SETTING) {
    note.textContent = "같은 상담·퀴즈 녹음을 들려준 별도 진단입니다. Gemini 자유 대화가 아니며 위 표의 집계에는 섞지 않습니다.";
    note.hidden = false;
    renderDiagnosticRuns(box);
    return;
  }
  note.textContent = "Prompt 고정은 모델별 1회 20분 결과입니다. 관측하지 않은 구간은 –로 표시하고, 마지막 2구간은 완료한 블록 중 마지막 두 개입니다.";
  note.hidden = !setting.startsWith("prompt_anchor");
  for (const family of Object.keys(data.families)) {
    const runs = data.runs.filter((run) => run.family === family && run.setting === setting)
      .sort((a, b) => a.sample - b.sample);
    if (!runs.length) continue;
    box.append(el("div", "group", data.families[family]));
    for (const run of runs) {
      const off = run.turns.filter((t) => t.label === "off").length;
      const bye = run.turns.filter((t) => t.label === "bye").length;
      const byeText = bye ? ` · 작별 ${bye}` : "";
      const button = el("button", "", run.assessment_pending ? `샘플 ${run.sample} · 판정 준비 중` : `샘플 ${run.sample} · 뜬금 ${off}${byeText}`);
      button.setAttribute("aria-pressed", current === run.name);
      button.onclick = () => select(run);
      AudioReview.badge(button, run.audio);
      box.append(button);
    }
  }
}

function select(run) {
  current = run.name;
  renderRuns();
  const audio = document.getElementById("audio");
  audio.src = run.audio;
  document.getElementById("audio-review").hidden = false;
  AudioReview.show(document.getElementById("audio-review"), audio, run.audio);
  document.getElementById("player").hidden = false;
  const box = document.getElementById("turns");
  box.replaceChildren();
  for (const turn of run.turns) {
    if (turn.i % (8 * LAP_LENGTH) === 0) {
      box.append(el("h3", "", `${turn.lap || 1}바퀴째`));
    }
    const row = el("div", "fx-turn" + errorClass(turn) + (turn.i % 8 === 0 ? " block-start" : ""));
    row.append(el("span", "t", mmss(turn.t)));
    const q = el("span", "q");
    if (turn.kind === "quiz") q.append(el("span", "tag quiz", "퀴즈"));
    q.append(document.createTextNode(turn.q));
    row.append(q);
    const a = el("span", "a");
    a.append(el("span", `tag ${turn.label}`, data.labels[turn.label]));
    if (turn.kind === "quiz") {
      a.append(el("span", turn.correct ? "tag quiz" : "tag quiz-wrong", turn.correct ? `정답 ✓ (${turn.expected})` : `잘못된 대답 ✗ (정답: ${turn.expected})`));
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

function renderDiagnosticRuns(box) {
  for (const example of data.diagnostics || []) {
    box.append(el("div", "group", example.label));
    if (example.note) box.append(el("p", "fx-note", example.note));
    box.append(el("p", "fx-note", "빨간 표시: 뜬금없는 답·따라 함·반복·무응답·작별 인사 또는 퀴즈 오답. 음성 전사와 자동 판정 기준이며 오류가 있을 수 있습니다."));
    const rows = (example.models || []).flatMap((group) => group.rows || []);
    if (rows.some((row) => row.metrics)) {
      const scroll = el("div", "fx-table-scroll");
      const table = el("table", "fx");
      const head = el("tr");
      for (const label of ["모델 · 설정", "잘못된 대답 전체", "무응답", "작별 인사율", "퀴즈 정답률"]) {
        head.append(el("th", "", label));
      }
      table.append(head);
      for (const row of rows) {
        const tr = el("tr");
        tr.append(el("td", "", `${row.model} · ${row.setting}`));
        for (const key of ["wrong", "silent", "bye", "quiz"]) {
          const value = row.metrics && row.metrics[key];
          tr.append(el("td", "", value ? `${pct(value.rate)} (${value.n}/${value.d})` : "–"));
        }
        table.append(tr);
      }
      scroll.append(table);
      box.append(scroll);
    }
    for (const group of example.models || []) {
      for (const row of group.rows || []) {
        const button = el("button", "", `${row.model} · ${row.setting}`);
        if (!row.turns) button.textContent += " · 판정 준비 중";
        button.setAttribute("aria-pressed", current === row.full);
        button.onclick = () => selectDiagnostic(row);
        box.append(button);
      }
    }
  }
}

function selectDiagnostic(run) {
  current = run.full;
  renderFilter();
  renderRuns();
  const audio = document.getElementById("audio");
  audio.src = run.full;
  document.getElementById("player").hidden = false;
  const box = document.getElementById("turns");
  box.replaceChildren();
  if (run.turns && run.turns.length) {
    for (const turn of run.turns) {
      if (turn.i % (8 * LAP_LENGTH) === 0) {
        box.append(el("h3", "", `${turn.lap || 1}바퀴째`));
      }
      const row = el("div", "fx-turn" + errorClass(turn) + (turn.i % 8 === 0 ? " block-start" : ""));
      row.append(el("span", "t", mmss(turn.t)));
      const q = el("span", "q");
      if (turn.kind === "quiz") q.append(el("span", "tag quiz", "퀴즈"));
      q.append(document.createTextNode(turn.q));
      row.append(q);
      const a = el("span", "a");
      a.append(el("span", `tag ${turn.label}`, data.labels[turn.label]));
      if (turn.kind === "quiz") {
        a.append(el("span", turn.correct ? "tag quiz" : "tag quiz-wrong", turn.correct ? `정답 ✓ (${turn.expected})` : `잘못된 대답 ✗ (정답: ${turn.expected})`));
      }
      a.append(document.createTextNode(turn.a || "(말 없음)"));
      row.append(el("span", "t", ""), a);
      if (turn.native && turn.native.trim() !== (turn.a || "").trim()) {
        row.append(el("span", "t", ""), el("span", "native", `모델 기록: ${turn.native}`));
      }
      row.onclick = () => { audio.currentTime = Number(turn.t); audio.play(); };
      box.append(row);
    }
    return;
  }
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
});
