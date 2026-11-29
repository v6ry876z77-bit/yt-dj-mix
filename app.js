'use strict';
/* YT DJ Mix — YouTube 2デッキ + Web MIDI コントローラー */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const STORE_KEY = 'ytdj.v1';
const APP_VERSION = '2026-11-29h';
const NCUES = 8;
const DECK_NAMES = ['A', 'B'];

/* ---------- 操作対象（割り当て先）の定義 ---------- */
const TARGETS = [];
const TMAP = {};
function addT(id, label, kind, how) { const t = { id, label, kind, how }; TARGETS.push(t); TMAP[id] = t; }
const HOW = {
  button: 'ボタン（パッド）を1回押してください',
  abs: 'フェーダー／つまみを端から端まで動かしてください',
  rel: 'ゆっくり回してください',
};
addT('shift', 'SHIFT ボタン', 'button');
addT('xfader', 'クロスフェーダー', 'abs');
for (const d of DECK_NAMES) {
  addT(`${d}.play`, `デッキ${d} 再生／一時停止`, 'button');
  addT(`${d}.cue`, `デッキ${d} CUE`, 'button');
  addT(`${d}.cueSet`, `デッキ${d} SET（今の位置を CUE にする）`, 'button');
  addT(`${d}.cueJump`, `デッキ${d} ↶（CUE へ戻って再生を続ける）`, 'button');
  addT(`${d}.volume`, `デッキ${d} 音量フェーダー`, 'abs');
  addT(`${d}.pitch`, `デッキ${d} ピッチ（テンポ）フェーダー`, 'abs');
  addT(`${d}.jog`, `デッキ${d} ジョグホイール`, 'rel', 'ジョグの天面をゆっくり回してください（2回目は側面。同じ信号なら自動で先へ進みます）');
  addT(`${d}.jogFast`, `デッキ${d} ジョグ（SHIFT を押しながら回したとき）`, 'rel', 'SHIFT を押したままジョグを回してください（ふだんと同じ信号なら、この項目はスキップで構いません）');
  for (let i = 1; i <= NCUES; i++) addT(`${d}.hc${i}`, `デッキ${d} パッド${i}（ホットキュー）`, 'button');
  // SHIFT 中にパッドが別の信号を送る機種向け（SHIFT＋パッドでホットキューを消す）。かんたん割り当てには含めない
  for (let i = 1; i <= NCUES; i++) addT(`${d}.hcDel${i}`, `デッキ${d} パッド${i} 削除（SHIFT＋パッド）`, 'button', 'SHIFT を押したままパッドを押してください');
  addT(`${d}.loopIn`, `デッキ${d} ループ IN`, 'button');
  addT(`${d}.loopOut`, `デッキ${d} ループ OUT／解除`, 'button');
  addT(`${d}.back`, `デッキ${d} 10秒戻る`, 'button');
  addT(`${d}.fwd`, `デッキ${d} 10秒進む`, 'button');
  addT(`${d}.back3`, `デッキ${d} 3秒戻る`, 'button');
  addT(`${d}.fwd3`, `デッキ${d} 3秒進む`, 'button');
  addT(`${d}.load`, `デッキ${d} LOAD（履歴で選んだ曲を読み込む）`, 'button');
}
addT('browse', 'ブラウズつまみ（履歴の選択）', 'rel', 'ブラウズつまみを回してください');

/* ---------- 保存状態 ---------- */
const defaults = () => ({
  map: {},               // "c:0:48" -> {t:"A.jog", rel:"twos"|"offset"}
  settings: { pitchRange: 0.5, pitchInvert: false, jogSens: 0.02, jogFastMul: 10, led: true, ytKey: '', bMode: 'hide', cc: { A: true, B: true }, ccSize: 3 },
  decks: {},             // A: {videoId,title,cue,hc,pos}
  hist: [],              // [{id,title}]
  xf: 0.5, vol: { A: 1, B: 1 },
  channels: [],          // お気に入りチャンネル [{id:'UC…', name, seen: 最後に見た最新動画ID}]
  cloudLinks: [],        // クラウドへのリンク [{name, url}]
  hwKeys: {},            // 割り当て図で「操作して覚える」をした部品の信号 { 部品/行: 'n:1:6' }
  cues: {},              // 曲ごとのホットキュー等 { 動画ID または file:名前:大きさ: {cue, hc:[8], li, lo, t} }
});
let S = defaults();
try {
  const raw = localStorage.getItem(STORE_KEY);
  if (raw) { const o = JSON.parse(raw); S = Object.assign(defaults(), o); S.settings = Object.assign(defaults().settings, o.settings || {}); S.settings.cc = Object.assign({ A: false, B: false }, S.settings.cc);
    if (o.settings && o.settings.bNormal) S.settings.bMode = 'normal'; delete S.settings.bNormal;
    if (S.settings.bMode === 'mini') S.settings.bMode = 'hide'; } // 「小さく」は廃止
} catch (e) { /* 保存領域が使えなくても動作は続ける */ }
// 起動時は字幕をオンにする（途中でオフにしても、次に開いたときはまたオン）
S.settings.cc = { A: true, B: true };
delete S.settings.smallVideo; // 廃止した「動画: 大／小」の設定を消す
// ユーザーに頼まれたお気に入りチャンネルを一度だけ登録しておく（消したあとに勝手に戻らないよう印を残す）
// クラウドへのリンクは最初に一度だけ iCloud Drive と Google ドライブを入れておく（消したら戻さない）
if (!S.seedCl1) {
  S.cloudLinks = (S.cloudLinks || []).concat([
    { name: 'iCloud Drive', url: 'https://www.icloud.com/iclouddrive/' },
    { name: 'Google ドライブ', url: 'https://drive.google.com/' },
  ]);
  S.seedCl1 = 1;
}
if (!S.seedCh1) {
  for (const id of ['UC8-Th83bH_thdKZDJCrn88g', 'UCa6vGFO9ty8v5KZJXQxdhaw'])
    if (!S.channels.some(c => c.id === id)) S.channels.push({ id, name: '', seen: '' });
  S.seedCh1 = 1;
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    for (const d of decks) { S.decks[d.name] = d.serialize(); d.storeCues(); }
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { }
  }, 300);
}

