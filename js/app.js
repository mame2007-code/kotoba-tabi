'use strict';
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const todayStr = (d = new Date()) => d.toLocaleDateString('sv');
const dayNum = (d = new Date()) => Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5);

// ---------- 状態 ----------
const KEY = 'kotoba-tabi-v1';
const S = Object.assign({ xp: 0, streak: 0, lastDay: '', srs: {}, lessons: {}, read: {}, voice: {}, kana: true, roman: true }, JSON.parse(localStorage.getItem(KEY) || '{}'));
S.read ||= {}; S.voice ||= {};
const save = () => { localStorage.setItem(KEY, JSON.stringify(S)); renderStats(); };
function addXP(n) {
  const t = todayStr(), y = todayStr(new Date(Date.now() - 864e5));
  if (S.lastDay !== t) { S.streak = S.lastDay === y ? S.streak + 1 : 1; S.lastDay = t; }
  S.xp += n; save();
}
function renderStats() {
  const alive = S.lastDay === todayStr() || S.lastDay === todayStr(new Date(Date.now() - 864e5));
  $('#st-streak').textContent = `🔥 ${alive ? S.streak : 0}日`;
  $('#st-xp').textContent = `⭐ ${S.xp} XP`;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 1800); }

// ---------- フレーズを平らに(言語ごとのデータ形式をそろえる) ----------
const TAGS = { all: ['全年齢', 'tg-all'], casual: ['カジュアル', 'tg-casual'], young: ['若者言葉', 'tg-young'], net: ['SNS略語', 'tg-net'] };
for (const [code, L] of Object.entries(LANGS)) {
  L.code = code; L.all = []; L.lessons ||= []; L.articles ||= []; L.real ||= [];
  for (const sc of L.scenes) sc.items = sc.items.map((a, i) => {
    const p = L.fmt === 'en'
      ? { text: a[0], roman: '', kana: a[1], ja: a[2], note: a[3] || '', tag: a[4] || 'all', ex: a[5] || '', speak: a[6] || '', star: false }
      : { text: a[0], roman: a[1], kana: a[2], ja: a[3], note: a[4] || '', star: !!a[5], tag: '', ex: '', speak: '' };
    Object.assign(p, { id: `${code}-${sc.id}-${i}`, scene: sc, L, gloss: window.GLOSS?.[code]?.[a[0]] || null });
    L.all.push(p); return p;
  });
  L.dialogs = window.DIALOGS?.[code] || [];
}
S.talk ||= {};
const flag = (L, sm) => `<span class="flag${sm ? ' sm' : ''}" lang="${L.tts}" style="background:${L.color}">${L.flag}</span>`;
const mainText = p => p.text.split(' / ')[0];
const spoken = p => p.speak || p.text.replace(/\s\/\s/g, '. ').replace(/💀/g, '');
const exSpoken = p => p.ex.replace(/ — /g, '. ');
const ttsLang = L => S.voice[L.code] || L.tts;

// ---------- 復習スケジュール(間隔反復) ----------
const INTERVAL = [0, 1, 3, 7, 14, 30]; // 正解を重ねるごとに次の復習まで空ける日数
const rec = p => { const r = S.srs[p.id]; return r == null ? null : typeof r === 'number' ? { b: r, due: dayNum() } : r; };
const box = p => rec(p)?.b || 0;
const mastered = list => list.filter(p => box(p) >= 3).length;
const dueList = list => list.filter(p => { const r = rec(p); return r && r.due <= dayNum(); });
function grade(p, ok) {
  const b = ok ? Math.min(box(p) + 1, 5) : 0;
  S.srs[p.id] = { b, due: dayNum() + (ok ? INTERVAL[b] : 0) };
}

// ---------- 音声合成 ----------
const TTS = {
  ok: 'speechSynthesis' in window, voices: [],
  init() { if (!this.ok) return; const load = () => { this.voices = speechSynthesis.getVoices(); }; load(); speechSynthesis.addEventListener('voiceschanged', load); },
  pick(lang) {
    const lo = lang.toLowerCase(), pre = lo.slice(0, 2);
    const vs = this.voices.filter(v => v.lang.replace('_', '-').toLowerCase().startsWith(pre));
    const score = v => (v.lang.replace('_', '-').toLowerCase() === lo ? 4 : 0) + (/natural|online|google|neural/i.test(v.name) ? 2 : 0);
    return vs.sort((a, b) => score(b) - score(a))[0] || null;
  },
  has(lang) { return !this.ok ? false : (this.voices.length === 0 ? true : !!this.pick(lang)); },
  speak(text, lang, rate = 1, pitch = 1) {
    return new Promise(res => {
      const cjk = /^(ja|zh|ko)/.test(lang);
      const est = 900 + text.length * (cjk ? 260 : 90) / rate;
      if (!this.ok) return setTimeout(res, est);
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang; u.rate = rate; u.pitch = pitch; const v = this.pick(lang); if (v) u.voice = v;
      let done = false; const fin = () => { if (!done) { done = true; clearTimeout(t); res(); } };
      const t = setTimeout(fin, est * 2.5 + 2000);
      u.onend = fin; u.onerror = fin;
      speechSynthesis.speak(u);
    });
  },
  stop() { if (this.ok) speechSynthesis.cancel(); },
};
TTS.init();
// iPhone などは最初のタップの中で一度しゃべらせないと、その後の自動読み上げが鳴らない
addEventListener('pointerdown', function unlock() {
  removeEventListener('pointerdown', unlock);
  if (TTS.ok && !speechSynthesis.speaking) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
});
const OS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'pc';
function voiceHelp(L) {
  if (OS === 'ios') return `iPhone の「設定 → アクセシビリティ → 読み上げコンテンツ → 声」で${L.name}の声をダウンロードしてください。`;
  if (OS === 'android') return `Android の「設定 → システム → 言語と入力 → 音声出力(テキスト読み上げ)」で Google の音声エンジンを選び、${L.name}の音声データを追加してください。Chrome で開くのがおすすめです。`;
  return `Microsoft Edge か Chrome で開くか、Windows の「設定 → 時刻と言語 → 音声」で${L.name}の音声を追加してください。`;
}
const speakIn = (L, text, slow) => { TTS.stop(); return TTS.speak(text, ttsLang(L), slow ? 0.62 : 0.95); };
const say = (p, slow) => speakIn(p.L, spoken(p), slow);

