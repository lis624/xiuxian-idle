/**
 * 设置项：默认值、校验与本地读写
 */

const KEY = 'xiuxian_settings_v1';

function defaults() {
  return {
    bgmOn: true, // 背景音乐开关
    bgmVolume: 0.6, // 背景音乐音量 0~1
    sfxOn: true, // 音效开关
    sfxVolume: 0.8, // 音效音量 0~1
    vibrate: true, // 震动反馈开关
    lowFx: false // 省电模式：关闭粒子与部分动态光效
  };
}

function clamp01(v) {
  if (typeof v !== 'number' || isNaN(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function loadSettings() {
  const def = defaults();
  try {
    const saved = wx.getStorageSync(KEY);
    if (saved && typeof saved === 'object') {
      const s = Object.assign({}, def, saved);
      s.bgmOn = !!s.bgmOn;
      s.sfxOn = !!s.sfxOn;
      s.vibrate = !!s.vibrate;
      s.lowFx = !!s.lowFx;
      s.bgmVolume = clamp01(s.bgmVolume);
      s.sfxVolume = clamp01(s.sfxVolume);
      return s;
    }
  } catch (e) {}
  return def;
}

function saveSettings(s) {
  try {
    wx.setStorageSync(KEY, s);
  } catch (e) {}
}

module.exports = {
  KEY,
  defaults,
  loadSettings,
  saveSettings
};