/* ---------- 共通 ---------- */
function toast(msg, ms = 2500) {
  const t = $('#toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.tm); toast.tm = setTimeout(() => t.style.display = 'none', ms);
}
function fmt(sec) {
  sec = Math.max(0, sec || 0);
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
function parseYouTubeId(s) {
  if (!s) return null;
  s = String(s).trim();
  const pats = [
    /youtu\.be\/([\w-]{11})/, /[?&]v=([\w-]{11})/, /\/shorts\/([\w-]{11})/,
    /\/embed\/([\w-]{11})/, /\/live\/([\w-]{11})/, /\/v\/([\w-]{11})/,
  ];
  for (const p of pats) { const m = s.match(p); if (m) return m[1]; }
  if (/^[\w-]{11}$/.test(s)) return s;
  return null;
}
let shiftHeld = false;
const hasTouched = () => (navigator.userActivation ? navigator.userActivation.hasBeenActive : touchedOnce);
let touchedOnce = false;
function needTouchHint() {
  if (hasTouched()) return false;
  $('#tapHint').hidden = false;
  toast('先に画面のどこかを1回タップしてください（ブラウザの決まりで、最初の再生には画面へのタッチが必要です）', 4000);
  return true;
}

/* ---------- デッキ ---------- */
/* ---------- 動画ファイル用プレーヤー ----------
   YouTube プレーヤーと同じ命令（playVideo / seekTo など）で <video> を動かす。
   デッキは this.player をこれに差し替えるだけで、CUE・パッド・ループ・一時停止などがそのまま使える。
   状態の番号は YouTube と同じ（-1 未開始, 0 終了, 1 再生中, 2 停止, 3 読み込み中, 5 頭出し済み）。 */
class FilePlayer {
  constructor(deck, video) {
    this.deck = deck; this.v = video; this.state = -1; this.name = ''; this.url = null;
    const emit = s => { if (this.state === s) return; this.state = s; if (deck.player === this) deck.onState(s); };
    video.addEventListener('loadedmetadata', () => emit(5));
    video.addEventListener('playing', () => emit(1));
    video.addEventListener('waiting', () => emit(3));
    video.addEventListener('pause', () => emit(2));
    video.addEventListener('ended', () => emit(0));
    video.addEventListener('ratechange', () => { if (deck.player === this) deck.rateActual = video.playbackRate; });
    video.addEventListener('error', () => {
      if (deck.player === this && this.url) toast(`デッキ${deck.name}: この動画ファイルは再生できません（形式に対応していない可能性があります）`, 4000);
    });
  }
  open(file) {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(file); this.name = file.name; this.state = -1;
    this.v.src = this.url; this.v.load();
  }
  stop() {
    this.v.pause();
    if (this.url) { URL.revokeObjectURL(this.url); this.url = null; }
    this.v.removeAttribute('src'); this.v.load(); this.state = -1;
  }
  playVideo() { const p = this.v.play(); if (p) p.catch(() => { }); }
  pauseVideo() { this.v.pause(); }
  seekTo(t) { if (isFinite(t)) this.v.currentTime = Math.max(0, t); }
  getCurrentTime() { return this.v.currentTime || 0; }
  getDuration() { return isFinite(this.v.duration) ? this.v.duration : 0; }
  getPlayerState() { return this.state; }
  setVolume(v) { this.v.volume = Math.max(0, Math.min(1, v / 100)); }
  getVolume() { return Math.round(this.v.volume * 100); }
  mute() { this.v.muted = true; }
  unMute() { this.v.muted = false; }
  isMuted() { return this.v.muted; }
  setPlaybackRate(r) { this.v.playbackRate = r; } // 動画ファイルはテンポを細かく変えられる
  getPlaybackRate() { return this.v.playbackRate; }
  getVideoData() { return { title: this.name }; }
  // 字幕などは動画ファイルには無いので何もしない
  loadModule() { } unloadModule() { } getOption() { return null; } setOption() { }
  cueVideoById() { } loadVideoById() { }
}

class Deck {
  constructor(name) {
    this.name = name;
    this.el = $(`.deck[data-deck=${name}]`);
    this.player = null; this.ready = false;
    this.videoId = ''; this.title = '';
    this.cue = 0; this.hc = Array(NCUES).fill(null);
    this.loop = { in: null, out: null, on: false };
    this.vol = S.vol[name] ?? 1;
    this.pitch = 0; this.wantRate = 1; this.appliedRate = null; this.rateActual = 1; this.lastRateSet = 0;
    this.state = -1; this.dur = 0;
    this.lastRaw = -1; this.base = 0; this.stamp = 0;
    this.jogAcc = 0; this.lastJog = 0;
    this.cuePreview = false; this.playLatch = false;
    this.lastVolSent = -1; this.lastMuteCheck = 0;
    // 一時停止は「その位置で映像を止める」方式（本当の一時停止だとロゴや「その他の動画」が出て字幕が隠れるため）
    this.softPaused = false; this.softT = 0;
    this.lastChromeAt = 0; // lastChromeAt: YouTube のバーが最後に出た時刻（再生開始・シーク）
    const saved = S.decks[name];
    if (saved) {
      this.videoId = saved.videoId || ''; this.title = saved.title || '';
      this.cue = saved.cue || 0; this.hc = (saved.hc || []).concat(Array(NCUES).fill(null)).slice(0, NCUES);
      this.restorePos = saved.pos || 0;
    }
    this.buildUI();
    this.fp = new FilePlayer(this, this.ui.fvid); this.isFile = false;
  }
  serialize() {
    if (this.isFile) return { videoId: '', title: '', cue: 0, hc: [], pos: 0 }; // 動画ファイルは次回開いたときには使えないので保存しない
    return { videoId: this.videoId, title: this.title, cue: this.cue, hc: this.hc, pos: this.videoId ? this.now() : 0 };
  }
  buildUI() {
    const n = this.name;
    this.el.innerHTML = `
      <div class="vidrow">
        <div class="pitch"><span>テンポ</span><input type="range" class="pit" min="-1000" max="1000" value="0"><span class="pv">0.0%</span></div>
        <div class="vid"><div id="player${n}"></div><video class="fvid" playsinline preload="auto"></video><div class="shield"></div></div>
      </div>
      <div class="bar"><div class="loopz"></div><div class="fill"></div><div class="marks"></div><div class="ph"></div></div>
      <div class="time"><span><span class="cur">0:00</span> / <span class="dur">0:00</span></span><span class="remain"></span><span class="snd"></span></div>
      <div class="row transport">
        <button data-a="cue">CUE</button><button data-a="cueSet">SET</button><button data-a="cueJump">↶</button><button data-a="play">▶ / ❚❚</button>
        <button data-a="back">−10秒</button><button data-a="back3">−3秒</button><button data-a="fwd3">+3秒</button><button data-a="fwd">+10秒</button>
      </div>
      <div class="pads">${Array.from({ length: NCUES }, (_, i) => `<button data-hc="${i}">${i + 1}</button>`).join('')}</div>
      <div class="lc">
      <div class="row cc"><button data-a="cc">字幕</button><button data-a="ccMinus">字幕 小さく</button><button data-a="ccPlus">字幕 大きく</button></div></div>
      <div class="hint">パッド: 空なら登録／登録済みなら飛ぶ。長押し（またはSHIFT+パッド）で消去。</div>`;
    this.ui = {
      bar: $('.bar', this.el), fill: $('.fill', this.el), ph: $('.ph', this.el),
      marks: $('.marks', this.el), loopz: $('.loopz', this.el), cur: $('.cur', this.el), dur: $('.dur', this.el),
      remain: $('.remain', this.el), snd: $('.snd', this.el), pit: $('.pit', this.el), pv: $('.pv', this.el),
      play: $('[data-a=play]', this.el), cue: $('[data-a=cue]', this.el),
      pads: $$('[data-hc]', this.el), vid: $('.vid', this.el), ccBtn: $('[data-a=cc]', this.el), fvid: $('.fvid', this.el),
    };
    // ボタン（CUE は押している間だけプレビューするので pointerdown/up を使う）
    for (const b of $$('[data-a]', this.el)) {
      const a = b.dataset.a;
      if (a === 'cue') {
        b.addEventListener('pointerdown', e => { e.preventDefault(); this.cueDown(); });
        b.addEventListener('pointerup', () => this.cueUp());
        b.addEventListener('pointercancel', () => this.cueUp());
      } else if (a === 'cc' || a === 'ccMinus' || a === 'ccPlus') {
        b.addEventListener('click', () => this.view(a));
      } else {
        b.addEventListener('click', () => this.button(a, true));
      }
    }
    for (const b of this.ui.pads) {
      const i = +b.dataset.hc; let tm = null, long = false;
      b.addEventListener('pointerdown', () => { long = false; tm = setTimeout(() => { long = true; this.deleteHotcue(i); }, 600); });
      b.addEventListener('pointerup', () => { clearTimeout(tm); if (!long) this.hotcue(i); });
      b.addEventListener('pointerleave', () => clearTimeout(tm));
      b.addEventListener('contextmenu', e => e.preventDefault());
    }
    this.ui.pit.addEventListener('input', () => this.setPitch(this.ui.pit.value / 1000, true));
    // 再生位置バー: 触れた位置へ移動し、指を滑らせると追いかける（移動命令は 0.12 秒おきにまとめる）
    let barDrag = false, barLast = 0, barTimer = null;
    const seekFromBar = e => {
      const dur = this.dur || (this.ready && this.player.getDuration && this.player.getDuration()) || 0;
      if (!dur) { toast('曲の長さがまだ分からないので移動できません（少し待ってください）', 1500); return; }
      if (!this.dur) this.dur = dur;
      const r = this.ui.bar.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dur;
      clearTimeout(barTimer);
      const now = performance.now();
      if (now - barLast > 120) { barLast = now; this.seek(t); }
      else barTimer = setTimeout(() => { barLast = performance.now(); this.seek(t); }, 120);
    };
    this.ui.bar.addEventListener('pointerdown', e => { barDrag = true; try { this.ui.bar.setPointerCapture(e.pointerId); } catch (err) { } barLast = 0; seekFromBar(e); });
    this.ui.bar.addEventListener('pointermove', e => { if (barDrag) seekFromBar(e); });
    const endDrag = () => { barDrag = false; };
    this.ui.bar.addEventListener('pointerup', endDrag);
    this.ui.bar.addEventListener('pointercancel', endDrag);
    this.renderStatic();
  }
  /* --- YouTube --- */
  createPlayer() {
    const pv = { playsinline: 1, controls: 0, disablekb: 1, rel: 0, iv_load_policy: 3, fs: 0 };
    // 字幕は英語を使う。言語はプレーヤー作成時にしか決められず、指定しないと端末の言語（日本語）になる
    pv.hl = 'en'; pv.cc_lang_pref = 'en';
    if (location.origin && location.origin !== 'null') pv.origin = location.origin;
    this.player = this.yt = new YT.Player(`player${this.name}`, {
      width: '100%', height: '100%', playerVars: pv,
      events: {
        onReady: () => {
          this.ready = true; this.applyVolume(true);
          if (this.videoId) this.load(this.videoId, this.restorePos || 0, true);
        },
        onStateChange: e => this.onState(e.data),
        onPlaybackRateChange: e => { this.rateActual = e.data; },
        onError: e => this.onError(e.data),
      },
    });
  }
  /* 曲ごとのホットキュー・CUE・ループの記録（Serato や djay のように、同じ曲を読み込むと戻る） */
  storeCues() {
    const key = this.videoId; if (!key) return;
    const used = this.hc.some(c => c != null) || this.cue > 0.05 || this.loop.in != null;
    if (!used) { delete S.cues[key]; return; }
    S.cues[key] = { cue: this.cue, hc: this.hc.slice(), li: this.loop.in, lo: this.loop.out, t: Date.now() };
    const keys = Object.keys(S.cues);
    if (keys.length > 1000) keys.sort((x, y) => S.cues[x].t - S.cues[y].t).slice(0, keys.length - 1000).forEach(k => delete S.cues[k]);
  }
  restoreCues(key) {
    const c = S.cues && S.cues[key]; if (!c) return;
    this.cue = c.cue || 0;
    this.hc = (c.hc || []).concat(Array(NCUES).fill(null)).slice(0, NCUES);
    this.loop = { in: c.li ?? null, out: c.lo ?? null, on: false };
  }
  /* 動画ファイルを読み込む（YouTube から動画ファイル用プレーヤーへ切り替える） */
  loadFile(file) {
    this.storeCues(); // 替える前に今の曲の記録を保存
    if (!window.YT || !this.ready) { toast('準備中です。少し待ってからもう一度選んでください'); return; }
    try { this.yt.pauseVideo(); this.yt.mute(); } catch (e) { }
    this.isFile = true; this.player = this.fp; this.ui.vid.classList.add('file');
    this.cue = 0; this.hc = Array(NCUES).fill(null); this.loop = { in: null, out: null, on: false };
    // 動画ファイルは「名前＋大きさ」で同じ曲かを見分け、前に打ったホットキュー等を戻す
    this.videoId = `file:${file.name}:${file.size}`; this.title = file.name;
    this.restoreCues(this.videoId);
    this.dur = 0; this.appliedRate = null; this.softPaused = false; this.state = -1;
    this.base = 0; this.stamp = performance.now(); this.lastRaw = -1; this.ccFor = this.videoId;
    this.fp.open(file); this.applyVolume(true);
    this.renderStatic(); refreshLeds(); save();
    toast(`デッキ${this.name}: ${file.name} を読み込みました`, 2000);
  }
  /* YouTube に戻す */
  useYouTube() {
    if (!this.isFile) return;
    this.fp.stop(); this.isFile = false; this.player = this.yt; this.ui.vid.classList.remove('file');
  }
  load(id, start = 0, keepCues = false) {
    this.storeCues(); // 替える前に今の曲の記録を保存
    this.useYouTube();
    if (!keepCues || id !== this.videoId) {
      this.cue = start; this.hc = Array(NCUES).fill(null); this.loop = { in: null, out: null, on: false };
      const h = S.hist.find(x => x.id === id); this.title = h ? h.title : '';
      this.restoreCues(id); // この曲で前に打ったホットキュー・CUE・ループを戻す
    }
    if (!this.ready) { this.videoId = id; this.restorePos = start; return; }
    this.videoId = id; this.dur = 0; this.appliedRate = null; this.softPaused = false;
    this.base = start; this.stamp = performance.now(); this.lastRaw = -1;
    // 頭出しだけしておく（再生ボタンで start の位置から始まる）
    this.cueStart = start; this.state = YT.PlayerState.UNSTARTED; // すぐ「頭出し中」扱いにする（前の曲の状態を使わない）
    this.player.cueVideoById({ videoId: id, startSeconds: start });
    this.applyVolume(true);
    addHistory(id, this.title);
    this.renderStatic(); refreshLeds(); save();
  }
  onState(s) {
    this.state = s;
    if (s === YT.PlayerState.PLAYING || s === YT.PlayerState.BUFFERING) this.lastChromeAt = performance.now();
    // 字幕を字幕ボタンの状態に合わせる（YouTube が勝手に字幕を出すことがあるため）
    if (s === YT.PlayerState.PLAYING && this.ccFor !== this.videoId) {
      if (S.settings.cc[this.name]) this.applyCaptions();
      else { this.ccFor = this.videoId; try { this.player.unloadModule('captions'); } catch (e) { } }
    }
    if (s === YT.PlayerState.PLAYING || s === YT.PlayerState.PAUSED || s === YT.PlayerState.CUED) {
      const d = this.player.getDuration(); if (d) this.dur = d;
      const vd = this.player.getVideoData && this.player.getVideoData();
      if (vd && vd.title && vd.title !== this.title) { this.title = vd.title; addHistory(this.videoId, this.title); this.renderStatic(); save(); }
    }
    if (s === YT.PlayerState.PLAYING) this.appliedRate = null; // 再生開始時にテンポを確実に反映
    refreshLeds();
  }
  onError(code) {
    const msg = {
      2: 'URL が正しくありません', 5: 'この端末で再生できない動画です', 100: '動画が見つかりません（削除・非公開）',
      101: 'この動画は埋め込み再生が禁止されているか、日本では見られない動画です', 150: 'この動画は埋め込み再生が禁止されているか、日本では見られない動画です',
      153: 'YouTube が再生を拒否しました（ファイルを直接開いている場合は https で開いてください）',
    }[code] || `再生エラー (${code})`;
    toast(`デッキ${this.name}: ${msg}`, 4000);
  }
  /* --- 時刻（YouTube の報告は間引かれるので補間する） --- */
  now() {
    if (!this.ready || !this.videoId) return 0;
    if (!this.isFile && (this.state === YT.PlayerState.CUED || this.state === YT.PlayerState.UNSTARTED)) return this.base;
    if (this.softPaused) return this.softT;
    const raw = this.player.getCurrentTime() || 0;
    const t = performance.now();
    if (raw !== this.lastRaw) { this.lastRaw = raw; this.base = raw; this.stamp = t; }
    if (this.state === YT.PlayerState.PLAYING) {
      return this.base + Math.min(1.5, (t - this.stamp) / 1000) * (this.rateActual || 1);
    }
    return this.base;
  }
  get playing() { return !!window.YT && !this.softPaused && (this.state === YT.PlayerState.PLAYING || this.state === YT.PlayerState.BUFFERING); } // YouTube の読み込み前は false
  /* 止める: seekTo(t, false) はシークバーを掴んだ状態になり、映像がその位置で止まる。このときロゴ等の表示が出ない */
  pauseSoft(t = this.now()) {
    this.softPaused = true; this.softT = t; this.base = t;
    this.applyVolume(true); // 音はすぐ消す
    this.freezeAt(t);
  }
  /* その位置で映像を止める。seekTo(t, false) だけだとタブレットでは映像が流れ続けることがあるので、
     続けて pauseVideo() で確実に止める（この順なら一時停止のバーは出ない。
     ただし再生開始・シーク直後でバーが出ている最中に止めた場合は、バーが残る） */
  freezeAt(t) {
    this.player.seekTo(t, false);
    this.player.pauseVideo();
  }
  /* 再開: 止めた位置へ通常のシークをしてから再生（playVideo だけだと止まったまま） */
  resume() {
    if (needTouchHint()) return;
    this.player.unMute();
    if (this.softPaused) {
      this.softPaused = false; this.applyVolume(true);
      this.player.seekTo(this.softT, true);
      this.base = this.softT; this.stamp = performance.now(); this.lastRaw = -1;
    } else this.applyVolume(true);
    // 頭出し中に位置を動かしていたら、その位置から再生を始める
    if (!this.isFile && (this.state === YT.PlayerState.CUED || this.state === YT.PlayerState.UNSTARTED) && Math.abs(this.base - this.cueStart) > 0.05) {
      this.cueStart = this.base;
      this.player.loadVideoById({ videoId: this.videoId, startSeconds: this.base });
      return;
    }
    this.player.playVideo();
  }
  seek(t) {
    if (!this.ready || !this.videoId) return;
    t = Math.max(0, this.dur ? Math.min(t, this.dur - 0.05) : t);
    if (this.softPaused) { // 止めたまま位置だけ動かす
      this.softT = t; this.base = t;
      this.freezeAt(t);
      return;
    }
    if (!this.isFile && (this.state === YT.PlayerState.CUED || this.state === YT.PlayerState.UNSTARTED)) {
      this.base = t; return; // 頭出し中は位置だけ覚えておき、再生ボタンでその位置から始める
    }
    this.player.seekTo(t, true);
    this.base = t; this.stamp = performance.now(); this.lastRaw = this.player.getCurrentTime();
  }
  /* --- 操作 --- */
  button(a, pressed) {
    if (a === 'cue') { pressed ? this.cueDown() : this.cueUp(); return; }
    if (!pressed) return;
    if (!this.videoId && a !== 'load') { toast(`デッキ${this.name} に曲がありません`); return; }
    if (['back', 'fwd', 'back3', 'fwd3', 'loopIn', 'cueSet', 'cueJump'].includes(a)) this.flash(`[data-a="${a}"]`, a); // 押した瞬間だけ働くボタンは一瞬光らせる
    switch (a) {
      case 'play':
        if (this.cuePreview) { this.playLatch = true; break; }
        if (this.playing) this.pauseSoft();
        else this.resume();
        break;
      case 'cueSet': // 再生を止めずに、今の位置を CUE にする
        this.cue = this.now(); this.renderStatic(); save(); break;
      case 'cueJump': // CUE の位置へ戻り、止まらずに再生を続ける（止まっていたら CUE から再生を始める）
        if (this.cuePreview) { this.cuePreview = false; this.playLatch = false; }
        this.seek(this.cue);
        if (!this.playing) { if (needTouchHint()) break; this.resume(); }
        break;
      case 'back': this.seek(this.now() - (shiftHeld ? 30 : 10)); break;
      case 'fwd': this.seek(this.now() + (shiftHeld ? 30 : 10)); break;
      case 'back3': this.seek(this.now() - 3); break;
      case 'fwd3': this.seek(this.now() + 3); break;
      case 'loopIn':
        this.loop = { in: this.now(), out: null, on: false }; this.renderStatic(); break;
      case 'loopOut':
        if (this.loop.on) this.loop.on = false;
        else if (this.loop.in != null && this.loop.out != null) { this.loop.on = true; this.seek(this.loop.in); }
        else if (this.loop.in != null) {
          const t = this.now();
          if (t > this.loop.in + 0.1) { this.loop.out = t; this.loop.on = true; this.seek(this.loop.in); }
        } else toast('先にループ IN を押してください');
        this.renderStatic(); refreshLeds(); break;
      case 'load': loadSelected(this); break;
    }
  }
  cueDown() {
    if (!this.videoId) return;
    if (this.playing && !this.cuePreview) { this.pauseSoft(this.cue); return; }
    const t = this.now();
    if (Math.abs(t - this.cue) < 0.2) {
      if (needTouchHint()) return;
      this.cuePreview = true; this.playLatch = false;
      if (this.softPaused) this.softT = this.cue;
      this.resume();
    }
    else { this.cue = t; this.renderStatic(); save(); }
  }
  cueUp() {
    if (!this.cuePreview) return;
    this.cuePreview = false;
    if (!this.playLatch) this.pauseSoft(this.cue);
    this.playLatch = false;
  }
  /* 押した瞬間だけ働く操作の手ごたえ: 画面のボタンを一瞬光らせ、コントローラーのランプにも一瞬点灯の信号を送る */
  flash(sel, ledAct) {
    const b = $(sel, this.el); if (b) { b.classList.add('flash'); clearTimeout(b._ft); b._ft = setTimeout(() => b.classList.remove('flash'), 250); }
    if (ledAct && midi && S.settings.led) { const t = `${this.name}.${ledAct}`; sendLed(t, true); setTimeout(() => sendLed(t, false), 200); }
  }
  hotcue(i) {
    if (!this.videoId) { toast(`デッキ${this.name} に曲がありません`); return; }
    this.flash(`[data-hc="${i}"]`);
    if (shiftHeld) { this.deleteHotcue(i); return; }
    if (this.hc[i] == null) { this.hc[i] = this.now(); toast(`パッド${i + 1} に登録 (${fmt(this.hc[i])})`, 1200); }
    else { this.seek(this.hc[i]); if (!this.playing) this.resume(); }
    this.renderStatic(); refreshLeds(); save();
  }
  deleteHotcue(i) {
    this.flash(`[data-hc="${i}"]`);
    if (this.hc[i] == null) return;
    this.hc[i] = null; toast(`パッド${i + 1} を消去`, 1200); this.renderStatic(); refreshLeds(); save();
  }
  /* --- 字幕（YouTube プレーヤーの字幕を大きく表示） --- */
  view(a) {
    const cc = S.settings.cc;
    if (a === 'cc') {
      cc[this.name] = !cc[this.name];
      if (cc[this.name]) this.applyCaptions(); else { this.ccFor = null; try { this.player.unloadModule('captions'); } catch (e) { } }
    } else {
      S.settings.ccSize = Math.max(-1, Math.min(4, S.settings.ccSize + (a === 'ccPlus' ? 1 : -1)));
      if (!cc[this.name]) { cc[this.name] = true; this.applyCaptions(); }
      for (const d of decks) d.setCaptionSize();
      toast(`字幕の大きさ: ${S.settings.ccSize + 2} / 6`, 1200);
    }
    this.renderCc(); save();
  }
  applyCaptions() {
    if (!this.ready || !this.videoId || this.isFile) return;
    this.ccFor = this.videoId;
    try { this.player.loadModule('captions'); } catch (e) { }
    // 言語はプレーヤー作成時の hl / cc_lang_pref（英語）で決まる。字幕の読み込みを待ってから大きさを反映
    // 自動生成字幕は tracklist に入らないので、実際に選ばれている字幕（track）も見て判定する
    const hasCc = () => {
      try {
        return (this.player.getOption('captions', 'tracklist') || []).length > 0 || !!this.player.getOption('captions', 'track')?.languageCode;
      } catch (e) { return true; }
    };
    setTimeout(() => {
      this.setCaptionSize();
      if (hasCc()) return;
      setTimeout(() => { // 読み込みが遅い場合に備えてもう一度だけ確認
        this.setCaptionSize();
        if (this.ccFor !== this.videoId || !S.settings.cc[this.name] || hasCc()) return;
        toast(`デッキ${this.name}: この動画には英語の字幕がありません`, 2000);
      }, 3000);
    }, 1500);
  }
  setCaptionSize() { try { this.player.setOption('captions', 'fontSize', S.settings.ccSize); } catch (e) { } }
  renderCc() { this.ui.ccBtn.classList.toggle('on', !!S.settings.cc[this.name]); }
  setPitch(p, fromUi = false) {
    if (Math.abs(p) < 0.02) p = 0; // 中央付近は 0 に吸着
    this.pitch = p;
    this.wantRate = 1 + p * S.settings.pitchRange;
    if (!fromUi) this.ui.pit.value = Math.round(p * 1000);
    this.ui.pv.textContent = `${p >= 0 ? '+' : ''}${(p * S.settings.pitchRange * 100).toFixed(1)}%`;
  }
  setVolume(v) { this.vol = v; S.vol[this.name] = v; $(`#vol${this.name}`).value = Math.round(v * 1000); applyVolumes(); save(); }
  jog(delta) {
    const now = performance.now();
    // 0.25 秒以上あいた信号は新しい回転の始まりとして数え直す（再生中の揺れ対策用の目盛数・正味の向き）
    if (now - (this.lastJogIn || 0) > 250) { this.jogTicks = 0; this.jogNet = 0; if (this.playing) this.jogAcc = 0; }
    this.jogAcc += delta; this.jogTicks++; this.jogNet += delta > 0 ? 1 : -1; this.lastJogIn = now;
  }
  applyVolume(force) {
    if (!this.ready) return;
    const xf = S.xf;
    const g = this.name === 'A' ? (xf <= 0.5 ? 1 : (1 - xf) * 2) : (xf >= 0.5 ? 1 : xf * 2);
    const v = this.softPaused ? 0 : Math.round(100 * this.vol * g);
    if (force || v !== this.lastVolSent) { this.player.setVolume(v); this.lastVolSent = v; }
  }
  /* --- 定期処理 --- */
  tick(t) {
    if (!this.ready || !this.videoId) return;
    if (t - this.lastMuteCheck > 500) {
      this.lastMuteCheck = t;
      try { if (this.player.isMuted()) { this.player.unMute(); this.applyVolume(true); } } catch (e) { }
    }
    const cur = this.now();
    if (this.loop.on && this.loop.out != null && this.playing && cur >= this.loop.out) this.seek(this.loop.in);
    // ジョグ（まとめて適用）
    // 再生中は、短い間に 3 目盛以上回したときだけ動かす（ジョグのわずかな揺れで位置が動き、
    // YouTube のバーが消えなくなるのを防ぐ）。止めている間は 1 目盛から細かく動かす
    const iv = this.playing ? 150 : 70;
    if (this.jogAcc && this.playing && (this.jogTicks < 3 || Math.abs(this.jogNet) < 2)) {
      if (t - this.lastJogIn > 250) { this.jogAcc = 0; this.jogTicks = 0; this.jogNet = 0; } // ぱらぱらした信号は捨てる
    } else if (this.jogAcc && t - this.lastJog > iv) {
      const d = this.jogAcc * S.settings.jogSens;
      this.jogAcc = 0; this.jogTicks = 0; this.lastJog = t; this.seek(cur + d);
    }
    // テンポ
    // YouTube は 0.25 刻みでしか変わらないので、実際の速さが変わるときだけ命令を送る（フェーダーの揺れ対策）
    const rate = this.isFile ? Math.round(this.wantRate * 1000) / 1000 : Math.min(2, Math.max(0.25, Math.round(this.wantRate * 4) / 4));
    if (this.appliedRate !== rate && t - this.lastRateSet > 120) {
      this.player.setPlaybackRate(rate); this.appliedRate = rate; this.lastRateSet = t;
      setTimeout(() => { try { this.rateActual = this.player.getPlaybackRate() || 1; } catch (e) { } }, 150);
    }
  }
  renderStatic() {
    this.ui.pads.forEach((b, i) => b.classList.toggle('set', this.hc[i] != null));
    let h = '';
    if (this.dur) {
      h += `<div class="mk" style="left:${this.cue / this.dur * 100}%"></div>`;
      this.hc.forEach(c => { if (c != null) h += `<div class="mk hc" style="left:${c / this.dur * 100}%"></div>`; });
    }
    this.ui.marks.innerHTML = h;
    const lz = this.ui.loopz;
    if (this.dur && this.loop.in != null) {
      const end = this.loop.out ?? this.loop.in + 0.5;
      lz.style.display = 'block'; lz.style.left = `${this.loop.in / this.dur * 100}%`;
      lz.style.width = `${Math.max(0.3, (end - this.loop.in) / this.dur * 100)}%`;
      lz.style.opacity = this.loop.on ? '1' : '.4';
    } else lz.style.display = 'none';
    this.lastDurRendered = this.dur;
  }
  renderLive() {
    const cur = this.now();
    if (this.dur !== this.lastDurRendered) this.renderStatic();
    const pct = this.dur ? Math.min(100, cur / this.dur * 100) : 0;
    this.ui.fill.style.width = pct + '%'; this.ui.ph.style.left = pct + '%';
    this.ui.cur.textContent = fmt(cur); this.ui.dur.textContent = fmt(this.dur);
    this.ui.remain.textContent = this.dur ? `残り ${fmt(this.dur - cur)}` : '';
    let snd = '';
    if (this.videoId && this.ready && this.softPaused) snd = '⏸ 停止中'; // 停止中は音量を 0 にしているだけ
    else if (this.videoId && this.ready) {
      let muted = false; try { muted = this.player.isMuted(); } catch (e) { }
      if (muted) snd = '🔇 消音中';
      else if (this.lastVolSent === 0) snd = this.vol === 0 ? '🔈 音量フェーダー 0' : '🔈 クロスフェーダーで無音';
      else snd = `🔊 ${this.lastVolSent}`;
    }
    if (this.ui.snd.textContent !== snd) this.ui.snd.textContent = snd;
    this.ui.play.classList.toggle('on', this.playing);
    this.ui.cue.classList.toggle('on', this.cuePreview);
  }
}

const decks = DECK_NAMES.map(n => new Deck(n));
const deckOf = n => decks.find(d => d.name === n);

function applyVolumes() { for (const d of decks) d.applyVolume(); }

window.onYouTubeIframeAPIReady = () => { for (const d of decks) d.createPlayer(); setTimeout(refreshChannels, 3000); };

/* ---------- 履歴・検索結果（ブラウズつまみ／LOAD は表示中の一覧に対して動く） ---------- */
let histSel = 0;
let listMode = 'hist'; // 'hist' | 'srch' | 'chan'
const srch = { q: '', items: [], next: null, sel: 0, busy: false };
const titleReq = new Set();
async function fetchTitle(id) {
  if (titleReq.has(id)) return; titleReq.add(id);
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`);
    if (!r.ok) return;
    const j = await r.json();
    if (j.title) {
      addHistory(id, j.title);
      for (const d of decks) if (d.videoId === id && !d.title) { d.title = j.title; d.renderStatic(); }
      if (clipOffer && clipOffer.id === id) $('#clipBar .ct').textContent = j.title;
    }
  } catch (e) { }
}
function addHistory(id, title) {
  const i = S.hist.findIndex(h => h.id === id);
  if (i >= 0) { if (title) S.hist[i].title = title; }
  else S.hist.unshift({ id, title: title || '' });
  if (!title && !(i >= 0 && S.hist[i].title)) fetchTitle(id);
  if (S.hist.length > 200) S.hist.length = 200;
  renderHist(); save();
}
function renderHist() {
  const ul = $('#hist');
  if (!S.hist.length) { ul.innerHTML = '<li class="hint">履歴はまだありません。検索するか、URL を貼り付けるか、YouTube アプリの「共有」から送ってください。</li>'; return; }
  histSel = Math.max(0, Math.min(histSel, S.hist.length - 1));
  ul.innerHTML = S.hist.map((h, i) => `<li data-i="${i}" class="${i === histSel ? 'sel' : ''}">
    <span class="t"></span><button data-to="A">A</button><button data-to="B">B</button><button data-del>×</button></li>`).join('');
  $$('li', ul).forEach((li, i) => { $('.t', li).textContent = S.hist[i].title || S.hist[i].id; });
}
$('#hist').addEventListener('click', e => {
  const li = e.target.closest('li[data-i]'); if (!li) return;
  const i = +li.dataset.i;
  if (e.target.dataset.to) loadInto(deckOf(e.target.dataset.to), S.hist[i]);
  else if (e.target.hasAttribute('data-del')) { S.hist.splice(i, 1); save(); }
  else histSel = i;
  renderHist();
});
function renderSrch() {
  const ul = $('#srch');
  if (srch.busy && !srch.items.length) { ul.innerHTML = '<li class="hint">検索中…</li>'; return; }
  if (!srch.items.length) { ul.innerHTML = `<li class="hint">${srch.q ? '見つかりませんでした' : '上の欄にキーワードを入れて検索してください'}</li>`; return; }
  srch.sel = Math.max(0, Math.min(srch.sel, srch.items.length - 1));
  ul.innerHTML = srch.items.map((v, i) => `<li data-i="${i}" class="${i === srch.sel ? 'sel' : ''}">
    <img loading="lazy" alt=""><span class="t"><span class="tt"></span><span class="sub"></span></span><button data-to="A">A</button><button data-to="B">B</button></li>`).join('')
    + (srch.next ? `<li class="more"><button data-more>${srch.busy ? '読み込み中…' : 'もっと見る'}</button></li>` : '');
  $$('li[data-i]', ul).forEach((li, i) => {
    const v = srch.items[i];
    $('img', li).src = v.thumb; $('.tt', li).textContent = v.title;
    $('.sub', li).textContent = [v.dur, v.ch].filter(Boolean).join(' ・ ');
  });
}
$('#srch').addEventListener('click', e => {
  if (e.target.hasAttribute('data-more')) { runSearch(true); return; }
  const li = e.target.closest('li[data-i]'); if (!li) return;
  const i = +li.dataset.i;
  if (e.target.dataset.to) loadInto(deckOf(e.target.dataset.to), srch.items[i]);
  srch.sel = i; renderSrch();
});
function setListMode(m) {
  listMode = m;
  $('#srch').hidden = m !== 'srch'; $('#hist').hidden = m !== 'hist'; $('#chanPane').hidden = m !== 'chan'; $('#filePane').hidden = m !== 'file';
  $('#segH').classList.toggle('on', m === 'hist'); $('#segC').classList.toggle('on', m === 'chan'); $('#segF').classList.toggle('on', m === 'file');
  // デッキA の下は、ファイルタブのときはファイル一覧、それ以外はチャンネルの動画一覧
  try { renderGrid(); renderFiles(); } catch (e) { } // 起動処理の途中（一覧の準備前）に呼ばれた場合は何もしない
}
// 「検索」タブは廃止。API キー登録時だけ、🔍 を押すと結果一覧（#srch）が表示される
$('#segH').addEventListener('click', () => setListMode('hist'));

/* ---------- お気に入りチャンネル（API キー不要） ----------
   チャンネルの「アップロード動画」再生リスト（UC… → UU…）を、画面外の YouTube プレーヤーに
   読み込ませて動画 ID の一覧（新しい順・最大 200 本）を取り出す。タイトルは oEmbed で取得。
   このプレーヤーは一覧を取るだけで再生はしない。 */
const chan = { sel: null, items: [], shown: 25, itemSel: 0, listSel: 0, vids: {}, busy: false };
const titleCache = {};
let helperQ = Promise.resolve();
// 1チャンネルごとに使い捨てのプレーヤーを作って一覧を取り出す（使い回すと前の一覧が混ざるため）
// 先頭の動画が日本で見られない等で再生エラーになると一覧も取れないので、開始位置をずらして取り直す
function uploadsAttempt(chId, index) {
  return new Promise(res => {
    const div = document.createElement('div');
    div.style.cssText = 'position:fixed;left:-400px;top:0;width:200px;height:200px;pointer-events:none';
    const inner = document.createElement('div'); div.appendChild(inner); document.body.appendChild(div);
    let p = null, done = false, poll = null;
    const finish = v => {
      if (done) return; done = true; clearInterval(poll); clearTimeout(tm);
      try { p && p.destroy(); } catch (e) { } div.remove(); res(v);
    };
    const tm = setTimeout(() => finish(null), 8000);
    p = new YT.Player(inner, {
      width: '200', height: '200',
      playerVars: { listType: 'playlist', list: 'UU' + chId.slice(2), index, controls: 0, hl: 'en' },
      events: {
        onReady: () => { poll = setInterval(() => { const l = p.getPlaylist(); if (l && l.length) finish(l.slice()); }, 300); },
        onError: () => setTimeout(() => finish((p.getPlaylist() || []).slice() || null), 300),
      },
    });
  });
}
function fetchUploads(chId) {
  const job = helperQ.then(async () => {
    if (!window.YT || !YT.Player) return null;
    for (const index of [0, 5, 12, 25, 50]) {
      const l = await uploadsAttempt(chId, index);
      if (l && l.length) return l;
    }
    return null;
  });
  helperQ = job.catch(() => null);
  return job;
}
async function getTitle(id) {
  if (titleCache[id]) return titleCache[id];
  const h = S.hist.find(x => x.id === id);
  if (h && h.title) return titleCache[id] = { title: h.title, author: '' };
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`);
    if (r.ok) { const j = await r.json(); return titleCache[id] = { title: j.title || id, author: j.author_name || '' }; }
  } catch (e) { }
  return { title: id, author: '' };
}
function newCount(c) {
  const v = chan.vids[c.id]; if (!v || !c.seen) return 0;
  const i = v.indexOf(c.seen);
  return i < 0 ? Math.min(v.length, 20) : i;
}
function updateChanBadge() {
  const n = S.channels.reduce((s, c) => s + newCount(c), 0);
  // 新着の数は小さな丸で表示（文字で書くとボタンからはみ出すため）
  $('#segC').innerHTML = n ? `チャンネル<span class="badge" title="新着">${n}</span>` : 'チャンネル';
}
/* 右の列: チャンネル名の一覧（選んだチャンネルは強調）。動画はデッキA の下に大きく並べる */
function renderChan() {
  const ul = $('#chan');
  if (!S.channels.length) {
    ul.innerHTML = '<li class="hint">お気に入りチャンネルはまだありません。上の欄にチャンネル ID（UC で始まる英数字）を貼り付けて「追加」を押してください。<br>チャンネル ID は YouTube アプリのチャンネル画面 → 説明文の「…さらに表示」→「チャンネルを共有」→「チャンネル ID をコピー」で取れます。</li>';
  } else {
    ul.innerHTML = S.channels.map((c, i) => `<li data-ci="${i}" class="${c.id === chan.sel ? 'sel' : ''}">
      <span class="t"><span class="tt"></span><span class="sub"></span></span><button data-del>×</button></li>`).join('');
    $$('li[data-ci]', ul).forEach((li, i) => {
      const c = S.channels[i], n = newCount(c);
      $('.tt', li).textContent = c.name || c.id;
      $('.sub', li).textContent = n ? `新着 ${n}` : (chan.vids[c.id] ? (c.id === chan.sel ? '↓ 下に動画一覧' : '') : '確認中…');
      if (n) $('.sub', li).style.color = 'var(--ok)';
    });
  }
  renderGrid();
}
function renderGrid() {
  const sec = $('#chanGrid'), grid = $('#cgrid');
  const c = S.channels.find(x => x.id === chan.sel);
  if (!c || listMode === 'file') { sec.hidden = true; return; }
  sec.hidden = false;
  $('#cgName').textContent = c.name || c.id;
  const vids = chan.vids[chan.sel];
  $('#cgMore').hidden = !vids || vids.length <= chan.shown;
  if (!vids) { grid.innerHTML = '<div class="hint">読み込み中…</div>'; return; }
  if (!vids.length) { grid.innerHTML = '<div class="hint">動画が見つかりませんでした</div>'; return; }
  chan.itemSel = Math.max(0, Math.min(chan.itemSel, Math.min(vids.length, chan.shown) - 1));
  grid.innerHTML = vids.slice(0, chan.shown).map((id, i) => `<div class="vcard${i === chan.itemSel ? ' sel' : ''}" data-vi="${i}">
    <img loading="lazy" alt="" src="https://i.ytimg.com/vi/${id}/mqdefault.jpg"><div class="new"></div><div class="ct"></div>
    <div class="cb"><button data-to="A">A へ</button><button data-to="B">B へ</button></div></div>`).join('');
  const nNew = chan.newShown || 0;
  $$('.vcard', grid).forEach(card => {
    const i = +card.dataset.vi, id = vids[i];
    if (i < nNew) $('.new', card).textContent = 'NEW';
    const fill = t => { $('.ct', card).textContent = t.title; };
    if (titleCache[id]) fill(titleCache[id]); else { $('.ct', card).textContent = '…'; getTitle(id).then(fill); }
  });
}
async function openChannel(c) {
  chan.sel = c.id; chan.itemSel = 0; chan.shown = 25; S.lastChan = c.id;
  chan.newShown = newCount(c);
  renderChan();
  if (!chan.vids[c.id]) { chan.vids[c.id] = await fetchUploads(c.id) || []; chan.newShown = newCount(c); }
  const v = chan.vids[c.id];
  if (v.length) { c.seen = v[0]; save(); } // 開いたら既読にする
  updateChanBadge(); if (chan.sel === c.id) renderChan();
}
async function refreshChannels() {
  for (const c of S.channels) {
    const v = await fetchUploads(c.id);
    if (v) chan.vids[c.id] = v;
    if (!c.seen && v && v.length) { c.seen = v[0]; save(); } // 初回は全部既読扱い
    if (!c.name && v && v.length) { const t = await getTitle(v[0]); if (t.author) { c.name = t.author; save(); } }
    if (listMode === 'chan') renderChan();
    updateChanBadge();
  }
  // 前回開いていたチャンネルの動画を、デッキA の下に並べておく（新着の印はそのまま残す）
  const last = S.channels.find(c => c.id === S.lastChan);
  if (!chan.sel && last) { chan.sel = last.id; chan.newShown = newCount(last); renderChan(); }
}
async function addChannel() {
  const raw = $('#chIn').value.trim(); if (!raw) return;
  const m = raw.match(/UC[\w-]{22}/);
  if (!m) {
    toast(/@|youtube\.com/.test(raw)
      ? 'チャンネルの URL ではなく「チャンネル ID」（UC で始まる英数字）が必要です。チャンネル画面 →「チャンネルを共有」→「チャンネル ID をコピー」で取れます'
      : 'チャンネル ID（UC で始まる24文字）を貼り付けてください', 6000);
    return;
  }
  const id = m[0];
  if (S.channels.some(c => c.id === id)) { toast('そのチャンネルは登録済みです'); return; }
  toast('チャンネルを確認しています…', 3000);
  const v = await fetchUploads(id);
  if (!v || !v.length) { toast('このチャンネルの動画が見つかりませんでした（ID を確認してください）', 4000); return; }
  const t = await getTitle(v[0]);
  const c = { id, name: t.author || id, seen: v[0] };
  S.channels.push(c); chan.vids[id] = v; save();
  $('#chIn').value = ''; chan.listSel = S.channels.length - 1;
  toast(`「${c.name}」を登録しました`, 2500);
  renderChan(); updateChanBadge();
}
$('#chAdd').addEventListener('click', addChannel);
$('#chIn').addEventListener('keydown', e => { if (e.key === 'Enter') addChannel(); });
$('#chan').addEventListener('click', e => {
  const t = e.target;
  const ci = t.closest('li[data-ci]'); if (!ci) return;
  const i = +ci.dataset.ci, c = S.channels[i];
  if (t.hasAttribute('data-del')) {
    if (confirm(`「${c.name || c.id}」を登録から外しますか？`)) {
      S.channels.splice(i, 1); if (chan.sel === c.id) chan.sel = null;
      save(); renderChan(); updateChanBadge();
    }
    return;
  }
  chan.listSel = i; openChannel(c);
  $('#chanGrid').scrollIntoView({ behavior: 'smooth', block: 'start' }); // 画面をタップして開いたときは一覧までスクロール
});
// デッキA の下の動画一覧: カードを押すとデッキA へ（「B へ」ボタンはデッキB へ）
$('#cgrid').addEventListener('click', e => {
  const card = e.target.closest('.vcard'); if (!card) return;
  const i = +card.dataset.vi, id = chan.vids[chan.sel][i];
  chan.itemSel = i;
  loadInto(deckOf(e.target.dataset.to || 'A'), { id, title: titleCache[id] ? titleCache[id].title : '' });
  renderGrid();
  window.scrollTo({ top: 0, behavior: 'smooth' }); // 読み込んだらデッキの位置へ戻る
});
$('#cgMore').addEventListener('click', () => { chan.shown += 25; renderGrid(); });
$('#cgReload').addEventListener('click', () => { const c = S.channels.find(x => x.id === chan.sel); delete chan.vids[chan.sel]; if (c) openChannel(c); });
$('#segC').addEventListener('click', () => { setListMode('chan'); renderChan(); });