// ---------- 音声認識(発音チェック) ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function listen(lang) {
  return new Promise((res, rej) => {
    const r = new SR(); r.lang = lang; r.interimResults = false; r.maxAlternatives = 4;
    let got = [];
    r.onresult = e => { got = [...e.results[0]].map(a => a.transcript); };
    r.onerror = e => rej(e.error); r.onend = () => res(got);
    r.start();
  });
}
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').replace(/[’']/g, '').replace(/[^\p{L}\p{N}]/gu, '');
function similarity(a, b) {
  a = norm(a); b = norm(b); if (!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}

// ---------- 本物の動画 (YouGlish) ----------
const ygURL = (q, L, acc = 'all') => `https://youglish.com/pronounce/${encodeURIComponent(q)}/${L.yg}${L.accents ? '/' + acc : ''}`;
const ytURL = q => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
const trURL = (text, L) => `https://translate.google.com/?sl=${L.gt}&tl=ja&text=${encodeURIComponent(text)}&op=translate`;
const cleanQ = t => t.split(' / ')[0].replace(/[¡!¿?。!?…,.、💀]/g, '').trim();
let ygReady = null, ygN = 0;
function loadYG() {
  if (ygReady) return ygReady;
  ygReady = new Promise((res, rej) => {
    window.onYouglishAPIReady = () => res(window.YG);
    const s = document.createElement('script'); s.src = 'https://youglish.com/public/emb/widget.js'; s.async = true;
    s.onerror = () => rej(new Error('load')); document.head.appendChild(s);
    setTimeout(() => rej(new Error('timeout')), 9000);
  });
  ygReady.catch(() => { ygReady = null; });
  return ygReady;
}
// YouGlish は字幕を %uXXXX 形式で、一致した語を [[[ ]]] で囲んで返す
const decodeCap = s => { try { return unescape(s || ''); } catch { return s || ''; } };
const capPlain = raw => raw.replace(/\[\[\[|\]\]\]/g, '');
const capHTML = raw => esc(raw).replace(/\[\[\[/g, '<mark>').replace(/\]\]\]/g, '</mark>').replace(/<\/mark>(\s*)<mark>/g, '$1');
const MAX_SKIP = 15;
async function mountYG(host, q, L, acc = 'all') {
  const id = 'yg' + (++ygN);
  host.innerHTML = `<div class="yg-status muted">🎬 YouTube の実際の動画から「${esc(q)}」の場面を探しています…</div><div id="${id}"></div>
    <div class="yg-cap hidden"><div class="yg-label"></div><div class="yg-line" lang="${L.tts}"></div>
      <div class="yg-nav"><button class="btn ghost" data-n="previous">◀ 前</button><button class="btn ghost" data-n="replay">🔁 もう一度</button><button class="btn ghost" data-n="next">次 ▶</button>
      <a class="yg-tr" target="_blank" rel="noopener">🌐 この文を翻訳</a></div></div>`;
  const st = host.querySelector('.yg-status'), cap = host.querySelector('.yg-cap'), label = host.querySelector('.yg-label'), line = host.querySelector('.yg-line'), tr = host.querySelector('.yg-tr');
  try {
    const YG = await loadYG();
    if (!document.getElementById(id)) return;
    const nq = norm(q);
    let waiting = false, skips = 0, autoSkip = true, total = 0, found = false;
    const w = new YG.Widget(id, {
      // components: 16 = 速度ボタンのみ。YouGlish 標準の字幕(8)は一致していない語も光らせて紛らわしいので、下の独自字幕欄に置き換える
      width: Math.min(640, host.clientWidth || 640), components: 16, autoStart: 1,
      events: {
        onFetchDone: e => { found = true; total = e.totalResult || 0; st.textContent = total ? `🎬 ${total}件の動画で見つかりました` : '😢 見つかりませんでした。短い言い方で試すか、下のリンクから探してください'; },
        onVideoChange: () => { waiting = true; },
        onCaptionChange: e => {
          const raw = decodeCap(e.caption);
          if (!waiting || !raw.includes('[[[')) return;
          waiting = false;
          const plain = capPlain(raw), np = norm(plain), exact = np.includes(nq);
          // フレーズがそのままの並びで話されていない場面は飛ばす
          if (!exact && autoSkip && skips < MAX_SKIP) { skips++; st.textContent = `🔎 フレーズ通りに話している場面を探しています…(${skips}件スキップ)`; w.next(); return; }
          autoSkip = true;
          st.textContent = `🎬 ${total}件の動画で見つかりました${skips ? `(フレーズと並びが違う${skips}件を飛ばしました)` : ''}`;
          skips = 0;
          // 前後の余分な文字が少しだけなら「フレーズそのもの」(中韓日は1文字で意味が変わるので厳しめ)
          const whole = np.length - nq.length <= (/^(zh|ko|ja)/.test(L.tts) ? 1 : 3);
          label.innerHTML = !exact ? '<span class="badge tg-young">⚠ 単語が一部だけ一致した場面です。意味が違う可能性があります</span>'
            : whole ? '<span class="badge m">✅ フレーズそのものが使われています</span>'
            : '<span class="badge tg-all">📎 長い文の一部です。文全体の意味は翻訳で確認できます</span>';
          line.innerHTML = capHTML(raw);
          tr.href = trURL(plain, L);
          cap.classList.remove('hidden');
        },
      },
    });
    host.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
      const fn = b.dataset.n; if (typeof w[fn] !== 'function') return;
      if (fn !== 'replay') { waiting = true; autoSkip = fn === 'next'; skips = 0; }
      w[fn]();
    });
    w.fetch(q, L.yg, acc === 'all' ? undefined : acc);
    setTimeout(() => { if (!found) st.textContent = '⏳ 読み込みに時間がかかっています。表示されない場合は下のリンクから開いてください'; }, 8000);
  } catch {
    host.innerHTML = '<div class="notice">埋め込みプレイヤーを読み込めませんでした(オフライン、または広告ブロッカーの影響かも)。下のリンクから直接開けます。</div>';
  }
}
const SCENE_WORD = { es: 'serie escena', ru: 'сериал сцена', ko: '드라마 장면', zh: '电视剧 片段', en: 'scene' };
function realLinks(q, L, acc = 'all') {
  return `<div class="links">
    <a href="${ygURL(q, L, acc)}" target="_blank" rel="noopener">🎬 YouGlishで開く(実際の発話場面)</a>
    <a href="${ytURL(q + (L.code === 'en' ? ' meaning' : ''))}" target="_blank" rel="noopener">▶ YouTubeで検索</a>
    <a href="${ytURL(q + ' ' + SCENE_WORD[L.code])}" target="_blank" rel="noopener">📺 ドラマの場面を検索</a></div>`;
}
const YG_HELP = '<p class="muted" style="margin-top:12px">💡 YouGlish は YouTube の字幕からフレーズを探して、その瞬間だけを再生します。字幕は自動生成のことがあり、音とずれたり誤字があったりします。黄色い部分が覚えたフレーズです。<br><span style="font-size:.8em">動画は YouTube で再生されます:<a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube 利用規約</a> ・ <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google プライバシーポリシー</a></span></p>';
function openReal(p) {
  const L = p.L, q = cleanQ(p.text);
  openModal(`<h3 style="margin:0 0 2px" lang="${L.tts}">${esc(p.text)}</h3><div class="muted">${esc(p.ja)} — ネイティブが実際に使っている場面</div>
    <div class="yg-box" id="m-yg" style="margin-top:12px"></div>${realLinks(q, L)}${YG_HELP}`);
  mountYG($('#m-yg'), q, L);
}

// ---------- モーダル ----------
function openModal(html) { $('#modal-body').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); $('#modal-body').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('.modal-x')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

// ---------- ルーティング ----------
let cleanup = null;
function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  TTS.stop(); closeModal();
  const [, code, tab = 'phrases', arg] = location.hash.replace(/^#\/?/, '#/').split('/');
  const L = LANGS[code];
  document.body.style.setProperty('--c', L ? L.color : '#e8590c');
  if (!L) { home(); scrollTo(0, 0); return; }
  app.innerHTML = langHeader(L, tab) + '<div id="view"></div>';
  const vb = $('#voice-btn');
  if (vb) vb.onclick = () => {
    const i = L.voices.findIndex(([v]) => v === ttsLang(L)), [nv, nl] = L.voices[(i + 1) % L.voices.length];
    S.voice[L.code] = nv; save(); vb.textContent = '🔈 ' + nl; toast(`🔈 ${nl}に切り替えました`); speakIn(L, L.code === 'en' ? 'Hello! How are you?' : mainText(L.all[0]));
  };
  ({ phrases: viewPhrases, grammar: viewGrammar, lesson: viewLesson, quiz: viewQuiz, talk: viewTalk, real: viewReal }[tab] || viewPhrases)(L, $('#view'), arg);
  scrollTo(0, 0);
}
addEventListener('hashchange', route);

