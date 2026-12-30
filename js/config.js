/**
 * 数值配置表：设施、功法、境界
 */

// 五个修炼设施
const BUILDINGS = [
  { name: '聚灵阵', baseCost: 15, baseRate: 0.1 },
  { name: '灵草田', baseCost: 100, baseRate: 1 },
  { name: '炼丹房', baseCost: 1100, baseRate: 8 },
  { name: '灵脉洞府', baseCost: 12000, baseRate: 47 },
  { name: '洞天福地', baseCost: 130000, baseRate: 260 }
];

// 每次购买成本递增系数
const COST_GROWTH = 1.15;

// 功法升级（一次性购买，永久生效）
// type: clickAdd 点击+固定值 / clickMult 点击倍率 / buildingMult 某设施倍率 / globalMult 全局倍率
const UPGRADES = [
  { id: 'ningshen', name: '凝神诀', desc: '点击获得灵气 +1', cost: 100, type: 'clickAdd', value: 1 },
  { id: 'yinqi', name: '引气术', desc: '聚灵阵产量 ×2', cost: 500, type: 'buildingMult', target: 0, value: 2 },
  { id: 'wudao', name: '悟道', desc: '点击收益 ×2', cost: 2000, type: 'clickMult', value: 2 },
  { id: 'peiyuan', name: '培元诀', desc: '灵草田产量 ×2', cost: 3000, type: 'buildingMult', target: 1, value: 2 },
  { id: 'yuhuo', name: '御火诀', desc: '炼丹房产量 ×2', cost: 30000, type: 'buildingMult', target: 2, value: 2 },
  { id: 'tuna', name: '吐纳术', desc: '全局产量 ×1.5', cost: 50000, type: 'globalMult', value: 1.5 }
];

// 境界名称与突破倍率（第五阶段启用）
const REALMS = [
  { name: '练气', requirement: 0, multiplier: 1 },
  { name: '筑基', requirement: 10000, multiplier: 1.5 },
  { name: '金丹', requirement: 500000, multiplier: 2 },
  { name: '元婴', requirement: 50000000, multiplier: 2.5 },
  { name: '化神', requirement: 10000000000, multiplier: 3 }
];

module.exports = {
  BUILDINGS,
  COST_GROWTH,
  UPGRADES,
  REALMS
};