/* ---------- 動画ファイル（ファイルエクスプローラーとお気に入りフォルダ） ----------
   フォルダを覚えられるブラウザ（showDirectoryPicker がある）では、選んだフォルダを IndexedDB に保存して
   お気に入りにできる。無いブラウザでは、毎回フォルダ／ファイルを選んでもらう。 */
const canKeepFolders = 'showDirectoryPicker' in window;
const VIDEO_EXT = /\.(mp4|m4v|webm|mkv|mov|3gp|avi|wmv|mpe?g|ts|ogv)$/i;
const fx = { gate: null, mode: null, rootName: '', root: null, stack: [], files: null, entries: [], sel: 0 };
const sortName = (a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true });
const fmtSize = n => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(0) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';

// IndexedDB（お気に入りフォルダの保存先）
function favDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('ytdj-files', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('favs', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
/* ファイルを開く流れの記録（調査用。表示欄 #fLog は 2026-11-29g で外した。また調べるときは index.html に <pre id="fLog"> を戻す） */
const fLogLines = [];
function flog(msg) {
  const t = new Date(); fLogLines.unshift(`${String(t.getMinutes()).padStart(2, '0')}:${String(t.getSeconds()).padStart(2, '0')} ${msg}`);
  fLogLines.length = Math.min(fLogLines.length, 10);
  const el = $('#fLog'); if (el) el.textContent = fLogLines.join('\n');
}
window.addEventListener('error', e => flog('エラー: ' + (e.message || e.error)));
window.addEventListener('unhandledrejection', e => flog('エラー: ' + ((e.reason && (e.reason.name + ' ' + e.reason.message)) || e.reason)));
const withTO = (pr, ms) => Promise.race([pr, new Promise(r => setTimeout(() => r('timeout'), ms))]);
async function favTx(mode, fn) {
  const db = await favDb();
  return new Promise((res, rej) => {
    const tx = db.transaction('favs', mode), st = tx.objectStore('favs');
    const r = fn(st); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error);
  });
}
const favList = () => favTx('readonly', st => st.getAll()).catch(() => []);
let favCache = [];
async function renderFavs() {
  const ul = $('#favs');
  if (!canKeepFolders) {
    ul.innerHTML = '<li class="hint">このブラウザはフォルダを覚えられないため、お気に入りとして残せません。上のボタンでフォルダを選ぶと、アプリを閉じるまでの間だけ下に中身が表示されます。</li>';
    return;
  }
  favCache = await favList();
  if (!favCache.length) { ul.innerHTML = '<li class="hint">お気に入りフォルダはまだありません。上の「＋ お気に入りフォルダを追加」で、動画の入ったフォルダを選んでください。</li>'; return; }
  ul.innerHTML = favCache.map((f, i) => `<li data-fi="${i}" class="${fx.mode === 'handle' && f.id === S.lastFav ? 'sel' : ''}"><span class="t"></span><button data-del>×</button></li>`).join('');
  $$('li[data-fi]', ul).forEach((li, i) => { $('.t', li).textContent = '📁 ' + favCache[i].name; });
}
$('#favs').addEventListener('click', async e => {
  const li = e.target.closest('li[data-fi]'); if (!li) return;
  const f = favCache[+li.dataset.fi];
  flog(`「${f.name}」が押されました`);
  if (e.target.hasAttribute('data-del')) {
    if (confirm(`お気に入りから「${f.name}」を外しますか？`)) { await favTx('readwrite', st => st.delete(f.id)); renderFavs(); }
    return;
  }
  openFav(f, true);
});
// 登録フォルダを開く（前回の許可が切れていたら、もう一度許可をもらう。画面のタップが必要）
async function openFav(f, scroll) {
  const st = msg => { const el = $('#fGateSt'); if (el) el.textContent = msg; };
  try {
    st('許可を確認しています…'); flog('許可を確認中');
    let p = await withTO(f.handle.queryPermission({ mode: 'read' }), 3000); flog('許可の状態: ' + p);
    if (p === 'timeout') p = 'prompt';
    if (p !== 'granted') {
      // 全画面のままだと Chrome の許可の画面が出ないことがあるので、先に全画面をやめる
      if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch (e) { } }
      st('Chrome に許可を求めています…（画面が出たら「許可する」）');
      // 許可の画面が出ないまま待ち続けることがあるので、8 秒で見切って別の開き方を案内する
      flog('許可を求めます');
      p = await withTO(f.handle.requestPermission({ mode: 'read' }), 8000); flog('許可の結果: ' + p);
    }
    if (p !== 'granted') {
      fx.gate = f; fx.gateDenied = true; renderFiles();
      $('#fileGrid').scrollIntoView({ behavior: 'smooth', block: 'start' });
      st(p === 'timeout' ? 'Chrome の許可の画面が出ませんでした。下の「フォルダを選んで開く」を使ってください。' : '許可されませんでした。下の「フォルダを選んで開く」を使ってください。');
      return;
    }
  } catch (err) {
    flog('許可でエラー: ' + err.name + ' ' + err.message);
    fx.gate = f; fx.gateDenied = true; renderFiles();
    st(`このフォルダを開けませんでした（${err.name || 'エラー'}）。下の「フォルダを選んで開く」を使ってください。`);
    return;
  }
  S.lastFav = f.id; save();
  openFolderHandle(f.handle, scroll);
}