function langHeader(L, tab) {
  const t = (k, label) => `<a href="#/${L.code}/${k}" class="${tab === k || (k === 'grammar' && tab === 'lesson') ? 'on' : ''}">${label}</a>`;
  const due = dueList(L.all).length;
  const vName = L.voices ? (L.voices.find(([v]) => v === ttsLang(L)) || L.voices[0])[1] : '';
  return `<div class="lang-head">${flag(L)}<div style="flex:1"><h1>${L.name} <span class="muted" lang="${L.tts}">${L.native}</span></h1><div class="muted">${L.intro}</div></div>
    ${L.voices ? `<button id="voice-btn" class="acc-btn" title="読み上げ音声を切り替え">🔈 ${vName}</button>` : ''}</div>
  <nav class="tabs">${t('phrases', '💬 フレーズ')}${t('grammar', L.lessons.length ? '🎬 文法動画' : '📖 文法解説')}${t('quiz', `🎯 クイズ${due ? `<span class="dot">${due}</span>` : ''}`)}${L.dialogs.length ? t('talk', '🗣️ 会話練習') : ''}${t('real', '📺 本物の動画')}</nav>
  ${TTS.has(ttsLang(L)) ? '' : `<div class="notice">🔇 この端末に${L.name}の音声が見つかりません。${voiceHelp(L)}</div>`}`;
}
const badges = p => (p.star ? '<span class="badge">📺 ドラマ・動画で頻出</span>' : '') + (p.tag ? `<span class="badge ${TAGS[p.tag][1]}">${TAGS[p.tag][0]}</span>` : '');

// ---------- ホーム ----------
function home() {
  const day = Math.floor(Date.now() / 864e5);
  const Ls = Object.values(LANGS), dueAll = Ls.reduce((a, L) => a + dueList(L.all).length, 0);
  app.innerHTML = `<section class="hero"><h1>🌏 ことばの旅</h1><p>英語・ロシア語・スペイン語・韓国語・中国語の「本当に使う」日常フレーズを。</p></section>
  ${dueAll ? `<div class="card due-card"><b>🔁 今日の復習:${dueAll}件</b><div class="links" style="margin-top:6px">${Ls.filter(L => dueList(L.all).length).map(L => `<a href="#/${L.code}/quiz/review" style="--c:${L.color}">${flag(L, true)} ${L.name} ${dueList(L.all).length}件</a>`).join('')}</div><div class="muted" style="margin-top:4px">忘れかけた頃に復習すると記憶に残ります。正解するたびに次の復習が 1日→3日→1週間→2週間→1か月後 と延びます。</div></div>` : ''}
  <h2 class="sec">どの言語を旅する?</h2>
  <div class="grid">${Ls.map(L => {
    const m = mastered(L.all), ld = L.lessons.filter(l => S.lessons[l.id]).length + L.articles.filter(a => S.read[a.id]).length, lt = L.lessons.length + L.articles.length, due = dueList(L.all).length;
    return `<a class="card lang-card" href="#/${L.code}" style="--c:${L.color}">${flag(L)}<h3>${L.name}</h3><div class="native" lang="${L.tts}">${L.native}</div>
      <div class="bar"><i style="width:${m / L.all.length * 100}%"></i></div><div class="muted">習得 ${m}/${L.all.length} ・ ${L.lessons.length ? '動画' : '解説'} ${ld}/${lt}${due ? ` ・ <b style="color:${L.color}">復習${due}</b>` : ''}</div></a>`;
  }).join('')}</div>
  <h2 class="sec">☀️ 今日のフレーズ</h2>
  <div class="today">${Ls.map(L => {
    const p = L.all[(day * 7 + L.code.charCodeAt(0)) % L.all.length];
    return `<div class="card" style="--c:${L.color}"><div class="muted">${flag(L, true)} ${L.name}</div><div class="t" lang="${L.tts}">${esc(p.text)}</div><div style="color:${L.color};font-weight:600">${esc(p.kana)}</div><div>${esc(p.ja)}</div>
      <div style="margin-top:6px"><button class="ib" data-say="${p.id}" aria-label="再生">🔊</button></div></div>`;
  }).join('')}</div>
  <h2 class="sec">🧭 おすすめの進め方</h2>
  <div class="card"><ol style="margin:0;padding-left:1.3em">
    <li><b>🎬 文法動画</b>(各1〜2分)で最低限のしくみをつかむ(英語は📖読む解説)</li>
    <li><b>💬 フレーズ</b>を🔊で聞いて、🎤でまねして言ってみる。🧩で単語ごとの意味もチェック</li>
    <li><b>🎯 クイズ</b>で定着。翌日以降は「🔁 今日の復習」から</li>
    <li><b>🗣️ 会話練習</b>で、覚えたフレーズを実際のやりとりの中で使ってみる</li>
    <li><b>📺 本物の動画</b>で、ネイティブが実際に使う場面を見る</li></ol></div>`;
  const byId = Object.fromEntries(Ls.flatMap(L => L.all.map(p => [p.id, p])));
  app.querySelectorAll('[data-say]').forEach(b => b.onclick = () => say(byId[b.dataset.say]));
}

