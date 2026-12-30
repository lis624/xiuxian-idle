/**
 * 修仙挂机录 - 第四阶段：功法升级（点击威力、设施倍率、全局倍率）
 */

const storage = require('./storage.js');
const config = require('./config.js');
const logic = require('./logic.js');

const sysInfo = wx.getSystemInfoSync();
const screenW = sysInfo.windowWidth;
const screenH = sysInfo.windowHeight;
const dpr = sysInfo.pixelRatio || 1;

// 创建画布并按像素比缩放，保证清晰
const canvas = wx.createCanvas();
canvas.width = screenW * dpr;
canvas.height = screenH * dpr;
const ctx = canvas.getContext('2d');
ctx.scale(dpr, dpr);

// 兼容不同的帧调度入口
const raf =
  typeof canvas.requestAnimationFrame === 'function'
    ? canvas.requestAnimationFrame.bind(canvas)
    : requestAnimationFrame;

// 游戏状态（从本地存档读取）
let state = storage.loadState();
if (!state.floatTexts) state.floatTexts = [];

// 派生属性：点击威力、每秒产出等
let stats = logic.calcStats(state);

// 当前底部面板：'building' 修炼设施 / 'upgrade' 功法
let activeTab = 'building';

// 打坐按钮
const btn = {
  x: screenW / 2,
  y: 90 + Math.min(screenW * 0.17, 80) + 24,
  r: Math.min(screenW * 0.17, 80)
};

// 点击按钮时的缩放动画（1 为常态，按下瞬间缩到 0.93 后回弹）
let btnScale = 1;

// 右上角「重置」按钮区域
const resetBtn = {
  x: screenW - 64,
  y: 28,
  w: 56,
  h: 34
};

// 布局计算
const tabLayout = {
  top: btn.y + btn.r + 44,
  h: 32,
  left: 12,
  gap: 8
};
const listLayout = {
  top: tabLayout.top + tabLayout.h + 8,
  left: 12,
  right: 12,
  footerH: 28
};

function getRowHeight(count) {
  return (screenH - listLayout.top - 8 - listLayout.footerH) / count;
}

// 底部合计栏：所有设施每秒总产出 + 点击收益
function drawSummaryFooter() {
  const top = screenH - listLayout.footerH;
  ctx.fillStyle = '#efe4c8';
  ctx.fillRect(0, top, screenW, listLayout.footerH);
  ctx.strokeStyle = '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, top + 0.5);
  ctx.lineTo(screenW, top + 0.5);
  ctx.stroke();

  ctx.fillStyle = '#3a2a1a';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    '所有设施合计：每秒 +' + formatNum(stats.perSecond) + ' 灵气 · 点击 +' + formatClickPower(stats.clickPower),
    screenW / 2,
    top + listLayout.footerH / 2
  );
}

// 离线收益上限 8 小时、效率 50%
const OFFLINE_CAP = 8 * 3600;
const OFFLINE_RATE = 0.5;

// 数字格式化：万 / 亿 / 兆（小数保留一位，避免 0.1 显示成 0）
function formatNum(n) {
  if (n < 10000) {
    if (n >= 100) return Math.floor(n) + '';
    const s = (Math.round(n * 10) / 10).toFixed(1);
    return s.replace(/\.0$/, '');
  }
  if (n < 1e8) return (n / 1e4).toFixed(2) + '万';
  if (n < 1e12) return (n / 1e8).toFixed(2) + '亿';
  return (n / 1e12).toFixed(2) + '兆';
}

function formatClickPower(n) {
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return n.toFixed(1);
}

// 时长格式化：x小时y分钟
function formatDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return h + '小时' + m + '分钟';
  return m + '分钟';
}

function recalc() {
  stats = logic.calcStats(state);
}