async function openFolderHandle(h, scroll = true) {
  fx.gate = null; fx.gateDenied = false; fx.mode = 'handle'; fx.root = h; fx.rootName = h.name; fx.stack = []; fx.files = null;
  flog('フォルダの中身を読んでいます'); await withTO(loadEntries(), 10000); flog(`読み終わりました（${fx.entries.length} 件）`);
  renderFavs(); showFiles(scroll); flog('一覧を表示しました（listMode=' + listMode + '）');
}
// 今いるフォルダの中身（フォルダ → 動画ファイルの順）
async function loadEntries() {
  fx.sel = 0;
  if (fx.mode === 'handle') {
    const dir = fx.stack.length ? fx.stack[fx.stack.length - 1].h : fx.root;
    const dirs = [], files = [];
    try {
      for await (const [name, e] of dir.entries()) {
        if (name.startsWith('.')) continue;
        if (e.kind === 'directory') dirs.push({ name, dir: true, h: e });
        else if (VIDEO_EXT.test(name)) files.push({ name, h: e });
      }
    } catch (err) { toast('フォルダの中身を読めませんでした', 3000); }
    fx.entries = [...dirs.sort(sortName), ...files.sort(sortName)];
  } else if (fx.mode === 'list') {
    // 選んだフォルダ内のファイル一覧（webkitRelativePath）から、今いる階層の中身を作る
    const depth = fx.stack.length, prefix = fx.stack.map(s => s.name).join('/');
    const dirs = new Map(), files = [];
    for (const f of fx.files) {
      const parts = (f.webkitRelativePath || f.name).split('/').slice(fx.hasRoot ? 1 : 0);
      if (parts.slice(0, depth).join('/') !== prefix) continue;
      const rest = parts.slice(depth);
      if (rest.length > 1) dirs.set(rest[0], { name: rest[0], dir: true });
      else if (VIDEO_EXT.test(rest[0]) || (f.type || '').startsWith('video/')) files.push({ name: rest[0], file: f });
    }
    fx.entries = [...[...dirs.values()].sort(sortName), ...files.sort(sortName)];
  }
}
function showFiles(scroll = true) { setListMode('file'); renderFiles(); if (scroll) $('#fileGrid').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
function renderFiles() {
  const sec = $('#fileGrid');
  sec.hidden = listMode !== 'file' || (!fx.mode && !fx.gate);
  if (sec.hidden) return;
  if (!fx.mode) { // 前回のフォルダを開くには Chrome の許可が要る（タブを閉じると許可が消える）。押してもらって許可を求める
    $('#fgPath').textContent = '📁 ' + fx.gate.name;
    $('#flist').innerHTML = `<button id="fGate" class="gate"></button><div id="fGateSt" class="gst"></div>
      <div class="hint" style="padding:8px 2px">Chrome に「ファイルの表示とコピーを許可しますか？」と聞かれたら「許可する」を押してください（アプリを閉じるまでの間、1回だけです）。</div>
      ${fx.gateDenied ? `<button id="fGatePick" class="gate2"></button><div class="hint" style="padding:6px 2px">フォルダを選ぶ画面で、同じフォルダを選んで「このフォルダを使用」を押すと開きます。</div>` : ''}`;
    if (fx.gateDenied) {
      $('#fGatePick').textContent = `📂 フォルダを選んで開く（「${fx.gate.name}」を選ぶ）`;
      $('#flist').insertAdjacentHTML('beforeend', '<button id="fGateList" class="gate2"></button><div class="hint" style="padding:6px 2px">上でも開けないときに使います。選んだフォルダは覚えません（アプリを閉じるまでの間だけ表示）。</div>');
      $('#fGateList').textContent = '📂 今だけ開く（別の方法でフォルダを選ぶ）';
    }
    $('#fGate').textContent = `📁「${fx.gate.name}」の動画一覧を表示する`;
    return;
  }
  // パンくず: 登録フォルダから今いるフォルダまで。途中の名前を押すとその階層へ戻る
  const crumbs = [fx.rootName, ...fx.stack.map(s => s.name)];
  // 登録フォルダより上（内部ストレージ内のどこか）はブラウザの制限で分からないので「…」で示す
  const path = $('#fgPath'); path.innerHTML = '📁 <span class="crumbLbl">内部ストレージ › … ›</span> ';
  crumbs.forEach((name, depth) => {
    if (depth) path.append(' › ');
    const s = document.createElement('span'); s.textContent = name; s.dataset.depth = depth;
    s.className = depth < crumbs.length - 1 ? 'crumb' : 'crumb cur';
    path.append(s);
  });
  const list = $('#flist');
  let h = fx.stack.length ? '<div class="frow up" data-up>⬆ ひとつ上のフォルダへ</div>' : '';
  if (!fx.entries.length) h += '<div class="hint" style="padding:10px">このフォルダには動画ファイルがありません</div>';
  h += fx.entries.map((e, i) => e.dir
    ? `<div class="frow${i === fx.sel ? ' sel' : ''}" data-ei="${i}"><span class="fn"></span><span class="fs">フォルダ</span></div>`
    : `<div class="frow${i === fx.sel ? ' sel' : ''}" data-ei="${i}"><span class="fn"></span><span class="fs"></span><button data-to="A">A へ</button><button data-to="B">B へ</button></div>`).join('');
  list.innerHTML = h;
  $$('.frow[data-ei]', list).forEach(row => {
    const e = fx.entries[+row.dataset.ei];
    $('.fn', row).textContent = (e.dir ? '📁 ' : '🎞 ') + e.name;
    if (!e.dir) {
      const setSize = f => { $('.fs', row).textContent = fmtSize(f.size); };
      if (e.file) setSize(e.file); else e.h.getFile().then(setSize).catch(() => { });
    }
  });
}
async function openEntry(i, deckName) {
  const e = fx.entries[i]; if (!e) return;
  fx.sel = i;
  if (e.dir) { fx.stack.push(e); await loadEntries(); renderFiles(); return; }
  let file = e.file;
  if (!file) { try { file = await e.h.getFile(); } catch (err) { toast('ファイルを開けませんでした', 3000); return; } }
  deckOf(deckName || 'A').loadFile(file);
  renderFiles();
  window.scrollTo({ top: 0, behavior: 'smooth' }); // 読み込んだらデッキの位置へ戻る
}
$('#flist').addEventListener('click', async e => {
  if (e.target.closest('#fGate')) flog('「表示する」が押されました');
  if (e.target.closest('#fGate')) { if (fx.gate) openFav(fx.gate, false); return; }
  if (e.target.closest('#fGatePick')) { flog('「フォルダを選んで開く」'); $('#fAdd').click(); return; }
  if (e.target.closest('#fGateList')) { flog('「今だけ開く」'); $('#fDir').click(); return; } // お気に入り追加と同じ流れ（登録済みならそのまま開く）
  if (e.target.closest('[data-up]')) { fx.stack.pop(); await loadEntries(); renderFiles(); return; }
  const row = e.target.closest('.frow[data-ei]'); if (!row) return;
  openEntry(+row.dataset.ei, e.target.dataset.to);
});
$('#fgPath').addEventListener('click', async e => {
  const s = e.target.closest('.crumb'); if (!s || s.classList.contains('cur')) return;
  fx.stack = fx.stack.slice(0, +s.dataset.depth); await loadEntries(); renderFiles();
});
// お気に入りフォルダを追加（選んだフォルダを登録して、そのまま中身を表示する）
$('#fAdd').addEventListener('click', async () => {
  if (!canKeepFolders) { $('#fDir').click(); return; } // 覚えられないブラウザでは、今だけ表示する
  let h;
  flog('フォルダを選ぶ画面を開きます');
  try { h = await window.showDirectoryPicker({ id: 'ytdj-video', mode: 'read' }); flog('選ばれました: ' + h.name); }
  catch (err) { flog('フォルダ選択: ' + err.name); if (err.name !== 'AbortError') toast('フォルダを開けませんでした', 3000); return; }
  // 先に中身を表示する（お気に入りの登録で待たされても、一覧はすぐ出るように）
  openFolderHandle(h, true);
  // 登録済みかを調べる。保存してあった古いフォルダ情報は、調べようとすると応答しなくなることがあるので、
  // 1.5 秒で見切り、同じ名前なら新しく選んだフォルダ情報で置き換える
  flog('お気に入りを確認中');
  const favs = await withTO(favList(), 3000);
  let fav = null, replace = false;
  for (const f of (Array.isArray(favs) ? favs : [])) {
    let same = false;
    try { same = await withTO(f.handle.isSameEntry(h), 1500); } catch (e) { }
    if (same === true) { fav = f; break; }
    if (same === 'timeout' && f.name === h.name) { fav = f; replace = true; break; }
  }
  try {
    if (fav && replace) { await withTO(favTx('readwrite', st => st.put({ id: fav.id, name: h.name, handle: h })), 3000); flog('お気に入りの情報を新しくしました'); }
    else if (fav) flog('登録済みのフォルダです');
    else {
      const id = await withTO(favTx('readwrite', st => st.add({ name: h.name, handle: h })), 3000);
      fav = { id, name: h.name, handle: h };
      toast(`「${h.name}」をお気に入りに追加しました`, 2500); flog('お気に入りに追加しました');
    }
  } catch (err) { flog('お気に入りの保存でエラー: ' + err.name); }
  if (fav && fav.id != null && fav.id !== 'timeout') { S.lastFav = fav.id; save(); }
  renderFavs();
});
function openFileList(files, hasRoot) {
  flog(`今だけ開く: ${files.length} 個のファイル`);
  if (!files.length) return;
  fx.mode = 'list'; fx.files = files; fx.hasRoot = hasRoot; fx.stack = []; fx.root = null;
  fx.rootName = hasRoot ? (files[0].webkitRelativePath || '').split('/')[0] || '選んだフォルダ' : '選んだファイル';
  loadEntries().then(showFiles);
}
$('#fDir').addEventListener('change', e => { openFileList([...e.target.files], true); e.target.value = ''; });
/* ---------- クラウドへのリンク（中身は読めないので、Web ページ／アプリを開くだけ） ---------- */
function renderCloudLinks() {
  const ul = $('#clinks');
  if (!S.cloudLinks.length) { ul.innerHTML = '<li class="hint">リンクはありません。</li>'; return; }
  ul.innerHTML = S.cloudLinks.map((l, i) => `<li data-li="${i}"><span class="t"></span><button data-del>×</button></li>`).join('');
  $$('li[data-li]', ul).forEach((li, i) => { $('.t', li).textContent = '☁ ' + S.cloudLinks[i].name; });
}
$('#clinks').addEventListener('click', e => {
  const li = e.target.closest('li[data-li]'); if (!li) return;
  const i = +li.dataset.li, l = S.cloudLinks[i];
  if (e.target.hasAttribute('data-del')) {
    if (confirm(`リンク「${l.name}」を消しますか？`)) { S.cloudLinks.splice(i, 1); save(); renderCloudLinks(); }
    return;
  }
  window.open(l.url, '_blank', 'noopener'); // 新しいタブ（または対応アプリ）で開く。戻るときは画面の端からスワイプ
});
renderCloudLinks();

$('#segF').addEventListener('click', async () => {
  flog('ファイルタブ'); setListMode('file'); await withTO(renderFavs(), 4000); flog(`お気に入り ${favCache.length} 件`); renderFiles();
  // 前回開いていた登録フォルダの中身を、デッキA の下に表示しておく
  // すでに許可があればすぐ表示し、無ければ「表示する」ボタンを出す（タブを押したときに勝手に許可を求めると、
  // 許可の画面が出ないまま失敗して何も表示されないことがある）
  if (!fx.mode) {
    const f = favCache.find(x => x.id === S.lastFav) || favCache[0];
    if (f) {
      let p = 'prompt'; try { p = await withTO(f.handle.queryPermission({ mode: 'read' }), 3000); } catch (err) { flog('確認でエラー: ' + err.name); } flog('前回のフォルダの許可: ' + p);
      if (p === 'granted') openFav(f, false); else { fx.gate = f; renderFiles(); }
    }
  }
});




const decodeHtml = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
function isoDur(s) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(s || ''); if (!m) return '';
  const h = +(m[1] || 0), mi = +(m[2] || 0), se = +(m[3] || 0);
  return h ? `${h}:${String(mi).padStart(2, '0')}:${String(se).padStart(2, '0')}` : `${mi}:${String(se).padStart(2, '0')}`;
}
async function ytApi(path, params) {
  const u = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  for (const [k, v] of Object.entries({ ...params, key: S.settings.ytKey })) u.searchParams.set(k, v);
  let r;
  try { r = await fetch(u); } catch (e) { throw new Error('通信できませんでした（ネット接続を確認してください）'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const reason = j.error?.errors?.[0]?.reason || j.error?.status || String(r.status);
    const msg = {
      quotaExceeded: '今日の検索回数の上限に達しました（日本時間の午後4〜5時ごろにリセット）',
      keyInvalid: 'API キーが正しくありません（設定を確認してください）',
      badRequest: 'API キーが正しくありません（設定を確認してください）',
      INVALID_ARGUMENT: 'API キーが正しくありません（設定を確認してください）',
      accessNotConfigured: 'YouTube Data API v3 が有効になっていません',
      SERVICE_DISABLED: 'YouTube Data API v3 が有効になっていません',
      forbidden: 'このサイトからのキーの使用が許可されていません（キーの制限を確認してください）',
      PERMISSION_DENIED: 'このサイトからのキーの使用が許可されていません（キーの制限を確認してください）',
    }[reason] || `検索エラー（${reason}）`;
    throw new Error(msg);
  }
  return j;
}
async function runSearch(more = false) {
  if (srch.busy) return;
  if (!more) {
    const q = $('#qIn').value.trim(); if (!q) return;
    // URL が入力されたら検索せずに履歴へ入れる
    const id = parseYouTubeId(q);
    if (id && /youtu|^[\w-]{11}$/.test(q)) {
      $('#qIn').value = '';
      const A = deckOf('A');
      if (A.playing) { addHistory(id, ''); histSel = 0; setListMode('hist'); renderHist(); toast('デッキA が再生中なので履歴に入れました（A を押すと読み込みます）', 3000); }
      else { loadInto(A, { id, title: '' }); toast('デッキA に読み込みました', 2000); }
      return;
    }
    if (!S.settings.ytKey) { openYouTubeSearch(q); return; }
    Object.assign(srch, { q, items: [], next: null, sel: 0 });
  }
  srch.busy = true; setListMode('srch'); renderSrch();
  try {
    const p = { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '25', q: srch.q, regionCode: 'JP', relevanceLanguage: 'ja' };
    if (more && srch.next) p.pageToken = srch.next;
    const r = await ytApi('search', p);
    const items = (r.items || []).filter(x => x.id?.videoId).map(x => ({
      id: x.id.videoId, title: decodeHtml(x.snippet.title), ch: decodeHtml(x.snippet.channelTitle || ''),
      thumb: x.snippet.thumbnails?.medium?.url || x.snippet.thumbnails?.default?.url || '', dur: '',
    }));
    if (items.length) { // 長さは別 API で取得（消費はごくわずか）
      try {
        const d = await ytApi('videos', { part: 'contentDetails', id: items.map(v => v.id).join(',') });
        const m = Object.fromEntries((d.items || []).map(v => [v.id, isoDur(v.contentDetails?.duration)]));
        items.forEach(v => v.dur = m[v.id] || '');
      } catch (e) { }
    }
    srch.items.push(...items); srch.next = r.nextPageToken || null;
  } catch (e) { toast(e.message, 5000); }
  srch.busy = false; renderSrch();
}
function openYouTubeSearch(q) {
  const path = `www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  const a = document.createElement('a');
  if (/Android/i.test(navigator.userAgent)) {
    // YouTube アプリで開く（入っていなければブラウザで開く）
    a.href = `intent://${path}#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=${encodeURIComponent('https://' + path)};end`;
  } else { a.href = `https://${path}`; a.target = '_blank'; a.rel = 'noopener'; }
  a.click();
  toast('気に入った動画は「共有」→「YT DJ」か、「共有」→「コピー」してから戻ってきてください', 5000);
}
function updateSearchPlaceholder() {
  $('#qIn').placeholder = '検索ワード または URL'; // 長いと欄に収まらず切れるので短くする
}
$('#searchForm').addEventListener('submit', e => { e.preventDefault(); $('#qIn').blur(); runSearch(); });