// ---------- フレーズ ----------
function viewPhrases(L, v, sceneId) {
  const sc = L.scenes.find(s => s.id === sceneId) || L.scenes[0], en = L.fmt === 'en';
  const kanaLabel = en ? (sc.id === 'net' ? '正式な形' : '聞こえ方(カナ)') : 'カタカナ';
  v.innerHTML = `<div class="chips">${L.scenes.map(s => `<a class="chip ${s === sc ? 'on' : ''}" href="#/${L.code}/phrases/${s.id}" style="text-decoration:none">${s.emoji} ${s.name}<small>${mastered(s.items)}/${s.items.length}</small></a>`).join('')}</div>
  <div class="toggles"><label><input type="checkbox" id="tg-k" ${S.kana ? 'checked' : ''}> ${kanaLabel}</label>${en ? '' : `<label><input type="checkbox" id="tg-r" ${S.roman ? 'checked' : ''}> ${L.code === 'zh' ? 'ピンイン' : 'ローマ字'}</label>`}
    <button class="btn" id="play-all" style="padding:5px 12px;font-size:.85rem">▶ 全部聞く</button>
    <a class="btn ghost" href="#/${L.code}/quiz/${sc.id}" style="padding:5px 12px;font-size:.85rem;text-decoration:none">🎯 この場面をクイズ</a></div>
  ${L.code === 'zh' ? '<div class="muted" style="margin:-6px 0 10px">※ カタカナは目安です。声調(音の上がり下がり)は🔊で確認しよう</div>' : ''}
  ${en ? `<div class="muted" style="margin:-6px 0 10px">ラベル:${['all', 'casual', 'young', 'net'].map(t => `<span class="badge ${TAGS[t][1]}">${TAGS[t][0]}</span>`).join(' ')} 「カジュアル」は友達・同僚向け、「若者言葉」は10〜20代中心のスラングです</div>` : ''}
  ${sc.id === 'young' ? '<div class="notice" style="background:var(--accent-soft);color:inherit">🔥 Z世代(だいたい1997〜2012年生まれ)が使うスラング。流行の移り変わりが速いので、まずは<b>聞いて意味が分かる</b>ことを目標に。使いすぎると無理している感じが出ます。📝で例文を聞けます。</div>' : ''}
  <div id="plist">${sc.items.map(phraseCard).join('')}</div>`;
  $('#tg-k').onchange = e => { S.kana = e.target.checked; save(); route(); };
  if ($('#tg-r')) $('#tg-r').onchange = e => { S.roman = e.target.checked; save(); route(); };
  let stopAll = false;
  $('#play-all').onclick = async () => {
    stopAll = false; TTS.stop();
    for (const p of sc.items) {
      if (stopAll) return;
      const el = document.getElementById(p.id); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.style.outline = `2px solid ${L.color}`;
      await TTS.speak(spoken(p), ttsLang(L), 0.9); await sleep(300); await TTS.speak(p.ja, 'ja-JP', 1.15); await sleep(500);
      el.style.outline = '';
    }
  };
  cleanup = () => { stopAll = true; };
  v.querySelectorAll('.phrase').forEach(el => {
    const p = L.all.find(x => x.id === el.id);
    el.querySelector('[data-a=play]').onclick = () => say(p);
    el.querySelector('[data-a=slow]').onclick = () => say(p, true);
    el.querySelector('[data-a=real]').onclick = () => openReal(p);
    const exb = el.querySelector('[data-a=ex]'); if (exb) exb.onclick = () => speakIn(L, exSpoken(p));
    if (p.gloss) {
      el.querySelector('[data-a=gloss]').onclick = () => toggleGloss(el, p);
      const t = el.querySelector('.t'); t.classList.add('tappable'); t.onclick = () => toggleGloss(el, p);
    }
    const mic = el.querySelector('[data-a=mic]');
    if (mic) mic.onclick = async () => {
      const out = el.querySelector('.mic-res'); TTS.stop();
      mic.classList.add('rec'); out.innerHTML = '🎙️ どうぞ話してください…';
      try {
        const alts = await listen(ttsLang(L));
        mic.classList.remove('rec');
        if (!alts.length) { out.innerHTML = '🤔 聞き取れませんでした。もう一度!'; return; }
        const target = mainText(p).replace(/💀/g, '');
        const best = Math.max(...alts.map(a => similarity(a, target)));
        const msg = best >= .85 ? '🎉 完璧!ネイティブに通じます' : best >= .55 ? '👍 おしい!もう少し' : '💪 🐢でお手本を聞いてもう一回';
        out.innerHTML = `${msg} <span class="muted">(${Math.round(best * 100)}点 / 聞き取り結果: <span lang="${L.tts}">${esc(alts[0])}</span>)</span>`;
        if (best >= .85) addXP(5);
      } catch (err) {
        mic.classList.remove('rec');
        out.innerHTML = err === 'not-allowed' ? '🔒 マイクの使用が許可されていません' : '⚠️ 音声認識を使えませんでした(' + esc(err) + ')';
      }
    };
  });
}
function phraseCard(p) {
  const L = p.L, b = box(p), showRoman = S.roman && p.roman && p.roman.toLowerCase() !== p.text.toLowerCase().replace(/[¡!¿?.,]/g, '');
  return `<div class="card phrase" id="${p.id}">
    <div><div class="t" lang="${L.tts}">${esc(p.text)}</div>
      ${S.kana && p.kana ? `<div class="k">${p.tag === 'net' ? '= ' : ''}${esc(p.kana)}</div>` : ''}${showRoman ? `<div class="r">${esc(p.roman)}</div>` : ''}
      <div class="ja">${esc(p.ja)}</div>${p.note ? `<div class="note">💡 ${esc(p.note)}</div>` : ''}
      ${p.ex ? `<div class="ex" lang="${L.tts}">📝 ${esc(p.ex)}</div>` : ''}</div>
    <div class="acts"><button class="ib" data-a="play" title="再生" aria-label="再生">🔊</button><button class="ib" data-a="slow" title="ゆっくり" aria-label="ゆっくり再生">🐢</button>
      ${p.gloss ? '<button class="ib" data-a="gloss" title="単語に分解" aria-label="単語に分解">🧩</button>' : ''}
      ${p.ex ? '<button class="ib" data-a="ex" title="例文を聞く" aria-label="例文を聞く">📝</button>' : ''}
      ${SR && p.tag !== 'net' ? '<button class="ib" data-a="mic" title="発音チェック" aria-label="発音チェック">🎤</button>' : ''}<button class="ib" data-a="real" title="本物の動画で聞く" aria-label="本物の動画で聞く">🎬</button></div>
    <div class="lvl">${badges(p)}${b >= 3 ? '<span class="badge m">✅ 習得</span>' : b ? `<span class="muted" style="font-size:.78rem">習熟 ${'●'.repeat(b)}${'○'.repeat(3 - b)}</span>` : ''}</div>
    <div class="gloss-box"></div><div class="mic-res"></div></div>`;
}
// 単語分解のタイル。タイルを押すとその単語だけ読み上げる
function glossHTML(p) {
  return `<div class="gloss">${p.gloss.map(([w, m, n], i) => `<button class="gt" data-gw="${i}"><b lang="${p.L.tts}">${esc(w)}</b><span>${esc(m)}</span>${n ? `<small>${esc(n)}</small>` : ''}</button>`).join('<span class="gplus">+</span>')}</div>`;
}
function bindGloss(box, p) {
  box.querySelectorAll('[data-gw]').forEach(b => b.onclick = () => speakIn(p.L, p.gloss[+b.dataset.gw][0], true));
}
function toggleGloss(el, p) {
  const box = el.querySelector('.gloss-box');
  if (box.innerHTML) { box.innerHTML = ''; return; }
  box.innerHTML = glossHTML(p); bindGloss(box, p);
}

