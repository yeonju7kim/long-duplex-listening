/* Actual model-channel audio screening; all candidates are unreviewed. */
window.AudioReview = (() => {
  const labels = {clarity: '발음·명료도 저하 의심', voice: '음색 변화 의심', mismatch: '글·소리 불일치 의심'};
  let promise;
  const load = () => promise ||= fetch('audio_review.json', {cache: 'no-cache'}).then(r => {if (!r.ok) throw Error(r.status); return r.json();});
  const node = (tag, text, cls) => {const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e;};
  const stamp = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const jump = (audio, start, end, text) => {
    const b = node('button', text || `${stamp(start)}–${stamp(end)}`);
    b.type = 'button';
    b.onclick = () => {audio.currentTime = start; audio.play().catch(() => {});};
    return b;
  };
  async function show(box, audio, key) {
    box.dataset.audioKey = key;
    box.replaceChildren(node('h3', '음성 분석'), node('p', '분석 결과를 불러오는 중…'));
    try {
      const data = await load();
      if (box.dataset.audioKey !== key) return;
      const r = data.runs[key];
      box.replaceChildren(node('h3', '음성 분석'));
      box.append(node('p', `전체 ${data.completed}/${data.total}개 분석 완료 · 모델 음성(오른쪽 채널) 기준`, 'audio-review-note'));
      box.append(node('p', '자동 탐지한 청취 확인 후보입니다. 발음 오류나 화자 변화를 확정한 판정이 아니며, 후보가 없어도 문제가 없다는 뜻은 아닙니다. 시각을 눌러 직접 비교해 주세요.', 'audio-review-note'));
      if (!r) {box.append(node('p', '이 녹음은 분석 대기 중입니다.')); return;}
      const counts = Object.fromEntries(Object.keys(labels).map(k => [k, r.candidates.filter(c => c.kind === k).length]));
      box.append(node('p', Object.entries(labels).map(([k, v]) => `${v} ${k === "voice" && r.voice.reason ? "비교 보류" : k === "clarity" && r.clarity_baseline_confidence === null ? "비교 보류" : counts[k] + "구간"}`).join(' · '), 'audio-review-counts'));
      box.append(node('p', `분석한 녹음 ${stamp(r.duration_s)} · 에너지 기준 유음 구간 ${stamp(r.active_s)} · 비교 창 ${r.window_count}개`, 'audio-review-note'));
      box.append(node('p', `음색용 4초 음성 확보 ${stamp(r.voice.eligible_s || 0)} (${r.voice.eligible_clips}개 구간)`, 'audio-review-note'));
      if (r.coverage) box.append(node('p', `조건을 갖춘 유음 시간: 명료도 ${stamp(r.coverage.clarity_screen_s)} · 글·소리 ${stamp(r.coverage.mismatch_screen_s)} · 음색 ${stamp(r.coverage.voice_compared_s)}`, 'audio-review-note'));
      if (r.voice.reason) box.append(node('p', `음색 비교 보류: ${r.voice.reason === 'early voice baseline unstable' ? '초반 기준 목소리가 불안정함' : '기준 또는 연속 4초 음성이 부족함'}`, 'audio-review-note'));
      if (r.clarity_baseline_confidence === null) box.append(node('p', '발음·명료도 비교 보류: 초반 기준 음성이 부족함', 'audio-review-note'));
      if (!r.candidates.length) box.append(node('p', '현재 보수적인 자동 기준을 넘은 후보가 없습니다.'));
      for (const c of r.candidates) {
        const d = node('details', undefined, 'audio-review-candidate');
        const summary = node('summary');
        summary.append(node('span', labels[c.kind], 'audio-review-tag'), document.createTextNode(` ${stamp(c.start)}–${stamp(c.end)} · 청취 미확인`));
        d.append(summary, jump(audio, c.start, c.end));
        if (c.baseline) d.append(jump(audio, ...c.baseline, `초반 기준 ${stamp(c.baseline[0])} 듣기`));
        const e = c.evidence;
        if (c.kind === 'voice') d.append(node('p', `같은 녹음 초반과 음성 임베딩 거리 ${e.cosine_distance} (후보 기준 ${e.cutoff}), 연속 ${e.consecutive_clips}개 ${e.clip_s || 6}초 구간. 중간에 음성이 없는 틈이 포함될 수 있습니다. 말투·감정·발화 내용도 영향을 줄 수 있습니다.`));
        if (c.kind === 'clarity') d.append(node('p', `독립 전사 점수 ${e.ctc_confidence} (초반 ${e.early_baseline_confidence}), 두 전사의 단어 일치 ${Math.round(e.agreement_asrs * 100)}%. 인식기 오류나 언어 전환도 원인일 수 있어 발음 오류의 증명은 아닙니다.`));
        if (c.kind === 'mismatch') d.append(node('p', '같은 발화 구간의 두 전사는 서로 비슷하지만 모델 기록과 다릅니다. 기록 시각의 지연이나 경계 오류도 직접 확인해야 합니다.'));
        for (const [field, label] of [['native','모델 기록'],['whisper_exact','같은 구간 Whisper'],['ctc','독립 음성 전사']]) if (e[field]) d.append(node('p', `${label}: ${e[field]}`));
        box.append(d);
      }
      const a = node('a', '분석 방법과 한계'); a.href = 'audio_review_method.html'; box.append(a);
    } catch (error) {
      if (box.dataset.audioKey === key) box.replaceChildren(node('p', '음성 분석 결과를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.'));
    }
  }
  async function badge(button, key) {
    try {
      const data = await load(), r = data.runs[key];
      if (!r || !r.candidates.length || !button.isConnected) return;
      const kinds = [...new Set(r.candidates.map(c => c.kind))];
      const tag = node('span', ` · 음성 확인 ${r.candidates.length}`, 'audio-review-tag');
      tag.title = kinds.map(k => labels[k]).join(' · ');
      button.append(tag);
    } catch (_) { /* Main panel reports loading errors. */ }
  }
  return {show, badge};
})();