function loadInto(deck, item) {
  if (!item) return;
  addHistory(item.id, item.title || '');
  deck.load(item.id);
}
function browse(delta) {
  const dir = delta > 0 ? 1 : -1;
  if (listMode === 'file') {
    if (!fx.entries.length) return;
    fx.sel = Math.max(0, Math.min(fx.entries.length - 1, fx.sel + dir)); renderFiles();
    const e = fx.entries[fx.sel]; toast((e.dir ? '📁 ' : '🎞 ') + e.name, 1500);
    return;
  }
  if (listMode === 'chan') {
    if (!chan.sel) { if (!S.channels.length) return; chan.listSel = Math.max(0, Math.min(S.channels.length - 1, chan.listSel + dir)); const c = S.channels[chan.listSel]; toast(`チャンネル: ${c.name || c.id}（LOAD で開く）`, 1500); return; }
    const v = chan.vids[chan.sel] || []; if (!v.length) return;
    chan.itemSel = Math.max(0, Math.min(Math.min(v.length, chan.shown) - 1, chan.itemSel + dir));
    renderGrid();
    const id = v[chan.itemSel]; toast(`${chan.itemSel + 1}. ${titleCache[id] ? titleCache[id].title : id}`, 1500);
    return;
  }
  if (listMode === 'srch') {
    if (!srch.items.length) return;
    srch.sel = Math.max(0, Math.min(srch.items.length - 1, srch.sel + dir)); renderSrch();
    const li = $(`#srch li[data-i="${srch.sel}"]`); if (li) li.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (!S.hist.length) return;
  histSel = Math.max(0, Math.min(S.hist.length - 1, histSel + dir));
  renderHist();
  const li = $(`#hist li[data-i="${histSel}"]`); if (li) li.scrollIntoView({ block: 'nearest' });
}
function loadSelected(deck) {
  if (listMode === 'file') { // フォルダなら中へ、ファイルなら読み込む
    const e = fx.entries[fx.sel]; if (!e) return;
    if (!e.dir && deck.playing) { toast(`デッキ${deck.name} は再生中なので読み込みません（止めてから LOAD）`, 3000); return; }
    openEntry(fx.sel, deck.name); return;
  }
  if (listMode === 'chan') { // 一覧ではチャンネルを開き、動画一覧では読み込む
    if (!chan.sel) { const c = S.channels[chan.listSel]; if (c) openChannel(c); return; }
    const id = (chan.vids[chan.sel] || [])[chan.itemSel]; if (!id) return;
    if (deck.playing) { toast(`デッキ${deck.name} は再生中なので読み込みません（止めてから LOAD）`, 3000); return; }
    loadInto(deck, { id, title: titleCache[id] ? titleCache[id].title : '' }); return;
  }
  const item = listMode === 'srch' ? srch.items[srch.sel] : S.hist[histSel];
  if (!item) { toast(listMode === 'srch' ? '検索結果がありません' : '履歴が空です'); return; }
  if (deck.playing) { toast(`デッキ${deck.name} は再生中なので読み込みません（止めてから LOAD）`, 3000); return; }
  loadInto(deck, item);
}

/* ---------- URL 貼り付け・共有 ---------- */
let clipOffer = null;
function offerClip(id) {
  clipOffer = { id };
  const h = S.hist.find(x => x.id === id);
  $('#clipBar .ct').textContent = (h && h.title) || id;
  $('#clipBar').style.display = 'block';
  if (!(h && h.title)) fetchTitle(id);
}
function closeClip() { clipOffer = null; $('#clipBar').style.display = 'none'; }
$('#clipBar').addEventListener('click', e => {
  const k = e.target.dataset.clip; if (!k || !clipOffer) return;
  const id = clipOffer.id; closeClip();
  if (k === 'A' || k === 'B') {
    const d = deckOf(k);
    if (d.playing && !confirm(`デッキ${k} は再生中です。入れ替えますか？`)) { addHistory(id, ''); return; }
    loadInto(d, { id, title: '' });
  } else if (k === 'hist') { addHistory(id, ''); histSel = 0; setListMode('hist'); renderHist(); toast('履歴に追加しました'); }
});
// 画面に戻ってきた時にクリップボードを確認（新しい YouTube リンクがあれば提案）
async function checkClipboard() {
  if (!navigator.clipboard?.readText) return;
  let text;
  try { text = await navigator.clipboard.readText(); } catch (e) { return; }
  const id = parseYouTubeId(text);
  if (!id || !/youtu/.test(text)) return;
  if (id === S.lastClip) return; // 同じリンクは何度も聞かない
  S.lastClip = id; save();
  offerClip(id);
}
let clipCheckAt = 0;
function autoClip() {
  if (document.visibilityState !== 'visible') return;
  const t = Date.now(); if (t - clipCheckAt < 800) return; clipCheckAt = t;
  setTimeout(() => checkClipboard(), 300);
}
document.addEventListener('visibilitychange', autoClip);
window.addEventListener('focus', autoClip);
function handleShared(params) {
  const text = [params.get('url'), params.get('text'), params.get('title')].filter(Boolean).join(' ');
  const id = parseYouTubeId(text); if (!id) return false;
  let title = params.get('title') || '';
  if (/youtu/.test(title)) title = '';
  // デッキA に読み込む（再生中に曲が替わると困るので、そのときは履歴に入れるだけ）
  const A = deckOf('A');
  if (A.playing) {
    const old = S.hist.findIndex(h => h.id === id);
    if (old >= 0) { title = title || S.hist[old].title; S.hist.splice(old, 1); } // 既にあれば先頭へ移す
    addHistory(id, title); histSel = 0; setListMode('hist'); renderHist();
    toast('デッキA が再生中なので、共有された動画は履歴の先頭に入れました（A を押すと読み込みます）', 4000);
  } else {
    loadInto(A, { id, title });
    toast('共有された動画をデッキA に読み込みました', 2500);
  }
  return true;
}
if (handleShared(new URLSearchParams(location.search))) history.replaceState(null, '', location.pathname);
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(p => { if (p.targetURL) handleShared(new URL(p.targetURL).searchParams); });
}