// ---------- 文法(動画一覧 / 読む解説) ----------
function viewGrammar(L, v, id) {
  if (L.articles.length) return viewArticles(L, v, id);
  v.innerHTML = `<p class="muted">ナレーション付きのアニメーション動画です。1本1〜2分、▶を押すだけ。</p>
  <div class="lessons">${L.lessons.map((l, i) => `<a class="card lesson-card" href="#/${L.code}/lesson/${l.id}">
    <div class="thumb">${l.emoji}<span class="play">▶ 約${Math.round(l.mins * 60 / 10) * 10}秒</span>${S.lessons[l.id] ? '<span class="done">✓ 視聴済み</span>' : ''}</div>
    <div><b>第${i + 1}話 ${esc(l.title)}</b></div></a>`).join('')}</div>`;
}
function viewArticles(L, v, id) {
  const g = L.articles.find(x => x.id === id);
  if (!g) {
    v.innerHTML = `<p class="muted">文法はもう分かっている人向けに、「会話で実際どう使われるか」に絞った読み物です。例文は🔊で聞けます。</p>
    <div class="lessons">${L.articles.map((x, i) => `<a class="card lesson-card" href="#/${L.code}/grammar/${x.id}"><div style="display:flex;gap:10px;align-items:center"><span style="font-size:1.8rem">${x.emoji}</span><b>${i + 1}. ${esc(x.title)}</b>${S.read[x.id] ? '<span class="badge m">✓ 読了</span>' : ''}</div><div class="muted">${esc(x.lead)}</div></a>`).join('')}</div>`;
    return;
  }
  const i = L.articles.indexOf(g), next = L.articles[i + 1], prev = L.articles[i - 1];
  v.innerHTML = `<article class="card article"><div style="font-size:2.2rem">${g.emoji}</div><h2 style="margin:4px 0 6px">${esc(g.title)}</h2><p class="lead">${esc(g.lead)}</p>
    ${g.table ? `<table class="gtable"><tr>${g.table[0].map(h => `<th>${esc(h)}</th>`).join('')}</tr>${g.table.slice(1).map(r => `<tr>${r.map((c, k) => `<td ${k ? `lang="${L.tts}"` : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : ''}
    <ul class="points">${g.points.map(pt => `<li>${pt}</li>`).join('')}</ul>
    <h3 style="margin:18px 0 8px">🔊 例文</h3>
    ${g.ex.map(([t, ja, k], j) => `<div class="exrow"><button class="ib" data-g="${j}" aria-label="再生">🔊</button><div><div lang="${L.tts}" style="font-weight:700;font-size:1.1rem">${esc(t)}</div>${k ? `<div style="color:var(--c);font-weight:600">${esc(k)}</div>` : ''}<div class="muted">${esc(ja)}</div></div></div>`).join('')}
    <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">
      ${prev ? `<a class="btn ghost" style="text-decoration:none" href="#/${L.code}/grammar/${prev.id}">← ${esc(prev.title)}</a>` : ''}
      ${next ? `<a class="btn" style="text-decoration:none" href="#/${L.code}/grammar/${next.id}">次へ:${esc(next.title)} →</a>` : `<a class="btn" style="text-decoration:none" href="#/${L.code}/grammar">一覧へ</a>`}</div></article>`;
  v.querySelectorAll('[data-g]').forEach(b => b.onclick = () => speakIn(L, g.ex[+b.dataset.g][0].replace(/ — /g, '. ')));
  if (!S.read[g.id]) { S.read[g.id] = 1; addXP(10); }
}

// ---------- 文法動画 プレイヤー ----------
const TONES = [['mā', '妈', 'お母さん', 'M10 15 L90 15'], ['má', '麻', '麻', 'M10 55 L90 15'], ['mǎ', '马', '馬', 'M10 62 Q40 92 60 85 T90 40'], ['mà', '骂', '叱る', 'M10 15 L90 85']];
function sceneHTML(s, L) {
  const lg = `lang="${L.tts}"`;
  switch (s.t) {
    case 'title': return `<div class="s-title"><div class="em pop">${s.emoji}</div><h2 class="pop" style="--d:.2s">${esc(s.title)}</h2><p class="pop" style="--d:.45s">${esc(s.sub || '')}</p></div>`;
    case 'big': return `<div class="s-big">${s.emoji ? `<div class="em pop">${s.emoji}</div>` : ''}<div class="txt pop" style="--d:.15s" ${lg}>${esc(s.text)}</div><p class="pop" style="--d:.6s">${esc(s.sub || '')}</p></div>`;
    case 'tiles': { let d = 0; return `<div class="tile-rows">${s.rows.map(r => `<div class="tile-row">${r.map(([w, g, c]) => `<div class="tile tc-${c} pop" style="--d:${(d += .35)}s"><div class="w" ${lg}>${esc(w)}</div><div class="g">${esc(g)}</div></div>`).join('')}</div>`).join('')}</div>`; }
    case 'table': return `<div class="s-table"><table><tr>${s.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${s.rows.map((r, i) => `<tr class="pop" style="--d:${.2 + i * .3}s">${r.map((c, j) => `<td ${j ? lg : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
    case 'list': return `<div class="s-list">${s.items.map(([a, b], i) => `<div class="it pop" style="--d:${.15 + i * .2}s"><b ${lg}>${esc(a)}</b><span>${esc(b)}</span></div>`).join('')}</div>`;
    case 'hangul': return `<div class="s-hangul">${s.parts.map(([c, r], i) => `${i ? `<span class="pop" style="--d:${i * .5}s">+</span>` : ''}<div class="part pop" style="--d:${i * .5}s" lang="ko">${c}<small>${r}</small></div>`).join('')}<span class="pop" style="--d:1.6s">=</span><div class="part res pop" style="--d:1.9s" lang="ko">${s.result}<small>${esc(s.sub)}</small></div></div>`;
    case 'tones': return `<div class="s-tones"><svg viewBox="0 -12 400 135">${TONES.map(([py, , , d], i) => `<g transform="translate(${i * 100},0)"><rect x="5" y="5" width="90" height="90" rx="10" fill="#ffffff08"/><path d="${d}" class="${i === s.idx ? 'hl' : ''}"/><text x="50" y="112" class="${i === s.idx ? 'hl' : ''}">第${i + 1}声 ${py}</text></g>`).join('')}</svg>
      <div class="s-big"><div class="txt pop" style="--d:.4s" lang="zh-CN">${TONES[s.idx][1]} <span style="font-size:.5em">${TONES[s.idx][0]}</span></div><p class="pop" style="--d:.7s">${TONES[s.idx][2]}</p></div></div>`;
  }
  return '';
}
function viewLesson(L, v, id) {
  const idx = L.lessons.findIndex(l => l.id === id), les = L.lessons[idx];
  if (!les) return viewGrammar(L, v);
  const sc = les.scenes; let cur = 0, token = 0, playing = false, rate = 1, subsOn = true;
  v.innerHTML = `<h2 style="margin:0 0 10px">第${idx + 1}話 ${esc(les.title)}</h2>
  <div class="player"><div class="screen" id="scr"><div class="cap" id="cap"></div><div id="stage"></div><div class="subs" id="subs"></div></div>
    <div class="ctrls"><button id="b-prev" aria-label="前へ">⏮</button><button id="b-play" aria-label="再生">▶</button><button id="b-next" aria-label="次へ">⏭</button>
    <div class="prog" id="prog">${sc.map((_, i) => `<i data-i="${i}"></i>`).join('')}</div>
    <button class="spd" id="b-spd">1.0x</button><button id="b-sub" aria-label="字幕">💬</button></div></div>
  <div class="legend"><span><b style="background:var(--s)"></b>主語・主役</span><span><b style="background:var(--v)"></b>動詞</span><span><b style="background:var(--o)"></b>目的語・名詞</span><span><b style="background:var(--n)"></b>否定・助詞など</span></div>
  <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
    ${L.lessons[idx - 1] ? `<a class="btn ghost" style="text-decoration:none" href="#/${L.code}/lesson/${L.lessons[idx - 1].id}">← 前の話</a>` : ''}
    ${L.lessons[idx + 1] ? `<a class="btn" style="text-decoration:none" href="#/${L.code}/lesson/${L.lessons[idx + 1].id}">次の話 →</a>` : `<a class="btn" style="text-decoration:none" href="#/${L.code}/phrases">💬 フレーズへ</a>`}</div>`;
  const stage = $('#stage'), subs = $('#subs'), cap = $('#cap'), bPlay = $('#b-play');
  const show = i => {
    cur = i; const s = sc[i];
    cap.textContent = s.caption || ''; stage.innerHTML = sceneHTML(s, L); subs.innerHTML = '';
    v.querySelectorAll('#prog i').forEach((e, j) => e.className = j < i ? 'on' : j === i ? 'cur' : '');
  };
  const setSub = (txt, lg) => { subs.innerHTML = subsOn ? `<span ${lg === 'ja' ? '' : `lang="${L.tts}"`}>${esc(txt)}</span>` : ''; };
  async function play(from) {
    const my = ++token; playing = true; bPlay.textContent = '⏸';
    for (let i = from; i < sc.length; i++) {
      if (my !== token) return;
      show(i); await sleep(500);
      for (const [lg, txt] of sc[i].say || []) {
        if (my !== token) return;
        setSub(txt, lg);
        await TTS.speak(txt, lg === 'ja' ? 'ja-JP' : ttsLang(L), rate * (lg === 'ja' ? 1.12 : 0.85));
        await sleep(280);
      }
      await sleep(900);
    }
    if (my !== token) return;
    playing = false; bPlay.textContent = '↻';
    if (!S.lessons[les.id]) { S.lessons[les.id] = 1; addXP(20); toast('🎉 視聴完了!+20 XP'); }
    stage.innerHTML = `<div class="s-title"><div class="em pop">🎉</div><h2 class="pop" style="--d:.2s">おつかれさま!</h2><p class="pop" style="--d:.4s">${L.lessons[idx + 1] ? '次の話に進もう' : 'フレーズで実践してみよう'}</p></div>`;
    subs.innerHTML = ''; cap.textContent = '';
  }
  const stop = () => { token++; playing = false; TTS.stop(); bPlay.textContent = '▶'; };
  const jump = i => { stop(); i = Math.max(0, Math.min(sc.length - 1, i)); play(i); };
  bPlay.onclick = () => playing ? stop() : play(bPlay.textContent === '↻' ? 0 : cur);
  $('#b-prev').onclick = () => jump(cur - 1);
  $('#b-next').onclick = () => jump(cur + 1);
  $('#prog').onclick = e => { if (e.target.dataset.i) jump(+e.target.dataset.i); };
  $('#b-spd').onclick = e => { rate = rate === 1 ? 0.8 : rate === 0.8 ? 1.2 : 1; e.target.textContent = rate.toFixed(1) + 'x'; };
  $('#b-sub').onclick = e => { subsOn = !subsOn; e.target.style.opacity = subsOn ? 1 : .4; if (!subsOn) subs.innerHTML = ''; };
  cleanup = stop;
  show(0);
  stage.insertAdjacentHTML('beforeend', '<div class="muted pop" style="--d:.8s;text-align:center;color:#fff;margin-top:12px">▶ を押してスタート(音が出ます)</div>');
}

// ---------- クイズ ----------
function viewQuiz(L, v, sceneId) {
  const due = dueList(L.all).length, hasSlang = L.all.some(p => p.tag === 'young' || p.tag === 'net');
  v.innerHTML = `<p class="muted">正解するたびに次の復習が 1日→3日→1週間→2週間→1か月後 と延びます。3回連続正解で「習得」。</p>
  <div class="chips"><button class="chip" data-s="review">🔁 今日の復習 (${due})</button><button class="chip" data-s="all">🌈 全場面から</button>${hasSlang ? '<button class="chip" data-s="slang">🔥 若者言葉+SNS</button>' : ''}${L.scenes.map(s => `<button class="chip" data-s="${s.id}">${s.emoji} ${s.name}</button>`).join('')}</div><div id="qz"></div>`;
  v.querySelectorAll('[data-s]').forEach(b => b.onclick = () => startQuiz(L, b.dataset.s));
  startQuiz(L, sceneId || (due ? 'review' : 'all'));
}
function tokens(p) {
  const t = mainText(p).replace(/💀/g, '').trim();
  if (p.L.code === 'zh') return Array.from(t.replace(/[!?!?,。…]/g, ''));
  return t.split(/\s+/);
}
function startQuiz(L, sid) {
  document.querySelectorAll('[data-s]').forEach(b => b.classList.toggle('on', b.dataset.s === sid));
  const host = $('#qz');
  const pool = sid === 'review' ? dueList(L.all) : sid === 'all' ? L.all : sid === 'slang' ? L.all.filter(p => p.tag === 'young' || p.tag === 'net') : (L.scenes.find(s => s.id === sid) || L.scenes[0]).items;
  if (!pool.length) {
    host.innerHTML = `<div class="card result"><div style="font-size:3rem">🌤️</div><p>今日の復習はありません!<br>新しいフレーズを覚えるか、場面を選んでクイズしよう。</p><button class="btn" id="go-all">🌈 全場面からクイズ</button></div>`;
    $('#go-all').onclick = () => startQuiz(L, 'all'); return;
  }
  // 復習以外は、まだ覚えていない・苦手なフレーズほど出やすく
  const picked = [], cand = pool.slice();
  while (picked.length < Math.min(10, pool.length)) {
    const ws = cand.map(p => 5 - Math.min(box(p), 4)), sum = ws.reduce((a, b) => a + b, 0);
    let r = Math.random() * sum, k = 0; while ((r -= ws[k]) > 0) k++;
    picked.push(cand.splice(k, 1)[0]);
  }
  const qs = picked.map(p => {
    const types = ['listen', 'ja2t', 't2ja']; const n = tokens(p).length;
    if (n >= 3 && n <= 8 && p.tag !== 'net') types.push('order', 'order');
    if (p.ex) types.push('ex');
    return { p, type: types[Math.random() * types.length | 0] };
  });
  let i = 0, score = 0;
  const distract = (p, key) => {
    const others = L.all.filter(x => x !== p && x[key] !== p[key]);
    const near = shuffle(others.filter(x => x.tag === p.tag && x.scene === p.scene)), rest = shuffle(others.filter(x => !(x.tag === p.tag && x.scene === p.scene)));
    return shuffle([p, ...near.slice(0, 1).concat(rest).slice(0, 3)]);
  };
  const finish = () => {
    const pct = Math.round(score / qs.length * 100);
    host.innerHTML = `<div class="card result"><div style="font-size:3rem">${pct >= 80 ? '🏆' : pct >= 50 ? '👏' : '🌱'}</div><div class="score">${score} / ${qs.length}</div>
      <p>${pct >= 80 ? 'すばらしい!' : pct >= 50 ? 'いい調子!' : '何度も聞けば必ず覚えられる!'} +${score * 10} XP</p>
      <button class="btn" id="again">もう一度</button> <a class="btn ghost" style="text-decoration:none" href="#/${L.code}/phrases">💬 フレーズを復習</a></div>`;
    $('#again').onclick = () => startQuiz(L, sid);
  };
  const answer = (ok, q) => {
    const p = q.p;
    grade(p, ok);
    if (ok) { score++; addXP(10); } else save();
    const nb = box(p);
    const fb = document.createElement('div'); fb.className = 'fb ' + (ok ? 'ok' : 'ng');
    fb.innerHTML = `${ok ? '⭕ 正解!' : '❌ 正解は…'} <span lang="${L.tts}" style="font-size:1.15em">${esc(p.text)}</span>${p.kana && p.tag !== 'net' && L.fmt !== 'en' ? `(${esc(p.kana)})` : ''} = ${esc(p.ja)}
      <div class="muted" style="font-weight:400">${ok ? `次の復習:${INTERVAL[nb] ? INTERVAL[nb] + '日後' : '今日'}` : 'このフレーズは今日もう一度出ます'}${p.note ? ` ・ 💡 ${esc(p.note)}` : ''}</div>
      ${p.gloss && p.gloss.length > 1 ? glossHTML(p) : ''}
      <div style="margin-top:10px"><button class="ib" id="fb-play" style="display:inline-grid">🔊</button> <button class="btn" id="nx">${i + 1 < qs.length ? '次へ →' : '結果を見る'}</button></div>`;
    host.querySelector('.card').appendChild(fb);
    if (p.gloss) bindGloss(fb, p);
    say(p); $('#fb-play').onclick = () => say(p);
    $('#nx').onclick = () => { i++; i < qs.length ? ask() : finish(); };
    $('#nx').focus();
  };
  function ask() {
    const q = qs[i], p = q.p;
    const head = `<div class="qbar"><span class="muted">${i + 1}/${qs.length}</span><div class="bar"><i style="width:${i / qs.length * 100}%"></i></div><span class="muted">⭕ ${score}</span></div>`;
    if (q.type === 'order') {
      const tk = tokens(p), joiner = L.code === 'zh' ? '' : ' ', shuffled = shuffle(tk.map((t, k) => ({ t, k })));
      host.innerHTML = `<div class="card">${head}<div class="quiz-q"><div class="muted">並べ替えて文を作ろう</div><div class="big">${esc(p.ja)}</div></div>
        <div class="slots" id="slots"></div><div class="pool" id="pool">${shuffled.map(o => `<button class="word" lang="${L.tts}">${esc(o.t)}</button>`).join('')}</div>
        <div style="text-align:center;margin-top:14px"><button class="btn" id="chk" disabled>答え合わせ</button></div></div>`;
      const slots = $('#slots'), pool = $('#pool'), chk = $('#chk');
      host.querySelectorAll('.word').forEach(w => w.onclick = () => {
        if (chk.dataset.done) return;
        (w.parentNode === pool ? slots : pool).appendChild(w);
        chk.disabled = slots.children.length !== tk.length;
      });
      chk.onclick = () => { chk.dataset.done = 1; chk.disabled = true; answer([...slots.children].map(w => w.textContent).join(joiner) === tk.join(joiner), q); };
      return;
    }
    const isT = q.type === 'ja2t', opts = distract(p, isT ? 'text' : 'ja');
    const showKana = S.kana && L.fmt !== 'en';
    const prompt = {
      listen: `<div class="muted">音声を聞いて意味を選ぼう</div><button class="ib" id="lp" style="width:76px;height:76px;font-size:2rem;margin:8px auto">🔊</button>`,
      ja2t: `<div class="muted">${L.name}で何と言う?</div><div class="big">${esc(p.ja)}</div>`,
      t2ja: `<div class="muted">意味は?</div><div class="big" lang="${L.tts}">${esc(p.text)}</div>${showKana ? `<div style="color:var(--c);font-weight:600">${esc(p.kana)}</div>` : ''}`,
      ex: `<div class="muted">この文の <b lang="${L.tts}">${esc(mainText(p).replace(/[.!💀]/g, '').trim())}</b> の意味は?</div><div class="big" lang="${L.tts}" style="font-size:1.35rem">“${esc(p.ex)}”</div>`,
    }[q.type];
    host.innerHTML = `<div class="card">${head}<div class="quiz-q">${prompt}</div><div class="choices">${opts.map((o, k) =>
      `<button class="choice" data-k="${k}" ${isT ? `lang="${L.tts}"` : ''}>${esc(isT ? o.text : o.ja)}${isT && showKana ? `<div class="muted">${esc(o.kana)}</div>` : ''}</button>`).join('')}</div></div>`;
    if (q.type === 'listen' || q.type === 't2ja') { setTimeout(() => say(p), 250); const lp = $('#lp'); if (lp) lp.onclick = () => say(p); }
    if (q.type === 'ex') setTimeout(() => speakIn(L, exSpoken(p)), 250);
    host.querySelectorAll('.choice').forEach(b => b.onclick = () => {
      const ok = opts[+b.dataset.k] === p;
      host.querySelectorAll('.choice').forEach(c => { c.disabled = true; if (opts[+c.dataset.k] === p) c.classList.add('ok'); });
      if (!ok) b.classList.add('ng');
      answer(ok, q);
    });
  }
  ask();
}

// ---------- 会話練習(ロールプレイ) ----------
const correctOf = ln => ln[2].find(c => c[2]);
function viewTalk(L, v, id) {
  const d = L.dialogs.find(x => x.id === id);
  if (!d) {
    v.innerHTML = `<p class="muted">相手のセリフを聞いて、自分の返事を選ぶか🎤で言ってみよう。返事には「💬 フレーズ」で習った表現が出てきます(🆕は新しい表現)。</p>
    <div class="lessons">${L.dialogs.map(x => {
      const n = x.lines.filter(l => l[0] === 'me').length, best = S.talk[x.id];
      return `<a class="card lesson-card" href="#/${L.code}/talk/${x.id}"><div style="display:flex;gap:10px;align-items:center"><span style="font-size:2rem">${x.emoji}</span><b>${esc(x.title)}</b>${best != null ? `<span class="badge ${best === n ? 'm' : ''}">${best === n ? '✅ 全問一発正解' : `ベスト ${best}/${n}`}</span>` : ''}</div><div class="muted">${esc(x.setting)}</div><div class="muted">あなたの返事 ${n}回</div></a>`;
    }).join('')}</div>`;
    return;
  }
  const total = d.lines.filter(l => l[0] === 'me').length;
  let idx = 0, firstTry = 0, tries = 0, dead = false;
  v.innerHTML = `<div class="talk-head"><a href="#/${L.code}/talk" class="muted">← 会話の一覧</a><h2 style="margin:6px 0 2px">${d.emoji} ${esc(d.title)}</h2><p class="muted" style="margin:0 0 8px">${esc(d.setting)}</p>
    <div class="toggles"><label><input type="checkbox" id="tk-text" checked> 相手のセリフを文字で表示</label><label><input type="checkbox" id="tk-ja" checked> 日本語訳</label></div></div>
    <div class="chat" id="chat"></div><div id="turn"></div>`;
  const chat = $('#chat'), turn = $('#turn');
  const showText = () => $('#tk-text').checked, showJa = () => $('#tk-ja').checked;
  $('#tk-text').onchange = () => chat.classList.toggle('hide-them', !showText());
  $('#tk-ja').onchange = () => chat.classList.toggle('hide-ja', !showJa());
  cleanup = () => { dead = true; TTS.stop(); };
  const speakLine = (who, text) => TTS.speak(text, ttsLang(L), 0.9, who === 'me' ? 1.25 : 0.9);
  function addBubble(who, text, ja) {
    const b = document.createElement('div'); b.className = 'bubble ' + who;
    b.innerHTML = `<div class="who">${who === 'me' ? '🙂 あなた' : '🧑 相手'}</div><div class="bt" lang="${L.tts}">${esc(text)}</div><div class="bj">${esc(ja)}</div><button class="ib sm" aria-label="もう一度聞く">🔊</button>`;
    b.querySelector('button').onclick = () => { TTS.stop(); speakLine(who, text); };
    b.querySelector('.bt').onclick = () => b.classList.add('reveal');
    chat.appendChild(b); b.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }
  async function step() {
    if (dead) return;
    if (idx >= d.lines.length) return finish();
    const ln = d.lines[idx];
    if (ln[0] === 'them') {
      addBubble('them', ln[1], ln[2]); turn.innerHTML = '<div class="muted" style="text-align:center">🔊 相手が話しています…</div>';
      await speakLine('them', ln[1]); if (dead) return;
      idx++; await sleep(350); return step();
    }
    ask(ln);
  }
  function ask(ln) {
    const opts = shuffle(ln[2]);
    turn.innerHTML = `<div class="card turn-card"><div class="intent">💭 ${esc(ln[1])}</div>
      <div class="choices">${opts.map((c, k) => `<div class="tchoice"><button class="choice" data-k="${k}" lang="${L.tts}">${esc(c[0])}<div class="muted cj hidden">${esc(c[1])}</div></button><button class="ib sm" data-say="${k}" aria-label="聞く">🔊</button></div>`).join('')}</div>
      <div class="turn-tools">${SR ? '<button class="btn ghost" id="tk-mic">🎤 声で答える</button>' : ''}<button class="btn ghost" id="tk-hint">💡 選択肢の意味を見る</button></div><div id="tk-fb"></div></div>`;
    const fb = $('#tk-fb');
    turn.querySelectorAll('[data-say]').forEach(b => b.onclick = () => { TTS.stop(); speakLine('me', opts[+b.dataset.say][0]); });
    $('#tk-hint').onclick = () => turn.querySelectorAll('.cj').forEach(e => e.classList.remove('hidden'));
    const pick = async (k, viaMic) => {
      const c = opts[k], btn = turn.querySelector(`[data-k="${k}"]`);
      if (!c[2]) {
        tries++; btn.classList.add('ng'); btn.disabled = true;
        fb.innerHTML = `<div class="fb ng">❌ ${viaMic ? '(🎤 そう聞こえました)' : ''}「${esc(c[1])}」— ${esc(c[3] || '場面に合っていません')}。もう一度選んでみよう</div>`;
        return;
      }
      if (tries === 0) firstTry++;
      tries = 0; turn.innerHTML = '';
      addBubble('me', c[0], c[1]);
      if (viaMic) toast('🎤 ばっちり通じました!');
      await speakLine('me', c[0]); if (dead) return;
      idx++; await sleep(300); step();
    };
    turn.querySelectorAll('.choice').forEach(b => b.onclick = () => pick(+b.dataset.k));
    const mic = $('#tk-mic');
    if (mic) mic.onclick = async () => {
      TTS.stop(); mic.classList.add('rec'); mic.textContent = '🎙️ どうぞ…';
      try {
        const alts = await listen(ttsLang(L));
        mic.classList.remove('rec'); mic.textContent = '🎤 声で答える';
        if (!alts.length) { fb.innerHTML = '<div class="fb ng">🤔 聞き取れませんでした。もう一度!</div>'; return; }
        let best = -1, bk = 0;
        opts.forEach((c, k) => alts.forEach(a => { const s = similarity(a, c[0]); if (s > best) { best = s; bk = k; } }));
        if (best < 0.55) { fb.innerHTML = `<div class="fb ng">🤔 どの選択肢か判断できませんでした(聞き取り:<span lang="${L.tts}">${esc(alts[0])}</span>)。🔊でお手本を聞いてもう一度</div>`; return; }
        pick(bk, true);
      } catch (err) {
        mic.classList.remove('rec'); mic.textContent = '🎤 声で答える';
        fb.innerHTML = `<div class="fb ng">${err === 'not-allowed' ? '🔒 マイクの使用が許可されていません' : '⚠️ 音声認識を使えませんでした(' + esc(err) + ')'}</div>`;
      }
    };
  }
  function finish() {
    const prev = S.talk[d.id];
    S.talk[d.id] = Math.max(prev ?? 0, firstTry);
    addXP(10 + firstTry * 5);
    const i = L.dialogs.indexOf(d), next = L.dialogs[i + 1];
    turn.innerHTML = `<div class="card result"><div style="font-size:2.6rem">${firstTry === total ? '🏆' : '👏'}</div><div class="score">${firstTry} / ${total}</div><p>一発で正解した返事の数 ・ +${10 + firstTry * 5} XP</p>
      <button class="btn" id="tk-replay">🔁 会話を通して聞く</button> <button class="btn ghost" id="tk-again">もう一度挑戦</button>
      ${next ? `<a class="btn ghost" style="text-decoration:none" href="#/${L.code}/talk/${next.id}">次の会話 →</a>` : ''}</div>`;
    $('#tk-again').onclick = () => route();
    $('#tk-replay').onclick = async () => {
      TTS.stop();
      const bubbles = chat.querySelectorAll('.bubble');
      for (const b of bubbles) {
        if (dead) return;
        b.classList.add('playing'); b.scrollIntoView({ block: 'center', behavior: 'smooth' });
        await speakLine(b.classList.contains('me') ? 'me' : 'them', b.querySelector('.bt').textContent);
        b.classList.remove('playing'); await sleep(250);
      }
    };
  }
  step();
}

// ---------- 本物の動画 ----------
function viewReal(L, v) {
  const ex = L.all.filter(p => p.star || p.tag === 'young').slice(0, 8);
  let acc = 'all';
  v.innerHTML = `<div class="card"><h3 style="margin-top:0">🎬 ネイティブが実際に使っている場面を見る</h3>
    <p class="muted" style="margin-top:0">YouTube 上の実際の動画(ニュース・Vlog・インタビュー・番組など)から、そのフレーズが話されている瞬間だけを切り出して再生します(YouGlish)。フレーズと並びが違う場面は自動で飛ばします。</p>
    <form class="search" id="sf"><input id="sq" lang="${L.tts}" value="${esc(cleanQ(ex[0].text))}" aria-label="検索フレーズ"><button class="btn">探す</button></form>
    ${L.accents ? `<div class="chips">${Object.entries(L.accents).map(([k, l]) => `<button class="chip ${k === acc ? 'on' : ''}" data-acc="${k}">${l}</button>`).join('')}</div>` : ''}
    <div class="chips">${ex.map(p => `<button class="chip" data-q="${esc(cleanQ(p.text))}" lang="${L.tts}">${esc(cleanQ(p.text))}</button>`).join('')}</div>
    <div class="yg-box" id="yg"><div class="muted">上のフレーズを選ぶか「探す」を押すと、実際の動画の該当シーンが再生されます。</div></div><div id="rl"></div>${YG_HELP}</div>
  <h2 class="sec">📺 ${L.code === 'en' ? 'おすすめ' : '初心者におすすめ'}の番組・チャンネル</h2>
  ${L.real.map(([name, q, desc]) => `<a class="card ch" href="${ytURL(q)}" target="_blank" rel="noopener"><span class="ico">▶️</span><div><h4>${esc(name)}</h4><p class="muted">${esc(desc)}</p></div></a>`).join('')}
  <div class="card" style="margin-top:14px"><b>💡 動画で学ぶコツ</b><ul style="margin:6px 0 0;padding-left:1.2em" class="muted">
    <li>最初は日本語字幕で内容を楽しみ、2回目に${L.name}字幕で「知っているフレーズ」を探す</li>
    <li>YouTube の ⚙ → 再生速度 0.75 にすると聞き取りやすい</li>
    <li>ブラウザ拡張「Language Reactor」を使うと YouTube / Netflix で2言語字幕を同時表示できる</li>
    ${L.code === 'en' ? '<li>若者言葉は TikTok・YouTube Shorts・配信者の動画でよく聞ける。Friends など古いドラマには最近のスラングは出てこない</li>' : '<li>このアプリの「📺 ドラマ・動画で頻出」マークのフレーズは、実際に本当によく聞きます</li>'}</ul></div>`;
  const run = q => { $('#sq').value = q; $('#rl').innerHTML = realLinks(q, L, acc); mountYG($('#yg'), q, L, acc); };
  $('#sf').onsubmit = e => { e.preventDefault(); const q = $('#sq').value.trim(); if (q) run(q); };
  v.querySelectorAll('[data-q]').forEach(b => b.onclick = () => run(b.dataset.q));
  v.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => { acc = b.dataset.acc; v.querySelectorAll('[data-acc]').forEach(x => x.classList.toggle('on', x === b)); run($('#sq').value.trim() || cleanQ(ex[0].text)); });
  $('#rl').innerHTML = realLinks(cleanQ(ex[0].text), L);
}

renderStats();
route();