// 离线收益结算
function settleOffline() {
  const now = Date.now();
  const offlineSec = Math.max(0, (now - (state.lastTime || now)) / 1000);
  const capped = Math.min(offlineSec, OFFLINE_CAP);
  const gain = stats.perSecond * capped * OFFLINE_RATE;

  state.lastTime = now;
  if (gain > 0 && offlineSec >= 60) {
    const gainValue = Math.floor(gain);
    state.lingqi += gainValue;
    state.totalLingqi += gainValue;
    wx.showModal({
      title: '闭关归来',
      content:
        '离线修炼 ' + formatDuration(offlineSec) + '，获得 ' + formatNum(gainValue) + ' 灵气',
      showCancel: false,
      confirmText: '收下'
    });
  }
  storage.saveState(state);
}

// 每秒自动产出
let lastTick = Date.now();
function tickProduction() {
  const now = Date.now();
  const dt = Math.min(1, (now - lastTick) / 1000);
  lastTick = now;
  if (stats.perSecond > 0) {
    const gain = stats.perSecond * dt;
    state.lingqi += gain;
    state.totalLingqi += gain;
  }
}

// 绘制顶部状态栏
function drawTop() {
  ctx.fillStyle = '#f5f0e1';
  ctx.fillRect(0, 0, screenW, screenH);

  ctx.fillStyle = '#3a2a1a';
  ctx.fillRect(0, 0, screenW, 90);

  ctx.fillStyle = '#ffd86b';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('灵气 · ' + logic.getRealmInfo(state).current.name, 20, 32);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(formatNum(state.lingqi), 20, 62);

  ctx.fillStyle = '#bbb';
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('每秒 +' + formatNum(stats.perSecond), screenW - 20, 64);

  // 重置按钮
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(resetBtn.x, resetBtn.y - resetBtn.h / 2, resetBtn.w, resetBtn.h);
  ctx.fillStyle = '#ddd';
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('重置', resetBtn.x + resetBtn.w / 2, resetBtn.y);
}

// 绘制中央打坐按钮
function drawButton() {
  const r = btn.r * btnScale;
  ctx.beginPath();
  ctx.arc(btn.x, btn.y, r, 0, Math.PI * 2);
  const grad = ctx.createRadialGradient(
    btn.x,
    btn.y - r * 0.3,
    r * 0.2,
    btn.x,
    btn.y,
    r
  );
  grad.addColorStop(0, '#ffe7a8');
  grad.addColorStop(1, '#c98a2e');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#6b4416';
  ctx.stroke();

  ctx.fillStyle = '#4a2c0a';
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('打坐', btn.x, btn.y);

  // 点击收益提示
  ctx.fillStyle = '#6b5230';
  ctx.font = '13px sans-serif';
  ctx.fillText('每次 +' + formatClickPower(stats.clickPower) + ' 灵气', btn.x, btn.y + btn.r - 14);

  // 引导文字
  ctx.fillStyle = '#8a7658';
  ctx.font = '12px sans-serif';
  ctx.fillText('点击打坐凝聚灵气 · 下方购买设施与功法', screenW / 2, btn.y + btn.r + 20);
}

// 底部标签（修炼设施 / 功法 / 境界）
const TABS = [
  { key: 'building', label: '修炼设施' },
  { key: 'upgrade', label: '功法' },
  { key: 'realm', label: '境界' }
];

function getTabWidth() {
  const totalW = screenW - tabLayout.left * 2;
  return (totalW - tabLayout.gap * (TABS.length - 1)) / TABS.length;
}

// 绘制底部标签
function drawTabs() {
  const left = tabLayout.left;
  const tabW = getTabWidth();
  const top = tabLayout.top;
  const h = tabLayout.h;

  for (let i = 0; i < TABS.length; i++) {
    const x = left + i * (tabW + tabLayout.gap);
    const active = activeTab === TABS[i].key;
    ctx.fillStyle = active ? '#3a2a1a' : '#e8dcc0';
    ctx.fillRect(x, top, tabW, h);
    ctx.fillStyle = active ? '#ffd86b' : '#6b5230';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(TABS[i].label, x + tabW / 2, top + h / 2);
  }
}