/* ---------- ミキサー（画面） ---------- */
for (const n of DECK_NAMES) {
  const el = $(`#vol${n}`); el.value = Math.round((S.vol[n] ?? 1) * 1000);
  el.addEventListener('input', () => deckOf(n).setVolume(el.value / 1000));
}
$('#xfader').value = Math.round(S.xf * 1000);
$('#xfader').addEventListener('input', () => setXf($('#xfader').value / 1000, true));
function setXf(v, fromUi) { S.xf = v; if (!fromUi) $('#xfader').value = Math.round(v * 1000); applyVolumes(); save(); }

/* ---------- MIDI ---------- */
let midi = null;
const monitorLines = [];
function keyLabel(k) {
  const [ty, ch, n] = k.split(':');
  return ty === 'n' ? `Note ch${+ch + 1} #${n}` : ty === 'c' ? `CC ch${+ch + 1} #${n}` : `PitchBend ch${+ch + 1}`;
}
async function initMidi() {
  if (!navigator.requestMIDIAccess) { setMidiStatus(false, 'このブラウザは MIDI 非対応です（Android 版 Chrome を使ってください）'); return; }
  try {
    // 前の接続の受け口を外す（外さないと、探し直すたびに同じ信号が2回、3回と届くようになる）
    if (midi) { try { midi.onstatechange = null; for (const i of midi.inputs.values()) i.onmidimessage = null; } catch (err) { } }
    midi = await navigator.requestMIDIAccess({ sysex: false });
    midi.onstatechange = () => bindInputs();
    midiDenied = false; $('#midiName').classList.remove('retry'); bindInputs(); // 見つからない場合は bindInputs が押せる表示に戻す
  } catch (e) {
    midiDenied = true;
    // Chrome の設定でブロックされているか（確認を何度も閉じると自動で断られるようになる）
    let blocked = false;
    try { blocked = (await navigator.permissions.query({ name: 'midi' })).state === 'denied'; } catch (err) { }
    setMidiStatus(false, blocked ? 'MIDI がブロックされています（ここを押すと直し方）' : 'MIDI が許可されていません（ここを押すと再試行）');
    $('#midiName').classList.add('retry');
    midiBlocked = blocked;
  }
}
let midiDenied = false, midiBlocked = false, midiNoDevice = false;
// 許可されなかったときは、表示を押すともう一度許可を求める（ブロック中は設定の場所を案内）
$('#midiName').addEventListener('click', () => {
  if (midiNoDevice && !midiDenied) { toast('コントローラーを探しています…', 1500); midi = null; initMidi(); return; } // 刺し直したあとに探し直す
  if (!midiDenied) return;
  if (midiBlocked) toast('Chrome の「⋮」→「設定」→「サイトの設定」→「MIDI デバイスの制御」で、このサイトを「許可」にしてから、アプリを開き直してください', 8000);
  else initMidi();
});
/* Hercules DJControl Mix Ultra 用の標準割り当て（2026-11-08 に実機の信号を採取。詳細は mixultra-midi.md） */
const MIXULTRA_PRESET_VER = 'mixultra-v3'; // v2: LOOP モードのパッド5・6 に ±3秒を追加 / v3: SHIFT＋CUE＝SET、SHIFT＋PLAY＝↶
function mixUltraPreset() {
  const m = {};
  m['n:1:4'] = { t: 'shift' }; m['n:2:4'] = { t: 'shift' };
  m['c:0:0'] = { t: 'xfader' };
  m['c:0:1'] = { t: 'browse', rel: 'twos' };
  m['n:0:0'] = { t: 'A.load' };                       // ブラウズの押し込み → デッキA に読み込む
  for (const [d, ch, padCh, shiftCh] of [['A', 1, 6, 4], ['B', 2, 7, 5]]) {
    m[`n:${ch}:7`] = { t: `${d}.play` };
    m[`n:${ch}:6`] = { t: `${d}.cue` };
    m[`n:${ch}:13`] = { t: `${d}.load` };
    m[`n:${shiftCh}:6`] = { t: `${d}.cueSet` };  // SHIFT＋CUE（SHIFT 中は別チャンネルで送る場合）
    m[`n:${shiftCh}:7`] = { t: `${d}.cueJump` }; // SHIFT＋PLAY
    m[`c:${ch}:0`] = { t: `${d}.volume` };
    m[`c:${ch}:8`] = { t: `${d}.pitch` };
    m[`c:${ch}:10`] = { t: `${d}.jog`, rel: 'twos' };    // ジョグ天面
    m[`c:${ch}:9`] = { t: `${d}.jog`, rel: 'twos' };     // ジョグ側面
    m[`c:${shiftCh}:10`] = { t: `${d}.jogFast`, rel: 'twos' }; // SHIFT＋ジョグ天面
    for (let i = 0; i < 8; i++) {
      m[`n:${padCh}:${i}`] = { t: `${d}.hc${i + 1}` };        // HOT CUE モードのパッド
      m[`n:${padCh}:${i + 8}`] = { t: `${d}.hcDel${i + 1}` }; // SHIFT＋パッド → ホットキュー削除
    }
    // LOOP モードのパッド1〜6: ループ IN / ループ OUT・解除 / 10秒戻る / 10秒進む / 3秒戻る / 3秒進む
    m[`n:${padCh}:16`] = { t: `${d}.loopIn` }; m[`n:${padCh}:17`] = { t: `${d}.loopOut` };
    m[`n:${padCh}:18`] = { t: `${d}.back` }; m[`n:${padCh}:19`] = { t: `${d}.fwd` };
    m[`n:${padCh}:20`] = { t: `${d}.back3` }; m[`n:${padCh}:21`] = { t: `${d}.fwd3` }; // パッド5・6: 3秒戻る／進む
  }
  return m;
}
function applyMixUltraPreset(silent) {
  if (Object.keys(S.map).length && !S.mapPreset) S.mapBackup = S.map; // 自分で学習した割り当ては念のため残す（専用割り当ての版上げでは上書きしない）
  S.map = mixUltraPreset(); S.hwKeys = {}; S.mapPreset = MIXULTRA_PRESET_VER; S.settings.pitchInvert = false;
  save(); refreshLeds();
  if (!silent) toast('Mix Ultra 用の割り当てを読み込みました（学習の操作は不要です）', 3500);
}
function bindInputs() {
  if (!midi) return;
  const ins = [...midi.inputs.values()], outs = [...midi.outputs.values()];
  for (const i of ins) i.onmidimessage = onMidi;
  const live = ins.filter(i => i.state === 'connected');
  if (live.some(i => /DJControl Mix Ultra/i.test(i.name)) && S.mapPreset !== MIXULTRA_PRESET_VER) applyMixUltraPreset();
  setMidiStatus(live.length > 0, live.length ? live.map(i => i.name).join(', ') : 'コントローラーが見つかりません（ここを押すと探し直す）');
  midiNoDevice = !live.length; $('#midiName').classList.toggle('retry', midiNoDevice);
  $('#midiList').textContent = `入力: ${live.map(i => i.name).join(', ') || 'なし'} ／ 出力: ${outs.filter(o => o.state === 'connected').map(o => o.name).join(', ') || 'なし'}`;
  refreshLeds();
}
function setMidiStatus(ok, text) { $('#midiDot').classList.toggle('ok', ok); $('#midiName').textContent = text; }

// 同じ信号が別の受け口から重ねて届いたら1回分だけ使う（USB と Bluetooth の両方でつながっている場合や、
// 接続をやり直して受け口が二重になった場合に、PLAY が2回押された扱いになって止まらなくなるのを防ぐ）
const recentIn = [];
function isDupMidi(e) {
  if (!e.target) return false;
  const sig = Array.from(e.data).join(','), ts = e.timeStamp || performance.now();
  while (recentIn.length && ts - recentIn[0].ts > 60) recentIn.shift();
  const dup = recentIn.some(r => r.sig === sig && r.src !== e.target);
  if (!dup) recentIn.push({ sig, ts, src: e.target });
  else if (!midiDupWarned) { midiDupWarned = true; monitorLines.unshift('（同じ信号が2つの受け口から届いたので、片方を無視しています）'); }
  return dup;
}
let midiDupWarned = false;
function onMidi(e) {
  if (isDupMidi(e)) return;
  const [st, d1, d2 = 0] = e.data;
  const type = st & 0xF0, ch = st & 0x0F;
  let key, val;
  if (type === 0x90 || type === 0x80) { key = `n:${ch}:${d1}`; val = type === 0x80 ? 0 : d2; }
  else if (type === 0xB0) { key = `c:${ch}:${d1}`; val = d2; }
  else if (type === 0xE0) { key = `p:${ch}`; val = ((d2 << 7) | d1) / 16383 * 127; }
  else return;
  if (diag.learn && hwLearnFeed(key, val)) return; // 割り当て図の「操作して覚える」
  let b = S.map[key];
  const isBtn = key[0] === 'n' && b && TMAP[b.t]?.kind === 'button';
  if (isBtn && val <= 0 && key in pressedB) { b = pressedB[key]; delete pressedB[key]; } // 離したときは、押したときと同じ機能へ送る
  else { const red = shiftRedirect(key); if (red !== undefined) b = red; if (isBtn && val > 0) pressedB[key] = b; }
  monitorLines.unshift(`${keyLabel(key)}  値=${Math.round(val)}${shiftHeld ? '  [SHIFT中]' : ''}${b ? '  → ' + TMAP[b.t]?.label : '  → 割り当てなし'}`);
  if (monitorLines.length > 16) monitorLines.length = 16;
  if ($('#settings').open) $('#monitor').textContent = monitorLines.join('\n');
  if (learn) { learnFeed(key, val); return; }
  if (b) dispatch(b, val);
  hwHit(key, val);
  // 押した結果（再生中か止まっているか）を少し後にモニターへ書く（不具合の調査用）
  if (b && key[0] === 'n' && val > 0 && b.t.includes('.')) {
    const d = deckOf(b.t.split('.')[0]);
    setTimeout(() => {
      monitorLines.unshift(`   結果: デッキ${d.name} ${d.playing ? '再生中' : '停止中'}${d.cuePreview ? '（CUE 試し聴き中）' : ''}${d.playLatch ? '（PLAY 保持）' : ''}`);
      if (monitorLines.length > 16) monitorLines.length = 16;
      if ($('#settings').open) $('#monitor').textContent = monitorLines.join('\n');
    }, 700);
  }
}
const pressedB = {}; // 押したときに使った割り当て（SHIFT を先に離しても、離す信号は同じ機能へ届ける）
function dispatch(b, val) {
  const t = TMAP[b.t]; if (!t) return;
  const [dn, act] = b.t.includes('.') ? b.t.split('.') : [null, b.t];
  const deck = dn && deckOf(dn);
  if (t.kind === 'button') {
    const pressed = val > 0;
    if (act === 'shift') { shiftHeld = pressed; return; }
    if (act.startsWith('hcDel')) { if (pressed) deck.deleteHotcue(+act.slice(5) - 1); return; }
    if (act.startsWith('hc')) { if (pressed) deck.hotcue(+act.slice(2) - 1); return; }
    deck.button(act, pressed);
  } else if (t.kind === 'abs') {
    const v = val / 127;
    if (act === 'xfader') setXf(v);
    else if (act === 'volume') deck.setVolume(v);
    else if (act === 'pitch') deck.setPitch((S.settings.pitchInvert ? 0.5 - v : v - 0.5) * 2);
  } else {
    const d = b.rel === 'offset' ? val - 64 : (val < 64 ? val : val - 128);
    if (act === 'jog') deck.jog(d * (shiftHeld ? S.settings.jogFastMul : 1));
    else if (act === 'jogFast') deck.jog(d * S.settings.jogFastMul);
    else if (act === 'browse') browse(d);
  }
}

