/**
 * 游戏逻辑：成本计算、购买设施、功法升级、境界突破、属性统计
 */

const config = require('./config.js');

// 第 owned + 1 个设施的成本：基础成本 × 1.15^已拥有数量
function getBuildingCost(index, owned) {
  const base = config.BUILDINGS[index].baseCost;
  return Math.ceil(base * Math.pow(config.COST_GROWTH, owned));
}

// 当前境界信息
function getRealmInfo(state) {
  const idx = state.realm || 0;
  const current = config.REALMS[idx] || config.REALMS[0];
  const next = config.REALMS[idx + 1] || null;
  return {
    index: idx,
    current: current,
    next: next,
    maxReached: !next
  };
}

// 当前境界倍率
function getRealmMultiplier(state) {
  const info = getRealmInfo(state);
  return info.current.multiplier;
}

// 是否已学会某功法
function hasUpgrade(state, id) {
  return (state.upgrades || []).indexOf(id) > -1;
}

// 计算全部派生属性：点击威力、单个设施每秒产出、总每秒产出
function calcStats(state) {
  const upgrades = state.upgrades || [];
  let clickAdd = 0;
  let clickMult = 1;
  const buildingMult = config.BUILDINGS.map(function () {
    return 1;
  });
  let globalMult = getRealmMultiplier(state);

  for (let k = 0; k < upgrades.length; k++) {
    let up = null;
    for (let j = 0; j < config.UPGRADES.length; j++) {
      if (config.UPGRADES[j].id === upgrades[k]) {
        up = config.UPGRADES[j];
        break;
      }
    }
    if (!up) continue;
    if (up.type === 'clickAdd') clickAdd += up.value;
    else if (up.type === 'clickMult') clickMult *= up.value;
    else if (up.type === 'buildingMult') buildingMult[up.target] *= up.value;
    else if (up.type === 'globalMult') globalMult *= up.value;
  }

  const clickPower = Math.round((1 + clickAdd) * clickMult * 100) / 100;

  const rates = [];
  let perSecond = 0;
  for (let i = 0; i < config.BUILDINGS.length; i++) {
    const owned = state.buildings[i] || 0;
    const r = config.BUILDINGS[i].baseRate * owned * buildingMult[i] * globalMult;
    rates.push(r);
    perSecond += r;
  }

  return {
    clickPower: clickPower,
    perSecond: perSecond,
    rates: rates
  };
}

// 兼容：只要每秒产出
function calcPerSecond(state) {
  return calcStats(state).perSecond;
}

// 购买设施
function buyBuilding(state, index) {
  if (index < 0 || index >= config.BUILDINGS.length) {
    return { ok: false, message: '设施不存在' };
  }
  if (!state.buildings) state.buildings = [];
  const owned = state.buildings[index] || 0;
  const cost = getBuildingCost(index, owned);
  if (state.lingqi < cost) {
    return { ok: false, message: '灵气不足' };
  }
  state.lingqi -= cost;
  state.buildings[index] = owned + 1;
  return { ok: true, cost };
}

// 学习功法
function buyUpgrade(state, id) {
  let up = null;
  for (let i = 0; i < config.UPGRADES.length; i++) {
    if (config.UPGRADES[i].id === id) {
      up = config.UPGRADES[i];
      break;
    }
  }
  if (!up) return { ok: false, message: '功法不存在' };
  if (!state.upgrades) state.upgrades = [];
  if (state.upgrades.indexOf(id) > -1) {
    return { ok: false, message: '已学会该功法' };
  }
  if (state.lingqi < up.cost) {
    return { ok: false, message: '灵气不足' };
  }
  state.lingqi -= up.cost;
  state.upgrades.push(id);
  return { ok: true, cost: up.cost };
}

// 境界突破：消耗对应灵气，境界 +1，设施和功法保留
function breakthrough(state) {
  const info = getRealmInfo(state);
  if (info.maxReached) {
    return { ok: false, message: '已达最高境界' };
  }
  const need = info.next.requirement;
  if (state.lingqi < need) {
    return { ok: false, message: '灵气不足，需 ' + need };
  }
  state.lingqi -= need;
  state.realm = info.index + 1;
  return { ok: true, realm: info.next, cost: need };
}

module.exports = {
  getBuildingCost,
  getRealmInfo,
  getRealmMultiplier,
  hasUpgrade,
  calcStats,
  calcPerSecond,
  buyBuilding,
  buyUpgrade,
  breakthrough
};
