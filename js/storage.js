/**
 * 本地存档模块
 * 所有数据存在手机本地（wx.setStorageSync），不需要云开发
 */

const SAVE_KEY = 'xiuxian_idle_save_v1';

function defaultState() {
  return {
    version: 1,
    lingqi: 0, // 当前灵气
    totalLingqi: 0, // 历史累计灵气
    clicks: 0, // 累计点击次数
    clickPower: 1, // 每次点击获得灵气
    buildings: [0, 0, 0, 0, 0], // 五个修炼设施的拥有数量
    upgrades: [], // 已购买的功法 id 列表
    realm: 0, // 当前境界等级（0=练气）
    lastTime: Date.now() // 上次存档时间戳，用于算离线收益
  };
}

function loadState() {
  let saved = null;
  try {
    saved = wx.getStorageSync(SAVE_KEY);
  } catch (e) {
    saved = null;
  }
  const def = defaultState();
  if (!saved || typeof saved !== 'object') return def;

  const st = Object.assign({}, def, saved);
  if (!Array.isArray(st.buildings)) st.buildings = def.buildings.slice();
  if (!Array.isArray(st.upgrades)) st.upgrades = def.upgrades.slice();
  return st;
}

function saveState(state) {
  state.lastTime = Date.now();
  try {
    wx.setStorageSync(SAVE_KEY, state);
  } catch (e) {
    // 存储失败不打断游戏，下个保存周期再试
  }
}

function resetState() {
  const def = defaultState();
  try {
    wx.setStorageSync(SAVE_KEY, def);
  } catch (e) {}
  return def;
}

module.exports = {
  SAVE_KEY,
  defaultState,
  loadState,
  saveState,
  resetState
};