/* --- ランプ（LED）へのフィードバック --- */
function sendLed(target, on) {
  if (!midi || !S.settings.led) return;
  for (const [k, b] of Object.entries(S.map)) {
    if (b.t !== target) continue;
    const [ty, ch, n] = k.split(':');
    const msg = ty === 'n' ? [0x90 | ch, +n, on ? 127 : 0] : ty === 'c' ? [0xB0 | ch, +n, on ? 127 : 0] : null;
    if (!msg) continue;
    for (const o of midi.outputs.values()) { try { if (o.state === 'connected') o.send(msg); } catch (e) { } }
  }
}
function refreshLeds() {
  if (!midi || !S.settings.led) return;
  for (const d of decks) {
    sendLed(`${d.name}.play`, d.playing);
    sendLed(`${d.name}.cue`, !!d.videoId && !d.playing);
    sendLed(`${d.name}.loopOut`, d.loop.on);
    d.hc.forEach((c, i) => sendLed(`${d.name}.hc${i + 1}`, c != null));
  }
}
let lastPlaying = {};
setInterval(() => { // 再生状態が変わった時だけランプ更新
  for (const d of decks) if (lastPlaying[d.name] !== d.playing) {
    lastPlaying[d.name] = d.playing; refreshLeds();
    if (d.name === 'B' && S.settings.bMode === 'hide') { applyVideoSize(); if (d.playing) toast('デッキB が再生中なので表示しました', 2000); }
  }
}, 200);

/* --- 学習 --- */
let learn = null; // {target, msgs, timer, done}
function startLearn(target, done) {
  cancelLearn();
  learn = { target, msgs: [], timer: null, done };
}
function cancelLearn() { if (learn) clearTimeout(learn.timer); learn = null; }
function learnFeed(key, val) {
  const kind = TMAP[learn.target.split('#')[0]].kind;
  if (kind === 'button') { if (val > 0) finishLearn(key); return; }
  if (key[0] === 'n') return; // フェーダー/ジョグ学習中はノート（ジョグのタッチ等）を無視
  learn.msgs.push({ key, val });
  if (!learn.timer) learn.timer = setTimeout(resolveLearn, 700);
}
function resolveLearn() {
  if (!learn) return;
  const cnt = {}, vals = {};
  for (const m of learn.msgs) { cnt[m.key] = (cnt[m.key] || 0) + 1; (vals[m.key] ||= []).push(m.val); }
  let keys = Object.keys(cnt).filter(k => { // 14bit の下位バイト (CC 32-63) は上位側を採用
    const [ty, ch, n] = k.split(':');
    return !(ty === 'c' && +n >= 32 && +n < 64 && cnt[`c:${ch}:${+n - 32}`]);
  });
  keys.sort((a, b) => cnt[b] - cnt[a]);
  const key = keys[0];
  const kind = TMAP[learn.target.split('#')[0]].kind;
  const rel = kind === 'rel' ? (vals[key].some(v => v >= 56 && v <= 72) ? 'offset' : 'twos') : undefined;
  finishLearn(key, rel);
}
function finishLearn(key, rel) {
  const tid = learn.target.split('#')[0], done = learn.done;
  cancelLearn();
  const already = S.map[key] && S.map[key].t === tid;
  S.map[key] = rel ? { t: tid, rel } : { t: tid };
  save(); refreshLeds();
  done && done(key, already);
}

/* ---------- 設定画面 ---------- */
function renderMapTable() {
  const rows = TARGETS.map(t => {
    const keys = Object.entries(S.map).filter(([, b]) => b.t === t.id).map(([k]) => keyLabel(k));
    const learning = learn && learn.target === t.id;
    return `<tr data-t="${t.id}" class="${learning ? 'learning' : ''}"><td>${t.label}</td><td>${learning ? '…操作してください' : (keys.join(' / ') || '未割り当て')}</td>
      <td style="white-space:nowrap"><button data-learn>学習</button> <button data-clr>消去</button></td></tr>`;
  });
  $('#mapTbl').innerHTML = rows.join('');
}
$('#mapTbl').addEventListener('click', e => {
  const tr = e.target.closest('tr'); if (!tr) return;
  const tid = tr.dataset.t;
  if (e.target.hasAttribute('data-learn')) {
    if (learn && learn.target === tid) { cancelLearn(); renderMapTable(); return; }
    startLearn(tid, key => { toast(`${TMAP[tid].label} ← ${keyLabel(key)}`); renderMapTable(); });
    renderMapTable();
  } else if (e.target.hasAttribute('data-clr')) {
    for (const [k, b] of Object.entries(S.map)) if (b.t === tid) delete S.map[k];
    save(); renderMapTable();
  }
});
function openSettings() {
  $('#appVer').textContent = `バージョン ${APP_VERSION}`;
  $('#optRange').value = String(S.settings.pitchRange);
  $('#optInvert').checked = S.settings.pitchInvert;
  $('#optJog').value = S.settings.jogSens;
  $('#optJogFast').value = String(S.settings.jogFastMul);
  $('#optLed').checked = S.settings.led;
  $('#optKey').value = S.settings.ytKey || '';
  $('#optBMode').value = S.settings.bMode;
  $('#monitor').textContent = monitorLines.join('\n') || '（コントローラーを操作するとここに表示されます）';
  renderMapTable(); $('#settings').showModal(); renderHw();
}
$('#btnSettings').addEventListener('click', openSettings);
$('#btnCloseSettings').addEventListener('click', () => { cancelLearn(); $('#settings').close(); });
$('#settings').addEventListener('close', () => { cancelLearn(); diag.learn = null; });
$('#optRange').addEventListener('change', e => { S.settings.pitchRange = +e.target.value; decks.forEach(d => d.setPitch(d.pitch)); save(); });
$('#optInvert').addEventListener('change', e => { S.settings.pitchInvert = e.target.checked; save(); });
$('#optJog').addEventListener('change', e => { const v = +e.target.value; if (v > 0) { S.settings.jogSens = v; save(); } });
$('#optJogFast').addEventListener('change', e => { S.settings.jogFastMul = +e.target.value; save(); });
$('#optLed').addEventListener('change', e => { S.settings.led = e.target.checked; save(); refreshLeds(); });
$('#optBMode').addEventListener('change', e => { S.settings.bMode = e.target.value; applyVideoSize(); save(); });
$('#optKey').addEventListener('change', e => { S.settings.ytKey = e.target.value.trim(); save(); if (S.settings.ytKey) toast('API キーを保存しました'); updateSearchPlaceholder(); });
$('#btnReconnect').addEventListener('click', initMidi);
$('#btnClearMap').addEventListener('click', () => { if (confirm('割り当てをすべて消去しますか？')) { S.map = {}; save(); renderMapTable(); } });
$('#btnExport').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ map: S.map, settings: { ...S.settings, ytKey: undefined } }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ytdj-mapping.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
$('#btnImport').addEventListener('click', () => $('#fileImport').click());
$('#fileImport').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    if (o.map) S.map = o.map; if (o.settings) { delete o.settings.ytKey; Object.assign(S.settings, o.settings); }
    save(); openSettings(); toast('読み込みました');
  } catch (err) { toast('ファイルを読めませんでした'); }
  e.target.value = '';
});

$('#btnMixUltra').addEventListener('click', () => {
  if (confirm('Mix Ultra の標準の割り当てに戻しますか？（自分で変えた割り当ては置き換わります）')) { applyMixUltraPreset(); renderMapTable(); renderHw(); }
});
/* ---------- 割り当て図（Mix Ultra の並びを描いた図。写真は使わず自前で描く） ----------
   図の部品（パーツ）ごとに「層」（通常／SHIFT／パッドのモード）と MIDI 信号を持つ。
   信号は 2026-11-08 に実機で採取したもの。guess: true は未採取で、Hercules の並び方からの推定。 */
const PADMODES = [['hc', 'HOT CUE', 0], ['lp', 'LOOP', 16], ['fx', 'FX', 32], ['nm', 'NEURAL MIX', 48]];
const HW = (() => {
  const P = [];
  const add = (o) => { o.rows = o.rows || []; o.rows.forEach(r => { r.rid = `${o.id}/${r.id}`; r.part = o; }); P.push(o); };
  for (const [d, ch, padCh, sh, L] of [['A', 1, 6, 4, true], ['B', 2, 7, 5, false]]) {
    const G = L ? { tempo: 15, jog: 95, btn: 20, pad: 100 } : { tempo: 937, jog: 675, btn: 655, pad: 735 };
    add({ id: `${d}tempo`, deck: d, name: 'テンポ', x: G.tempo, y: 40, w: 50, h: 230, shape: 'fader',
      rows: [{ id: 'f', layer: 'n', label: '動かす', key: `c:${ch}:8`, kind: 'abs' }] });
    add({ id: `${d}jog`, deck: d, name: 'ジョグ', x: G.jog, y: 35, w: 240, h: 240, shape: 'jog', rows: [
      { id: 'top', layer: 'n', label: '天面を回す', key: `c:${ch}:10`, kind: 'rel' },
      { id: 'side', layer: 'n', label: '側面を回す', key: `c:${ch}:9`, kind: 'rel' },
      { id: 'stop', layer: 's', label: 'SHIFT を押しながら天面を回す', key: `c:${sh}:10`, kind: 'rel' }] });
    add({ id: `${d}shift`, deck: d, name: 'SHIFT', x: G.btn, y: 318, w: 62, h: 34, shape: 'btn', fixed: true,
      rows: [{ id: 'n', layer: 'n', label: '押す', key: `n:${ch}:4`, kind: 'button' }] });
    for (const [id, name, y, h, note, guessS] of [['sync', 'SYNC', 360, 34, 5, true], ['cue', 'CUE', 402, 42, 6, true], ['play', '▶/❚❚', 452, 50, 7, true]]) {
      add({ id: `${d}${id}`, deck: d, name, x: G.btn, y, w: 62, h, shape: 'btn', rows: [
        { id: 'n', layer: 'n', label: '押す', key: `n:${ch}:${note}`, kind: 'button' },
        { id: 's', layer: 's', label: 'SHIFT を押しながら', key: `n:${sh}:${note}`, kind: 'button', guess: guessS }] });
    }
    PADMODES.forEach(([m, name], i) => add({ id: `${d}mode${m}`, deck: d, name, x: G.pad + i * 65, y: 318, w: 58, h: 26, shape: 'mode', mode: m }));
    for (let i = 0; i < 8; i++) {
      const rows = [];
      for (const [m, mname, base] of PADMODES) {
        rows.push({ id: m, layer: m, label: `${mname} モード`, key: `n:${padCh}:${base + i}`, kind: 'button', guess: m !== 'hc' && m !== 'lp' });
        rows.push({ id: m + 'S', layer: m + 'S', label: `${mname} モードで SHIFT を押しながら`, key: `n:${padCh}:${base + 8 + i}`, kind: 'button', guess: m !== 'hc' });
      }
      add({ id: `${d}pad${i + 1}`, deck: d, name: `パッド${i + 1}`, x: G.pad + (i % 4) * 65, y: 352 + Math.floor(i / 4) * 78, w: 58, h: 72, shape: 'pad', rows });
    }
    add({ id: `${d}vol`, deck: d, name: '音量', x: L ? 380 : 580, y: 318, w: 40, h: 170, shape: 'fader',
      rows: [{ id: 'f', layer: 'n', label: '動かす', key: `c:${ch}:0`, kind: 'abs' }] });
    add({ id: `${d}load`, deck: d, name: L ? '1' : '2', x: L ? 418 : 532, y: 14, w: 50, h: 30, shape: 'btn', rows: [
      { id: 'n', layer: 'n', label: '押す', key: `n:${ch}:13`, kind: 'button' },
      { id: 's', layer: 's', label: 'SHIFT を押しながら', key: `n:${sh}:13`, kind: 'button', guess: true }] });
    const kx = L ? 372 : 588;
    add({ id: `${d}high`, deck: d, name: 'HIGH', x: kx, y: 58, w: 40, h: 40, shape: 'knob', unused: true });
    add({ id: `${d}mid`, deck: d, name: 'MID', x: kx, y: 118, w: 40, h: 40, shape: 'knob', unused: true });
    add({ id: `${d}low`, deck: d, name: 'LOW', x: kx, y: 178, w: 40, h: 40, shape: 'knob', unused: true });
    add({ id: `${d}filter`, deck: d, name: 'FILTER', x: kx, y: 248, w: 40, h: 40, shape: 'knob', unused: true });
    add({ id: `${d}phones`, deck: d, name: '🎧', x: L ? 432 : 524, y: 250, w: 44, h: 38, shape: 'btn', rows: [ // ヘッドホン（CUE）ボタン。信号は Hercules の並びからの推定（LOAD #13 の隣の #12）
      { id: 'n', layer: 'n', label: '押す', key: `n:${ch}:12`, kind: 'button', guess: true },
      { id: 's', layer: 's', label: 'SHIFT を押しながら', key: `n:${sh}:12`, kind: 'button', guess: true }] });
  }
  add({ id: 'browse', name: 'ブラウズ', x: 470, y: 50, w: 60, h: 60, shape: 'knob', rows: [
    { id: 'turn', layer: 'n', label: '回す', key: 'c:0:1', kind: 'rel' },
    { id: 'push', layer: 'n', label: '押し込む', key: 'n:0:0', kind: 'button' }] });
  add({ id: 'neural', name: 'NEURAL MIX', x: 462, y: 128, w: 76, h: 44, shape: 'knob', unused: true });
  add({ id: 'master', name: 'MASTER', x: 475, y: 188, w: 50, h: 44, shape: 'knob', unused: true });
  add({ id: 'xfader', name: 'クロスフェーダー', x: 430, y: 455, w: 140, h: 44, shape: 'fader',
    rows: [{ id: 'f', layer: 'n', label: '動かす', key: 'c:0:0', kind: 'abs' }] });
  return P;
})();
const HWROWS = HW.flatMap(p => p.rows);
const hwKey = r => (S.hwKeys && S.hwKeys[r.rid]) || r.key;
const diag = { shift: false, mode: { A: 'hc', B: 'hc' }, sel: null, learn: null };