// 境界页「突破」按钮的矩形位置（绘制与触摸共用）
function getRealmButtonRect() {
  const y0 = listLayout.top + 6;
  const h = screenH - y0 - 10;
  const bw = Math.min(200, screenW - 80);
  const bh = 44;
  const cx = screenW / 2;
  const cy = y0 + h * 0.78;
  return { x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh };
}

// 绘制境界面板
function drawRealmPanel() {
  const left = listLayout.left;
  const w = screenW - left - listLayout.right;
  const y0 = listLayout.top + 6;
  const h = screenH - y0 - 10;
  const info = logic.getRealmInfo(state);

  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(left, y0, w, h);
  ctx.strokeStyle = '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.strokeRect(left + 0.5, y0 + 0.5, w - 1, h - 1);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // 当前境界
  ctx.fillStyle = '#8a7658';
  ctx.font = '13px sans-serif';
  ctx.fillText('当前境界', screenW / 2, y0 + h * 0.1);

  ctx.fillStyle = '#3a2a1a';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(info.current.name, screenW / 2, y0 + h * 0.22);

  ctx.fillStyle = '#d9922e';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('全局产量倍率 ×' + info.current.multiplier, screenW / 2, y0 + h * 0.35);

  // 分割线
  ctx.strokeStyle = '#e3d6bb';
  ctx.beginPath();
  ctx.moveTo(left + 20, y0 + h * 0.43);
  ctx.lineTo(left + w - 20, y0 + h * 0.43);
  ctx.stroke();

  if (info.maxReached) {
    ctx.fillStyle = '#3a2a1a';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('已至化神，仙途无尽', screenW / 2, y0 + h * 0.6);
    ctx.fillStyle = '#8a7658';
    ctx.font = '13px sans-serif';
    ctx.fillText('你已站在此界巅峰', screenW / 2, y0 + h * 0.72);
    return;
  }

  const next = info.next;
  const ratio = Math.min(1, state.lingqi / next.requirement);

  // 下一境界与所需灵气
  ctx.fillStyle = '#3a2a1a';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('下一境界：' + next.name, screenW / 2, y0 + h * 0.52);

  ctx.fillStyle = '#8a7658';
  ctx.font = '13px sans-serif';
  ctx.fillText(
    '突破所需灵气 ' + formatNum(next.requirement) + '（当前 ' + formatNum(state.lingqi) + '）',
    screenW / 2,
    y0 + h * 0.6
  );

  // 进度条
  const barW = w - 60;
  const barX = left + 30;
  const barY = y0 + h * 0.66;
  const barH = 14;
  ctx.fillStyle = '#e8dcc0';
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = '#d9922e';
  ctx.fillRect(barX, barY, barW * ratio, barH);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText(Math.floor(ratio * 100) + '%', screenW / 2, barY + barH / 2 + 1);

  // 突破按钮
  const btnRect = getRealmButtonRect();
  const canBreak = state.lingqi >= next.requirement;
  ctx.fillStyle = canBreak ? '#d9922e' : '#c9bfae';
  ctx.fillRect(btnRect.x, btnRect.y, btnRect.w, btnRect.h);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(canBreak ? '突破至 ' + next.name : '灵气不足', btnRect.x + btnRect.w / 2, btnRect.y + btnRect.h / 2);

  // 底部说明
  ctx.fillStyle = '#8a7658';
  ctx.font = '11px sans-serif';
  ctx.fillText('突破消耗对应灵气，设施与功法全部保留', screenW / 2, y0 + h - 12);
}

