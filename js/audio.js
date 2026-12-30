/**
 * 音频管理：循环背景音乐 + 操作音效（本地合成 WAV 素材）
 */

const FILE_BGM = 'audio/bgm.wav';
const SFX_FILES = {
  click: 'audio/click.wav',
  buy: 'audio/buy.wav',
  breakthrough: 'audio/breakthrough.wav'
};

let settings = null;
let bgm = null;
let bgmPlaying = false;
let bgmAllowed = true; // 前后台切换控制
const sfxMap = {};

function supported() {
  return typeof wx.createInnerAudioContext === 'function';
}

function syncBgm() {
  if (!bgm || !settings) return;
  const shouldPlay = settings.bgmOn && bgmAllowed;
  try {
    bgm.volume = settings.bgmVolume;
    if (shouldPlay && !bgmPlaying) {
      bgm.play();
      bgmPlaying = true;
    } else if (!shouldPlay && bgmPlaying) {
      bgm.pause();
      bgmPlaying = false;
    }
  } catch (e) {}
}

function init(s) {
  settings = s;
  if (!supported()) return;
  try {
    bgm = wx.createInnerAudioContext();
    bgm.src = FILE_BGM;
    bgm.loop = true;
    bgm.volume = s.bgmVolume;
    if (typeof bgm.onError === 'function') {
      bgm.onError(function () {
        bgmPlaying = false;
      });
    }
  } catch (e) {
    bgm = null;
  }

  Object.keys(SFX_FILES).forEach(function (name) {
    try {
      const ctx = wx.createInnerAudioContext();
      ctx.src = SFX_FILES[name];
      ctx.loop = false;
      ctx.volume = s.sfxVolume;
      if (typeof ctx.onError === 'function') {
        ctx.onError(function () {});
      }
      sfxMap[name] = ctx;
    } catch (e) {}
  });
  syncBgm();
}

function applySettings(s) {
  settings = s;
  if (bgm && settings) bgm.volume = settings.bgmVolume;
  Object.keys(sfxMap).forEach(function (name) {
    if (settings) sfxMap[name].volume = settings.sfxVolume;
  });
  syncBgm();
}

function playSfx(name, force) {
  if (!settings) return;
  if (!settings.sfxOn && !force) return;
  const c = sfxMap[name];
  if (!c) return;
  try {
    c.volume = settings.sfxVolume;
    c.stop();
    c.play();
  } catch (e) {}
}

function pauseForHide() {
  bgmAllowed = false;
  if (bgm && bgmPlaying) {
    try {
      bgm.pause();
      bgmPlaying = false;
    } catch (e) {}
  }
}

function resumeOnShow() {
  bgmAllowed = true;
  syncBgm();
}

module.exports = {
  init,
  applySettings,
  playSfx,
  pauseForHide,
  resumeOnShow
};