// 機能の短い名前（図の中に書く用）
const SHORT = { play: '再生', cue: 'CUE', cueSet: 'SET', cueJump: '↶', volume: '音量', pitch: 'テンポ', jog: 'ジョグ', jogFast: '速送り',
  loopIn: 'ループIN', loopOut: 'ループOUT', back: '−10秒', fwd: '+10秒', back3: '−3秒', fwd3: '+3秒', load: '読込', shift: 'SHIFT', xfader: 'クロスフェーダー', browse: '曲を選ぶ' };
function shortLabel(tid, deck) {
  const t = TMAP[tid]; if (!t) return '—';
  const [dn, act] = tid.includes('.') ? tid.split('.') : [null, tid];
  let s = SHORT[act] || (act.startsWith('hcDel') ? `キュー${act.slice(5)}消去` : act.startsWith('hc') ? `キュー${act.slice(2)}` : t.label);
  if (dn && dn !== deck) s = `${dn}:${s}`; // 反対側のデッキを動かす割り当ては頭に A: / B: を付ける
  return s;
}
// 図で今見せる層の行
function viewRow(p) {
  if (p.shape === 'pad') return p.rows.find(r => r.layer === diag.mode[p.deck] + (diag.shift ? 'S' : ''));
  return p.rows.find(r => r.layer === (diag.shift ? 's' : 'n')) || p.rows.find(r => r.layer === 'n');
}
function renderHw() {
  if (!$('#settings').open) return;
  $$('#hwShift button').forEach(b => b.classList.toggle('on', (b.dataset.v === 's') === diag.shift));
  const parts = HW.map(p => {
    const r = viewRow(p);
    const b = r && S.map[hwKey(r)];
    let fn = '';
    if (p.unused) fn = ''; // 未使用は点線・灰色で見分ける
    else if (p.fixed) fn = 'SHIFT';
    else if (p.shape === 'mode') fn = '';
    else fn = b ? shortLabel(b.t, p.deck) : '—';
    const cls = ['hwp', p.shape, p.unused ? 'unused' : '', diag.sel === p.id ? 'sel' : '', p.shape === 'mode' && diag.mode[p.deck] === p.mode ? 'on' : '', b ? '' : 'empty'].join(' ');
    return `<button class="${cls}" data-p="${p.id}" style="left:${p.x / 10}%;top:${p.y / 5.2}%;width:${p.w / 10}%;height:${p.h / 5.2}%">` +
      (p.shape === 'mode' || p.unused ? `<b>${p.name}</b>` : fn === p.name ? `<b>${fn}</b>` : `<span class="nm">${p.name}</span>${fn ? `<b>${fn}</b>` : ''}`) + '</button>';
  });
  $('#hw').innerHTML = `<div class="hwlbl" style="left:2%;top:58%">デッキA</div><div class="hwlbl" style="left:65.5%;top:58%">デッキB</div>` + parts.join('');
  renderHwPanel();
}
function renderHwPanel() {
  const el = $('#hwPanel'); const p = HW.find(x => x.id === diag.sel);
  if (!p) { el.innerHTML = '<div class="hint">図の部品を押すと、ここで割り当てを変えられます。コントローラーを操作すると、図の同じ部品が光ります。</div>'; return; }
  const title = `${p.deck ? `デッキ${p.deck} ` : ''}${p.name}`;
  if (p.unused) { el.innerHTML = `<h4>${title}</h4><div class="hint">このアプリでは使いません（YouTube の音は加工できないため）。</div>`; return; }
  if (p.fixed) { el.innerHTML = `<h4>${title}</h4><div class="hint">SHIFT ボタンです（変えられません）。押しながら他のボタンを押すと、図の「SHIFT を押しながら」の割り当てが働きます。</div>`; return; }
  if (p.shape === 'mode') { el.innerHTML = `<h4>${title}</h4><div class="hint">パッドの種類を切り替えるボタンです（切り替えはコントローラー本体が行います）。図のパッドの表示を ${p.name} モードに切り替えました。</div>`; return; }
  const rows = p.rows.map(r => {
    const key = hwKey(r), b = S.map[key];
    const opts = ['<option value="">（なし）</option>'];
    for (const [g, pre] of [['共通', null], ['デッキA', 'A.'], ['デッキB', 'B.']]) {
      const ts = TARGETS.filter(t => t.kind === r.kind && (pre ? t.id.startsWith(pre) : !t.id.includes('.')));
      if (ts.length) opts.push(`<optgroup label="${g}">` + ts.map(t => `<option value="${t.id}"${b && b.t === t.id ? ' selected' : ''}>${t.label}</option>`).join('') + '</optgroup>');
    }
    const learning = diag.learn === r.rid;
    return `<div class="hwrow${learning ? ' learning' : ''}" data-r="${r.rid}"><span class="ly">${r.label}${r.guess && !(S.hwKeys && S.hwKeys[r.rid]) ? ' <span class="hint">（信号は推定）</span>' : ''}</span>
      <select>${opts.join('')}</select>
      <button data-hwlearn>${learning ? '…コントローラーで操作してください（やめる）' : 'コントローラーで操作して覚える'}</button></div>`;
  });
  el.innerHTML = `<h4>${title}</h4>${rows.join('')}<div class="hint">「（信号は推定）」の行は、まだ実機で確かめていません。選んでも効かないときは「コントローラーで操作して覚える」を押してから、その操作をしてください。</div>`;
}
$('#hw').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  const p = HW.find(x => x.id === b.dataset.p);
  if (p.shape === 'mode') diag.mode[p.deck] = p.mode;
  diag.sel = p.id; diag.learn = null; renderHw();
});
$('#hwShift').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; diag.shift = b.dataset.v === 's'; renderHw(); });
$('#hwPanel').addEventListener('change', e => {
  const row = HWROWS.find(r => r.rid === e.target.closest('[data-r]').dataset.r); const key = hwKey(row), v = e.target.value;
  if (!v) delete S.map[key];
  else S.map[key] = row.kind === 'rel' ? { t: v, rel: (S.map[key] && S.map[key].rel) || 'twos' } : { t: v };
  save(); refreshLeds(); renderHw();
});
$('#hwPanel').addEventListener('click', e => {
  if (!e.target.hasAttribute('data-hwlearn')) return;
  const rid = e.target.closest('[data-r]').dataset.r;
  diag.learn = diag.learn === rid ? null : rid; renderHwPanel();
});
// 「操作して覚える」: 次に来た信号をその行の信号にする（割り当て済みの機能は新しい信号へ移す）
function hwLearnFeed(key, val) {
  const row = HWROWS.find(r => r.rid === diag.learn); if (!row) { diag.learn = null; return false; }
  if (row.kind === 'button') { if (key[0] !== 'n' || val <= 0) return true; }
  else { if (key[0] !== 'c') return true; const n = +key.split(':')[2]; if (n >= 32 && n < 64) return true; } // 14bit の下位側は無視
  // SHIFT ボタンそのものは覚えない（SHIFT を押しながらの操作を覚えるとき、先に届く SHIFT の信号を拾わないように）
  if (S.map[key] && S.map[key].t === 'shift') return false;
  const rowName = r => `${r.part.deck ? 'デッキ' + r.part.deck + ' ' : ''}${r.part.name}（${r.label}）`;
  // SHIFT を押しながらでも普通と同じ信号を送るボタン: 信号は変えず、SHIFT 中の切り替え（shiftRedirect）に任せる
  const nRow = row.layer === 's' && row.part.rows.find(x => x.layer === 'n' && x.kind === 'button');
  if (nRow && hwKey(nRow) === key) {
    diag.learn = null; renderHw();
    toast('SHIFT を押しながらでも、普通に押したときと同じ信号でした。「SHIFT を押しながら」の割り当ては、このままで使えます', 4500);
    return true;
  }
  // ほかの部品で使っている信号は覚えない（覚えると、そちらの割り当てを上書きしてしまう）
  const other = HWROWS.find(x => x !== row && hwKey(x) === key);
  if (other) { diag.learn = null; renderHw(); toast(`その信号は ${rowName(other)} で使っているので、覚えませんでした`, 4500); return true; }
  const old = hwKey(row);
  if (old !== key) {
    if (S.map[old]) { S.map[key] = S.map[old]; delete S.map[old]; }
    (S.hwKeys ||= {})[row.rid] = key;
  }
  diag.learn = null; save(); refreshLeds(); renderHw();
  toast(`${row.part.deck ? 'デッキ' + row.part.deck + ' ' : ''}${row.part.name}（${row.label}）の信号を覚えました`, 2500);
  return true;
}
// 2026-11-24d〜e の「操作して覚える」で起きた取り違えを直す（SHIFT や PLAY の信号を別の行で覚えてしまい、
// PLAY が ↶ に置き換わって一時停止できなくなった等）。取り違えた行の覚えた信号を捨て、標準の割り当てに戻す
(function repairHwKeys() {
  if (!S.hwKeys || !Object.keys(S.hwKeys).length) return;
  const P = mixUltraPreset(); let fixed = false;
  for (const row of HWROWS) {
    const k = S.hwKeys[row.rid]; if (!k) continue;
    const clash = HWROWS.some(x => x !== row && hwKey(x) === k) || (S.map[k] && S.map[k].t === 'shift') || P[k];
    if (!clash) continue;
    delete S.hwKeys[row.rid]; fixed = true;
    if (P[k]) S.map[k] = P[k];                      // 上書きされた元の割り当て（PLAY・SHIFT など）を戻す
    if (P[row.key] && !S.map[row.key]) S.map[row.key] = P[row.key]; // この行の推定の信号の割り当ても戻す
  }
  if (fixed) { save(); setTimeout(() => toast('コントローラーの割り当ての取り違えを直しました', 4000), 1500); }
})();
// SHIFT を押していても通常と同じ信号を送るボタンのために、SHIFT 中は「SHIFT を押しながら」の割り当てを使う
function shiftRedirect(key) {
  if (!shiftHeld) return undefined;
  const r = HWROWS.find(x => x.layer === 'n' && x.kind === 'button' && hwKey(x) === key);
  const s = r && r.part.rows.find(x => x.layer === 's');
  return s ? (S.map[hwKey(s)] || null) : undefined;
}
// 受け取った信号を図に反映（どの部品か光らせる。パッドのモードや SHIFT の状態も図に合わせる）
let hwFlashT = {};
function hwHit(key, val) {
  const n = key.split(':');
  if (key[0] === 'n' && val > 0) { // モード切り替えボタン（本体が切り替える）を追いかける
    const mi = +n[2] - 15, dk = n[1] === '1' ? 'A' : n[1] === '2' ? 'B' : null;
    if (dk && mi >= 0 && mi < 4 && diag.mode[dk] !== PADMODES[mi][0]) { diag.mode[dk] = PADMODES[mi][0]; renderHw(); }
  }
  if (!$('#settings').open) return;
  let row = HWROWS.find(r => hwKey(r) === key);
  if (!row) return;
  if (row.part.fixed) { diag.shift = val > 0; renderHw(); }
  if (row.layer === 'n' && shiftHeld) row = row.part.rows.find(x => x.layer === 's') || row;
  const p = row.part;
  if (p.shape === 'pad') { const m = row.layer.replace('S', ''); if (diag.mode[p.deck] !== m || diag.shift !== row.layer.endsWith('S')) { diag.mode[p.deck] = m; diag.shift = row.layer.endsWith('S'); renderHw(); } }
  else if (row.kind === 'button' && val > 0 && !p.fixed && diag.shift !== (row.layer === 's')) { diag.shift = row.layer === 's'; renderHw(); }
  if (row.kind === 'button' && val <= 0) return;
  const el = $(`#hw [data-p="${p.id}"]`); if (el) { el.classList.add('hit'); clearTimeout(hwFlashT[p.id]); hwFlashT[p.id] = setTimeout(() => el.classList.remove('hit'), 300); }
  const b = S.map[hwKey(row)];
  $('#hwNow').textContent = `今の操作: ${p.deck ? 'デッキ' + p.deck + ' ' : ''}${p.name}（${row.label}）→ ${b ? TMAP[b.t]?.label : '割り当てなし'}`;
}

/* ---------- 開始・画面 ---------- */
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { }
}
document.addEventListener('visibilitychange', keepAwake);
// 開始画面は使わず、起動と同時に MIDI 接続・画面スリープ防止を行う
initMidi(); keepAwake();
if (!hasTouched()) $('#tapHint').hidden = false;
document.addEventListener('pointerdown', () => {
  touchedOnce = true; $('#tapHint').hidden = true; keepAwake();
  if (midiDenied && !midiBlocked) initMidi(); // 起動時に断られていたら、画面に触れたときにもう一度許可を求める
}, { once: true, capture: true });
const BMODE_LABEL = { hide: 'B: 隠す', normal: 'B: 通常' };
function applyVideoSize() {
  // 隠すモードでも B が再生中なら小さく表示する（見えないまま鳴らさない）
  const m = S.settings.bMode === 'hide' && window.YT && deckOf('B').playing ? 'mini' : S.settings.bMode;
  document.body.classList.toggle('bhide', m === 'hide');
  document.body.classList.toggle('bmini', m === 'mini');
  $('#btnBMode').textContent = BMODE_LABEL[S.settings.bMode] || BMODE_LABEL.hide;
}
$('#btnBMode').addEventListener('click', () => {
  const order = ['hide', 'normal']; // 「小さく」は廃止（B を隠しているときに B が鳴った場合だけ自動で小さく出す）
  S.settings.bMode = order[(order.indexOf(S.settings.bMode) + 1) % order.length]; applyVideoSize(); save();
});
applyVideoSize();
$('#btnFull').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => { });
});

// 定期処理
setInterval(() => { const t = performance.now(); for (const d of decks) d.tick(t); }, 25);
setInterval(() => { for (const d of decks) d.renderLive(); }, 100);
setInterval(save, 3000);

renderHist(); renderSrch(); updateSearchPlaceholder();
setListMode('chan'); renderChan();
decks.forEach(d => d.renderCc());
decks.forEach(d => d.setPitch(0));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