// 绘制修炼设施列表
function drawBuildings() {
  const rowH = getRowHeight(config.BUILDINGS.length);
  const left = listLayout.left;
  const w = screenW - left - listLayout.right;

  for (let i = 0; i < config.BUILDINGS.length; i++) {
    const b = config.BUILDINGS[i];
    const owned = state.buildings[i] || 0;
    const cost = logic.getBuildingCost(i, owned);
    const rate = stats.rates[i] || 0;
    const canBuy = state.lingqi >= cost;
    const y = listLayout.top + i * rowH;

    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(left, y + 2, w, rowH - 8);
    ctx.strokeStyle = '#d9c7a3';
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, y + 2.5, w - 1, rowH - 9);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3a2a1a';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(b.name, left + 12, y + rowH / 2 - 10);

    ctx.fillStyle = '#8a7658';
    ctx.font = '12px sans-serif';
    ctx.fillText(
      '拥有 ' + owned + ' · 单个 +' + formatNum(b.baseRate) + ' · 合计 +' + formatNum(rate),
      left + 12,
      y + rowH / 2 + 10
    );

    const bw = 104;
    const bh = Math.max(30, rowH - 24);
    const bx = left + w - bw - 8;
    const by = y + rowH / 2 - bh / 2;
    ctx.fillStyle = canBuy ? '#d9922e' : '#c9bfae';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('购买', bx + bw / 2, by + bh / 2 - 7);
    ctx.font = '12px sans-serif';
    ctx.fillText(formatNum(cost) + ' 灵气', bx + bw / 2, by + bh / 2 + 9);
  }
}

// 绘制功法列表
function drawUpgrades() {
  const rowH = getRowHeight(config.UPGRADES.length);
  const left = listLayout.left;
  const w = screenW - left - listLayout.right;

  for (let i = 0; i < config.UPGRADES.length; i++) {
    const up = config.UPGRADES[i];
    const learned = logic.hasUpgrade(state, up.id);
    const canBuy = !learned && state.lingqi >= up.cost;
    const y = listLayout.top + i * rowH;

    ctx.fillStyle = learned ? '#f0ead8' : '#fffaf0';
    ctx.fillRect(left, y + 2, w, rowH - 8);
    ctx.strokeStyle = '#d9c7a3';
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, y + 2.5, w - 1, rowH - 9);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = learned ? '#8a7658' : '#3a2a1a';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(up.name, left + 12, y + rowH / 2 - 9);

    ctx.fillStyle = '#8a7658';
    ctx.font = '11px sans-serif';
    ctx.fillText(up.desc, left + 12, y + rowH / 2 + 9);

    const bw = 100;
    const bh = Math.max(26, rowH - 20);
    const bx = left + w - bw - 8;
    const by = y + rowH / 2 - bh / 2;
    if (learned) {
      ctx.fillStyle = '#b8ad96';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('已学会', bx + bw / 2, by + bh / 2);
    } else {
      ctx.fillStyle = canBuy ? '#d9922e' : '#c9bfae';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('学习', bx + bw / 2, by + bh / 2 - 6);
      ctx.font = '11px sans-serif';
      ctx.fillText(formatNum(up.cost) + ' 灵气', bx + bw / 2, by + bh / 2 + 8);
    }
  }
}

// 绘制并更新飘字
function drawFloatTexts(dt) {
  for (let i = state.floatTexts.length - 1; i >= 0; i--) {
    const f = state.floatTexts[i];
    f.life -= dt;
    f.y -= 40 * dt;
    if (f.life <= 0) {
      state.floatTexts.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = Math.max(0, f.life / 0.8);
    ctx.fillStyle = f.color || '#e85d04';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.text, f.x, f.y);
    ctx.globalAlpha = 1;
  }
}

// 主循环
let lastTime = Date.now();
function loop() {
  const now = Date.now();
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  tickProduction();

  // 按钮缩放回弹
  if (btnScale < 1) {
    btnScale = Math.min(1, btnScale + dt * 2.4);
  }

  drawTop();
  drawButton();
  drawTabs();
  if (activeTab === 'building') {
    drawBuildings();
    drawSummaryFooter();
  } else if (activeTab === 'upgrade') {
    drawUpgrades();
    drawSummaryFooter();
  } else {
    drawRealmPanel();
  }
  drawFloatTexts(dt);

  raf(loop);
}

// 触摸处理
wx.onTouchStart(function (e) {
  const t = e.touches[0];
  if (!t) return;
  const tx = t.clientX;
  const ty = t.clientY;

  // 1. 重置按钮
  if (
    tx >= resetBtn.x &&
    tx <= resetBtn.x + resetBtn.w &&
    ty >= resetBtn.y - resetBtn.h / 2 &&
    ty <= resetBtn.y + resetBtn.h / 2
  ) {
    wx.showModal({
      title: '重置存档',
      content: '确定清空所有进度重新开始吗？该操作无法撤销。',
      confirmText: '重置',
      confirmColor: '#e64340',
      success: function (res) {
        if (!res.confirm) return;
        state = storage.resetState();
        state.floatTexts = [];
        activeTab = 'building';
        recalc();
        lastTick = Date.now();
        storage.saveState(state);
        wx.showToast({ title: '已重置', icon: 'none' });
      }
    });
    return;
  }

  // 2. 底部标签
  if (ty >= tabLayout.top && ty <= tabLayout.top + tabLayout.h) {
    const left = tabLayout.left;
    const tabW = getTabWidth();
    for (let i = 0; i < TABS.length; i++) {
      const x = left + i * (tabW + tabLayout.gap);
      if (tx >= x && tx <= x + tabW) {
        activeTab = TABS[i].key;
        return;
      }
    }
    return;
  }

  // 3. 境界页：突破按钮
  if (activeTab === 'realm') {
    const info = logic.getRealmInfo(state);
    if (info.maxReached) return;
    const rb = getRealmButtonRect();
    if (tx >= rb.x && tx <= rb.x + rb.w && ty >= rb.y && ty <= rb.y + rb.h) {
      const res = logic.breakthrough(state);
      if (!res.ok) {
        wx.showToast({ title: res.message, icon: 'none', duration: 1200 });
        return;
      }
      recalc();
      storage.saveState(state);
      wx.showModal({
        title: '突破成功',
        content: '你已晋升「' + res.realm.name + '」，全局产量倍率提升至 ×' + res.realm.multiplier + '！',
        showCancel: false,
        confirmText: '继续修炼'
      });
    }
    return;
  }

  // 4. 列表购买
  const listCount = activeTab === 'building' ? config.BUILDINGS.length : config.UPGRADES.length;
  const rowH = getRowHeight(listCount);
  if (ty >= listLayout.top && ty <= listLayout.top + rowH * listCount) {
    const idx = Math.floor((ty - listLayout.top) / rowH);
    if (idx < 0 || idx >= listCount) return;

    if (activeTab === 'building') {
      const res = logic.buyBuilding(state, idx);
      if (!res.ok) {
        wx.showToast({ title: res.message, icon: 'none', duration: 1000 });
        return;
      }
      recalc();
      state.floatTexts.push({
        x: screenW / 2,
        y: listLayout.top + idx * rowH + rowH / 2,
        text: '-' + formatNum(res.cost),
        life: 0.8
      });
      storage.saveState(state);
    } else {
      const up = config.UPGRADES[idx];
      const res = logic.buyUpgrade(state, up.id);
      if (!res.ok) {
        wx.showToast({ title: res.message, icon: 'none', duration: 1000 });
        return;
      }
      recalc();
      state.floatTexts.push({
        x: screenW / 2,
        y: listLayout.top + idx * rowH + rowH / 2,
        text: up.name,
        color: '#2c8a3e',
        life: 0.9
      });
      storage.saveState(state);
    }
    return;
  }

  // 4. 打坐按钮
  const dx = tx - btn.x;
  const dy = ty - btn.y;
  if (dx * dx + dy * dy <= btn.r * btn.r) {
    btnScale = 0.93;
    state.lingqi += stats.clickPower;
    state.totalLingqi += stats.clickPower;
    state.clicks += 1;
    state.floatTexts.push({
      x: tx,
      y: ty - 20,
      text: '+' + formatClickPower(stats.clickPower),
      life: 0.8
    });
  }
});

// 生命周期：切后台保存、回前台结算离线
wx.onHide(function () {
  storage.saveState(state);
});

wx.onShow(function () {
  recalc();
  settleOffline();
  lastTick = Date.now();
});

// 定时保存
setInterval(function () {
  storage.saveState(state);
}, 5000);

// 启动
recalc();
settleOffline();
lastTick = Date.now();
loop();
