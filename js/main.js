/**
 * 修仙挂机录 - 仙人场景：境界立绘、气势特效、设施环绕展示
 */

const storage = require('./storage.js');
const config = require('./config.js');
const logic = require('./logic.js');
const settingsMod = require('./settings.js');
const audio = require('./audio.js');

// 全局设置（音频 / 震动 / 省电模式）
let settings = settingsMod.loadSettings();

const sysInfo = wx.getSystemInfoSync();
const screenW = sysInfo.windowWidth;
const screenH = sysInfo.windowHeight;
const dpr = sysInfo.pixelRatio || 1;

// 真机安全区：避开顶部状态栏/刘海、右上角微信胶囊与底部手势条
const statusBarH = sysInfo.statusBarHeight || 0;
let capsuleRect = null;
if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
  try {
    const cr = wx.getMenuButtonBoundingClientRect();
    if (cr && cr.width > 0 && cr.height > 0) capsuleRect = cr;
  } catch (e) {
    capsuleRect = null;
  }
}
const topInset = statusBarH > 0 ? statusBarH : (capsuleRect ? Math.max(0, capsuleRect.top - 8) : 0);
const safeBottom = sysInfo.safeArea && typeof sysInfo.safeArea.bottom === 'number'
  ? Math.max(0, screenH - sysInfo.safeArea.bottom)
  : 0;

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

// 当前页面：'home' 主页面 / 'game' 游戏页
let page = 'home';

// ===== 游戏页布局：顶部状态栏 + 中央大舞台 + 底部标签与列表面板 =====
// 顶部栏高度：留出状态栏高度；有胶囊时还要容纳胶囊下方的齿轮按钮
const TOP_BAR_H = Math.max(
  90 + topInset,
  capsuleRect ? capsuleRect.top + capsuleRect.height + 12 + 40 + 6 : 0
);
const tabsLayoutH = 34;
const listReservedH = 240; // 列表预留高度（功法 6 行每行 40px，设施 5 行每行 48px）
const footerH = 26;
const listBottomPad = 4;
const listGap = 6;
const tabsGap = 4;

const tabsTopY = screenH - safeBottom - (footerH + listBottomPad + listReservedH + listGap + tabsLayoutH);

// 仙人舞台：占满顶部栏与底部标签之间的全部空间
const scene = {
  top: TOP_BAR_H,
  bottom: tabsTopY - tabsGap,
  cx: screenW / 2
};
scene.h = scene.bottom - scene.top;
// 立绘尺寸：成人比例新立绘含石台莲座，顶部留白 10%、底部留白 8%，底部不遮挡提示文字
scene.size = Math.min(scene.h / 0.88, screenW * 0.96);
// 立绘锚定在舞台垂直中央，底部石台与提示文字留出间距
scene.boxBottom = scene.top + scene.h / 2 + scene.size * 0.47;
scene.boxTop = scene.boxBottom - scene.size;
scene.headY = scene.boxTop + scene.size * 0.34;
scene.cy = scene.boxTop + scene.size * 0.55;

// 点击仙人时的缩放动画（1 为常态，按下瞬间缩到 0.93 后回弹）
let pressScale = 1;

// 动画时钟与灵气粒子
let animTime = 0;
let particles = [];
let particleAcc = 0;

// 各境界气势特效配置（与 config.REALMS 顺序对应）
const REALM_FX = [
  { glow: 'rgba(170, 220, 255, ', glowA: 0.20, ring: null, ringR: 0, particles: 3, color: '#9fd8ff' },
  { glow: 'rgba(70, 195, 255, ', glowA: 0.26, ring: '#5fd8ff', ringR: 0.27, particles: 7, color: '#7fe4ff' },
  { glow: 'rgba(255, 195, 60, ', glowA: 0.30, ring: '#ffc94a', ringR: 0.32, particles: 11, color: '#ffd86b' },
  { glow: 'rgba(165, 100, 255, ', glowA: 0.32, ring: '#b074ff', ringR: 0.36, particles: 15, color: '#c79bff' },
  { glow: 'rgba(255, 200, 60, ', glowA: 0.36, ring: '#ffd24a', ringR: 0.385, particles: 20, color: '#ffe27a' }
];

// 设施图标在仙人周围的摆放位置（x 为屏幕宽度比例，y 为舞台高度比例）
// 避开人物肩袖最宽的中段，分布在四角与右侧中段，并绘制在人物前层
const FACILITY_SLOTS = [
  { x: -0.36, y: 0.82 }, // 聚灵阵：左下
  { x: -0.39, y: 0.20 }, // 灵草田：左上
  { x: 0.39, y: 0.20 },  // 炼丹房：右上
  { x: 0.36, y: 0.82 },  // 灵脉洞府：右下
  { x: 0.40, y: 0.52 }   // 洞天福地：右中
];
const facilityAnim = [];
const facilityPulse = [];
for (let i = 0; i < config.BUILDINGS.length; i++) {
  facilityAnim.push(0);
  facilityPulse.push(0);
}

// 加载 Blender 渲染的仙人立绘与设施图标
const immortalImgs = [];
const immortalReady = [];
const facilityImgs = [];
const facilityReady = [];
for (let i = 0; i < 5; i++) {
  const img = wx.createImage();
  immortalReady.push(false);
  immortalImgs.push(img);
  img.onload = (function (idx) {
    return function () {
      immortalReady[idx] = true;
    };
  })(i);
  img.src = 'images/immortal_' + i + '.png';
}
for (let i = 0; i < config.BUILDINGS.length; i++) {
  const img = wx.createImage();
  facilityReady.push(false);
  facilityImgs.push(img);
  img.onload = (function (idx) {
    return function () {
      facilityReady[idx] = true;
    };
  })(i);
  img.src = 'images/facility_' + i + '.png';
}

// ===== 方案B：融合式自定义面容 =====
const FACE_KEY = 'xiuxian_custom_face_v1';
// 512x512 立绘坐标系中的脸部贴图区域（与 v3 白发仙尊立绘逐像素对齐）
const FACE_PATCH = { x: 206, y: 130, size: 100 };
// 脸部椭圆半径占贴图区域的比例（适配成人比例窄脸）
const FACE_ELLIPSE = { rxRatio: 0.32, ryRatio: 0.37 };
// 眉心位置（立绘像素坐标）
const FACE_MARK = { x: 256, y: 161 };
const FACE_MARKS = [
  null,
  { inner: 'rgba(225, 250, 255, 0.95)', outer: 'rgba(99, 224, 255, 0)' },
  { inner: 'rgba(255, 242, 190, 0.95)', outer: 'rgba(255, 200, 80, 0)' },
  { inner: 'rgba(242, 228, 255, 0.95)', outer: 'rgba(190, 140, 255, 0)' },
  { inner: 'rgba(255, 250, 215, 0.98)', outer: 'rgba(255, 210, 90, 0)' }
];

// 脸部光影层与刘海遮挡层（Realm B 合成素材）
const faceShadeImg = wx.createImage();
let faceShadeReady = false;
faceShadeImg.onload = function () {
  faceShadeReady = true;
};
faceShadeImg.src = 'images/face_shade.png';
const faceHairImg = wx.createImage();
let faceHairReady = false;
faceHairImg.onload = function () {
  faceHairReady = true;
};
faceHairImg.src = 'images/face_hair.png';

let customFaceActive = false; // 是否启用自定义面容
let facePhotoImg = null; // 用户照片
let savedFacePath = ''; // 已持久化的照片路径
let faceCanvas = null; // 离屏合成画布（照片 + 光影 + 刘海）
let faceCtx = null;
let faceScratch = null; // 离屏临时画布，用于读取光影层像素

// 主页右上角齿轮「设置」按钮（圆形）：有微信胶囊时放在胶囊正下方，避免被遮挡
const homeSettingsBtn = (function () {
  const w = 38;
  const h = 38;
  const cx = capsuleRect ? capsuleRect.left + capsuleRect.width - w / 2 : screenW - 44;
  const cy = capsuleRect
    ? capsuleRect.top + capsuleRect.height + 14 + h / 2
    : 41 + topInset;
  return { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
})();

// ===== 设置页面状态 =====
const APP_VERSION = 'v1.0.0';
let activeSlider = null; // 当前拖动中的音量滑杆：'bgm' | 'sfx'
let activeHelp = null; // 帮助弹层：'help' | 'privacy'
let settingsReturnPage = 'home'; // 从哪个页面进入设置

// 游戏页右上角齿轮「设置」按钮区域（圆形按钮外接矩形）：有微信胶囊时放到胶囊正下方
const gameSettingsBtn = (function () {
  const w = 40;
  const h = 40;
  let cx;
  let cy;
  if (capsuleRect) {
    cx = capsuleRect.left + capsuleRect.width - w / 2;
    cy = capsuleRect.top + capsuleRect.height + 12 + h / 2;
  } else {
    cx = screenW - 36;
    cy = topInset + 28;
  }
  return { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
})();

// 布局计算
const tabLayout = {
  top: tabsTopY,
  h: tabsLayoutH,
  left: 12,
  gap: 8
};
const listLayout = {
  top: tabLayout.top + tabLayout.h + listGap,
  left: 12,
  right: 12,
  footerH: footerH
};

function getRowHeight(count) {
  return (screenH - safeBottom - listLayout.top - listBottomPad - listLayout.footerH) / count;
}

// 底部合计栏：所有设施每秒总产出 + 点击收益
function drawSummaryFooter() {
  const top = screenH - safeBottom - listLayout.footerH;
  ctx.fillStyle = '#efe4c8';
  ctx.fillRect(0, top, screenW, listLayout.footerH + safeBottom + 2);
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
  ctx.fillRect(0, 0, screenW, TOP_BAR_H);

  ctx.fillStyle = '#ffd86b';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('灵气 · ' + logic.getRealmInfo(state).current.name, 20, topInset + 32);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(formatNum(state.lingqi), 20, topInset + 62);

  // 右上角齿轮「设置」按钮（返回主页、更换面容等入口已收进设置页）
  const sb = gameSettingsBtn;
  drawGearButton(sb.x + sb.w / 2, sb.y + sb.h / 2, Math.min(sb.w, sb.h) / 2);
}

// 获取当前境界对应的特效配置
function getRealmFx() {
  const idx = Math.min(logic.getRealmInfo(state).index, REALM_FX.length - 1);
  return { idx: idx, fx: REALM_FX[idx] };
}

// 生成视觉粒子（不写入存档）
function spawnParticle(fx, x, y, burst) {
  if (burst) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 35 + Math.random() * 55;
    particles.push({
      x: x,
      y: y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - 10,
      life: 0.45 + Math.random() * 0.25,
      maxLife: 0.7,
      size: 2 + Math.random() * 2.2,
      color: fx.color
    });
    return;
  }
  particles.push({
    x: x,
    y: y,
    vx: (Math.random() - 0.5) * 6,
    vy: -(10 + Math.random() * 18),
    life: 1.6 + Math.random() * 1.2,
    maxLife: 2.8,
    size: 1.4 + Math.random() * 2.0,
    color: fx.color
  });
}

// 持续生成上升灵气粒子
function emitParticles(dt, fx) {
  particleAcc += dt * fx.particles;
  while (particleAcc >= 1) {
    particleAcc -= 1;
    const px = scene.cx + (Math.random() - 0.5) * scene.size * 0.62;
    const py = scene.boxTop + scene.size * (0.62 + Math.random() * 0.28);
    spawnParticle(fx, px, py, false);
  }
}

// 更新并绘制灵气粒子
function drawParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.y < scene.top + 2) {
      particles.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = Math.max(0, Math.min(1, (p.life / p.maxLife) * 1.5));
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// 绘制仙人周围的修炼设施（购买后出现）
function drawFacilities(dt) {
  const count = config.BUILDINGS.length;
  for (let i = 0; i < count; i++) {
    const owned = state.buildings[i] || 0;
    const target = owned > 0 ? 1 : 0;
    if (facilityAnim[i] < target) {
      facilityAnim[i] = Math.min(1, facilityAnim[i] + dt * 3.0);
    } else if (facilityAnim[i] > target) {
      facilityAnim[i] = Math.max(0, facilityAnim[i] - dt * 4.0);
    }
    if (facilityPulse[i] > 0) {
      facilityPulse[i] = Math.max(0, facilityPulse[i] - dt * 2.4);
    }
  }

  const baseSize = Math.min(screenW * 0.175, scene.h * 0.27, 68);
  for (let i = 0; i < count; i++) {
    const p = facilityAnim[i];
    const owned = state.buildings[i] || 0;
    if (p <= 0 || owned <= 0 || !facilityReady[i]) continue;

    const slot = FACILITY_SLOTS[i];
    // easeOutBack 回弹出现
    const c1 = 1.70158;
    const c3 = c1 + 1;
    const e = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
    const size = baseSize * e * (1 + 0.15 * facilityPulse[i]);
    const bob = Math.sin(animTime * 1.8 + i * 1.25) * scene.size * 0.012;
    const margin = 8;
    let x = scene.cx + slot.x * screenW;
    x = Math.max(size / 2 + margin, Math.min(screenW - size / 2 - margin, x));
    const y = scene.top + slot.y * scene.h + bob;

    ctx.globalAlpha = Math.min(1, p * 1.6);
    // 柔和底光
    const glowR = size * 0.62;
    const g = ctx.createRadialGradient(x, y, size * 0.1, x, y, glowR);
    g.addColorStop(0, 'rgba(255, 224, 140, ' + (0.26 + 0.22 * facilityPulse[i]).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255, 224, 140, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, glowR, 0, Math.PI * 2);
    ctx.fill();

    // 半透明圆形底托，让设施图标在背景与人物前层都清晰可辨
    ctx.beginPath();
    ctx.arc(x, y, size * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 249, 232, 0.56)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(214, 190, 138, 0.65)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.drawImage(facilityImgs[i], x - size / 2, y - size / 2, size, size);

    // 拥有数量角标
    const label = '×' + owned;
    ctx.font = 'bold 10px sans-serif';
    const tw = ctx.measureText(label).width;
    const bw = tw + 8;
    const bh = 14;
    const bx = x + size * 0.30 - bw / 2;
    const by = y + size * 0.30 - bh / 2;
    ctx.fillStyle = 'rgba(58, 42, 26, 0.85)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#ffd86b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + bw / 2, by + bh / 2 + 0.5);
    ctx.globalAlpha = 1;
  }
}

// 获取离屏画布（小游戏中第二次及之后调用 wx.createCanvas 创建的是离屏画布）
function getOffscreenCanvas(size) {
  const c = wx.createCanvas();
  c.width = size;
  c.height = size;
  return c;
}

// 将用户照片离线合成为脸部贴图：居中裁切 → 椭圆羽化 → 叠加光影 → 盖回刘海
function composeFacePatch() {
  if (!facePhotoImg) return;
  const N = 256;
  if (!faceCanvas) {
    faceCanvas = getOffscreenCanvas(N);
    faceCtx = faceCanvas.getContext('2d');
  }
  const fc = faceCtx;
  fc.clearRect(0, 0, N, N);

  // 1. 照片等比铺满并适度放大取景，让人脸填满椭圆区域（避免带入照片背景）
  const iw = facePhotoImg.width || N;
  const ih = facePhotoImg.height || N;
  const sc = Math.max(N / iw, N / ih) * 1.32;
  const dw = iw * sc;
  const dh = ih * sc;
  const dx = N / 2 - dw * 0.5;
  const dy = N / 2 - dh * 0.46; // 人脸通常位于照片中偏上位置
  fc.drawImage(facePhotoImg, dx, dy, dw, dh);

  // 2. 读取像素做椭圆羽化 + 3D 光影融合
  let imgData = null;
  try {
    imgData = fc.getImageData(0, 0, N, N);
  } catch (e) {
    imgData = null;
  }
  if (imgData) {
    const data = imgData.data;
    let shadeData = null;
    if (faceShadeReady) {
      if (!faceScratch) faceScratch = getOffscreenCanvas(N);
      const sctx = faceScratch.getContext('2d');
      sctx.clearRect(0, 0, N, N);
      sctx.drawImage(
        faceShadeImg,
        FACE_PATCH.x,
        FACE_PATCH.y,
        FACE_PATCH.size,
        FACE_PATCH.size,
        0,
        0,
        N,
        N
      );
      try {
        shadeData = sctx.getImageData(0, 0, N, N).data;
      } catch (e2) {
        shadeData = null;
      }
    }
    const cx = N / 2;
    const cy = N / 2;
    const rx = N * FACE_ELLIPSE.rxRatio; // 脸部椭圆横半径（对应立绘 32px）
    const ry = N * FACE_ELLIPSE.ryRatio; // 脸部椭圆纵半径（对应立绘 37px）
    const SOLID = 0.8; // 80% 以内完全显示，外圈平滑羽化
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const idx = (y * N + x) * 4;
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        const d = Math.sqrt(nx * nx + ny * ny);
        let a = 0;
        if (d <= SOLID) {
          a = 1;
        } else if (d < 1) {
          const t = (1 - d) / (1 - SOLID);
          a = t * t * (3 - 2 * t);
        }
        if (a <= 0) {
          data[idx + 3] = 0;
          continue;
        }
        if (shadeData) {
          // 白模光影映射为压暗系数：额头受光最亮、下巴/侧脸更暗，增强立体融合
          let f = 0.62 + 0.42 * ((shadeData[idx] - 160) / 95);
          if (f < 0.66) f = 0.66;
          if (f > 1) f = 1;
          data[idx] = Math.min(255, data[idx] * f);
          data[idx + 1] = Math.min(255, data[idx + 1] * f);
          data[idx + 2] = Math.min(255, data[idx + 2] * f);
        }
        data[idx + 3] = Math.round(data[idx + 3] * a);
      }
    }
    fc.putImageData(imgData, 0, 0);
  } else {
    // 低版本环境兜底：椭圆裁剪替换
    fc.clearRect(0, 0, N, N);
    fc.save();
    fc.beginPath();
    fc.ellipse(N / 2, N / 2, N * FACE_ELLIPSE.rxRatio, N * FACE_ELLIPSE.ryRatio, 0, 0, Math.PI * 2);
    fc.clip();
    fc.drawImage(facePhotoImg, dx, dy, dw, dh);
    fc.restore();
  }

  // 3. 最上层盖回刘海与鬓发，让照片自然嵌入发型
  if (faceHairReady) {
    fc.drawImage(
      faceHairImg,
      FACE_PATCH.x,
      FACE_PATCH.y,
      FACE_PATCH.size,
      FACE_PATCH.size,
      0,
      0,
      N,
      N
    );
  }
}

// 加载用户照片并合成
function loadFacePhoto(path, onDone) {
  const img = wx.createImage();
  img.onload = function () {
    facePhotoImg = img;
    customFaceActive = true;
    composeFacePatch();
    if (onDone) onDone(true);
  };
  img.onerror = function () {
    if (onDone) onDone(false);
  };
  img.src = path;
}

// 将选中照片持久化到用户本地文件目录
function persistFacePhoto(tempPath) {
  try {
    const fs = wx.getFileSystemManager();
    const dataPath = wx.env && wx.env.USER_DATA_PATH;
    if (fs && dataPath) {
      const m = /\.([a-zA-Z0-9]+)$/.exec(tempPath);
      const ext = m ? '.' + m[1].toLowerCase() : '.jpg';
      // 每次使用新文件名：避免覆盖同名文件失败，也避免命中旧图片缓存导致换了照片不生效
      const dest = dataPath + '/xiuxian_face_' + Date.now() + '_' + Math.floor(Math.random() * 1000) + ext;
      const oldPath = savedFacePath;
      fs.copyFileSync(tempPath, dest);
      savedFacePath = dest;
      wx.setStorageSync(FACE_KEY, dest);
      try {
        if (oldPath && oldPath !== dest) fs.unlinkSync(oldPath);
      } catch (e) {}
      return dest;
    }
  } catch (e) {
    // 兜底：仅保存临时路径（本次运行有效）
  }
  savedFacePath = tempPath;
  try {
    wx.setStorageSync(FACE_KEY, tempPath);
  } catch (e2) {}
  return tempPath;
}

// 选择照片
function pickFacePhoto() {
  function handlePath(path) {
    if (!path) return;
    const savedPath = persistFacePhoto(path);
    loadFacePhoto(savedPath, function (ok) {
      wx.showToast({ title: ok ? '面容已更新' : '照片加载失败', icon: 'none' });
    });
  }
  if (typeof wx.chooseMedia === 'function') {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: function (res) {
        const files = (res && res.tempFiles) || [];
        if (files[0] && files[0].tempFilePath) handlePath(files[0].tempFilePath);
      }
    });
    return;
  }
  if (typeof wx.chooseImage === 'function') {
    wx.chooseImage({
      count: 1,
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: function (res) {
        const paths = (res && res.tempFilePaths) || [];
        if (paths[0]) handlePath(paths[0]);
      }
    });
    return;
  }
  wx.showToast({ title: '当前环境不支持选图', icon: 'none' });
}

// 恢复默认面容并清理本地缓存文件
function clearCustomFace() {
  customFaceActive = false;
  facePhotoImg = null;
  if (faceCtx) faceCtx.clearRect(0, 0, 256, 256);
  try {
    wx.removeStorageSync(FACE_KEY);
  } catch (e) {}
  try {
    const fs = wx.getFileSystemManager();
    if (savedFacePath && fs) fs.unlinkSync(savedFacePath);
  } catch (e2) {}
  savedFacePath = '';
}

// 绘制仙人立绘（含自定义面容融合层与眉心灵印），锚定双脚
function drawImmortalSprite(cx, boxBottom, S, k, bobY, realmIdx) {
  const drawW = S * k;
  const drawBottom = boxBottom + S * 0.092 * (k - 1) + bobY;
  const spriteTop = drawBottom - S * k;
  const spriteLeft = cx - drawW / 2;
  if (immortalReady[realmIdx]) {
    ctx.drawImage(immortalImgs[realmIdx], spriteLeft, spriteTop, drawW, S * k);
  } else {
    // 图片加载中占位
    ctx.fillStyle = '#c98a2e';
    ctx.beginPath();
    ctx.arc(cx, boxBottom - S * 0.45, S * 0.2 * k, 0, Math.PI * 2);
    ctx.fill();
  }

  // 自定义面容融合层（照片 + 光影 + 刘海）
  if (customFaceActive && facePhotoImg && faceCanvas) {
    const unit = (S * k) / 512;
    ctx.drawImage(
      faceCanvas,
      spriteLeft + FACE_PATCH.x * unit,
      spriteTop + FACE_PATCH.y * unit,
      FACE_PATCH.size * unit,
      FACE_PATCH.size * unit
    );
    // 境界灵印（眉心光点）绘制在面容之上
    const mark = FACE_MARKS[realmIdx];
    if (mark) {
      const mx = spriteLeft + FACE_MARK.x * unit;
      const my = spriteTop + FACE_MARK.y * unit;
      const mr = 7 * unit;
      const mp = 0.82 + 0.18 * Math.sin(animTime * 2.6);
      ctx.save();
      ctx.translate(mx, my);
      ctx.scale(1, 1.3);
      const mg = ctx.createRadialGradient(0, 0, 0, 0, 0, mr);
      mg.addColorStop(0, mark.inner);
      mg.addColorStop(1, mark.outer);
      ctx.globalAlpha = mp;
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(0, 0, mr, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }
}

// 绘制按境界旋转的环绕灵环（筑基起）
function drawAuraRings(cx, headY, S, realmIdx, fx) {
  if (!fx.ring) return;
  const ringR = fx.ringR * S;
  ctx.save();
  ctx.translate(cx, headY);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = fx.ring;
  const dir = realmIdx % 2 === 0 ? 1 : -1;
  for (let a = 0; a < 3; a++) {
    const start = animTime * 0.9 * dir + a * (Math.PI * 2 / 3);
    ctx.globalAlpha = 0.5 + 0.18 * Math.sin(animTime * 2 + a);
    ctx.beginPath();
    ctx.arc(0, 0, ringR, start, start + 0.85);
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ===== 主页面 =====
let homeTipAcc = 0;

function getHomeLayout() {
  const W = screenW;
  const H = screenH;
  const titleY = Math.max(74, H * 0.15);
  const subY = titleY + 44;
  const primary = { w: Math.min(240, W - 88), h: 52 };
  primary.x = (W - primary.w) / 2;
  primary.y = H - 192 - safeBottom;
  const face = { w: 186, h: 42 };
  face.x = (W - face.w) / 2;
  face.y = H - 128 - safeBottom;
  const reset = { x: W / 2 - 50, y: H - 66 - safeBottom, w: 100, h: 26 };
  const infoY = primary.y - 34;
  const boxBottom = infoY - 14;
  const S = Math.min(W * 0.8, (boxBottom - subY - 6) / 0.90, 300);
  return { titleY, subY, primary, face, reset, infoY, boxBottom, S };
}

function hasSaveProgress() {
  return (
    (state.totalLingqi || 0) > 0 ||
    (state.clicks || 0) > 0 ||
    (state.realm || 0) > 0 ||
    (state.lingqi || 0) > 0
  );
}

function inRect(r, tx, ty) {
  return tx >= r.x && tx <= r.x + r.w && ty >= r.y && ty <= r.y + r.h;
}

// 齿轮图标（八齿 + 中心孔由调用方填充底色）
function drawGear(cx, cy, r, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  const teeth = 8;
  for (let i = 0; i < teeth; i++) {
    ctx.save();
    ctx.rotate(i * Math.PI * 2 / teeth);
    ctx.beginPath();
    ctx.moveTo(-r * 0.22, -r * 0.62);
    ctx.lineTo(r * 0.22, -r * 0.62);
    ctx.lineTo(r * 0.15, -r * 1.32);
    ctx.lineTo(-r * 0.15, -r * 1.32);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 圆形齿轮设置按钮（主页与游戏页共用）
function drawGearButton(cx, cy, R) {
  // 底部投影
  ctx.fillStyle = 'rgba(90, 60, 30, 0.16)';
  ctx.beginPath();
  ctx.arc(cx, cy + 1.5, R, 0, Math.PI * 2);
  ctx.fill();
  // 奶油色圆底
  ctx.fillStyle = '#fffaf0';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 0.5, 0, Math.PI * 2);
  ctx.stroke();
  // 金棕色齿轮
  drawGear(cx, cy, R * 0.50, '#b0812f');
  // 中心孔
  ctx.fillStyle = '#fffaf0';
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.21, 0, Math.PI * 2);
  ctx.fill();
}

// 远山剪影
function drawRidge(points, fill) {
  ctx.beginPath();
  ctx.moveTo(0, screenH);
  ctx.lineTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length - 1; i++) {
    const xc = (points[i][0] + points[i + 1][0]) / 2;
    const yc = (points[i][1] + points[i + 1][1]) / 2;
    ctx.quadraticCurveTo(points[i][0], points[i][1], xc, yc);
  }
  ctx.lineTo(screenW, screenH);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// 缓慢飘动的云雾
function drawMist() {
  const W = screenW;
  const H = screenH;
  const blobs = [
    { x: ((animTime * 7 + 40) % (W + 240)) - 120, y: H * 0.58, r: 110, a: 0.26 },
    { x: W - (((animTime * 5 + 160) % (W + 260)) - 130), y: H * 0.7, r: 130, a: 0.22 },
    { x: ((animTime * 4 + 300) % (W + 220)) - 110, y: H * 0.82, r: 120, a: 0.2 }
  ];
  for (let i = 0; i < blobs.length; i++) {
    const b = blobs[i];
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.scale(1, 0.34);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, b.r);
    g.addColorStop(0, 'rgba(255, 255, 255, ' + b.a + ')');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ===== 休闲游戏风仙侠背景组件（主页与游戏页共用）=====
// 飘落花瓣
function drawPetal(x, y, s, rot, color, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(s * 0.95, -s * 0.25, 0, s);
  ctx.quadraticCurveTo(-s * 0.95, -s * 0.25, 0, -s);
  ctx.fill();
  ctx.restore();
}

// 区域内漂落的花瓣场（t 为 0 时静止，用于省电模式）
function drawSceneryPetals(W, top, bottom, count, seed, t) {
  const span = bottom - top + 40;
  for (let i = 0; i < count; i++) {
    const ph = i * 1.618 + seed;
    const fall = (t * (14 + (i % 3) * 6) + i * 53) % span;
    const y = top - 20 + fall;
    const baseX = (i * 97.3 + seed * 41) % W;
    const sway = Math.sin(t * 0.8 + ph) * W * 0.06;
    const x = ((baseX + sway) % W + W) % W;
    const rot = t * (0.6 + (i % 4) * 0.25) + ph;
    const s = 2.6 + (i % 3) * 1.1;
    const col = i % 3 === 0 ? '#fff7f2' : (i % 3 === 1 ? '#f6d7d0' : '#f3e7cf');
    drawPetal(x, y, s, rot, col, 0.55 + (i % 4) * 0.08);
  }
  ctx.globalAlpha = 1;
}

// 柔和云团
function drawSoftCloud(x, y, rx, ry, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.12, 0, 0, rx);
  g.addColorStop(0, 'rgba(255,255,255,' + alpha.toFixed(3) + ')');
  g.addColorStop(0.62, 'rgba(255,255,255,' + (alpha * 0.55).toFixed(3) + ')');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCloudCluster(x, y, rx, ry, alpha) {
  drawSoftCloud(x, y, rx, ry, alpha);
  drawSoftCloud(x - rx * 0.55, y + ry * 0.15, rx * 0.62, ry * 0.78, alpha * 0.85);
  drawSoftCloud(x + rx * 0.58, y + ry * 0.12, rx * 0.68, ry * 0.82, alpha * 0.85);
}

// 古风楼阁剪影（三层飞檐）
function drawPagoda(x, baseY, s, color, alpha) {
  ctx.save();
  ctx.translate(x, baseY);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  const tiers = [
    { w: s * 0.54, h: s * 0.30 },
    { w: s * 0.40, h: s * 0.27 },
    { w: s * 0.27, h: s * 0.24 }
  ];
  let y = 0;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const bodyW = t.w * 0.56;
    ctx.fillRect(-bodyW / 2, y - t.h, bodyW, t.h);
    const ry = y - t.h;
    const rw = t.w * 0.62;
    ctx.beginPath();
    ctx.moveTo(-rw, ry + s * 0.02);
    ctx.quadraticCurveTo(-rw * 0.6, ry - s * 0.01, -rw * 0.36, ry - s * 0.075);
    ctx.lineTo(rw * 0.36, ry - s * 0.075);
    ctx.quadraticCurveTo(rw * 0.6, ry - s * 0.01, rw, ry + s * 0.02);
    ctx.quadraticCurveTo(rw * 0.45, ry + s * 0.035, bodyW / 2, ry + s * 0.02);
    ctx.lineTo(-bodyW / 2, ry + s * 0.02);
    ctx.quadraticCurveTo(-rw * 0.45, ry + s * 0.035, -rw, ry + s * 0.02);
    ctx.closePath();
    ctx.fill();
    y = ry - s * 0.06;
  }
  ctx.fillRect(-s * 0.012, y - s * 0.10, s * 0.024, s * 0.10);
  ctx.beginPath();
  ctx.arc(0, y - s * 0.10, s * 0.026, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 山间瀑布
function drawWaterfall(x, yTop, yBottom, w, alpha, seed, t) {
  const g = ctx.createLinearGradient(0, yTop, 0, yBottom);
  g.addColorStop(0, 'rgba(255,255,255,' + (alpha * 0.22).toFixed(3) + ')');
  g.addColorStop(0.28, 'rgba(255,255,255,' + alpha.toFixed(3) + ')');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.45, yTop);
  ctx.lineTo(x + w * 0.45, yTop);
  ctx.lineTo(x + w * 0.95, yBottom);
  ctx.lineTo(x - w * 0.95, yBottom);
  ctx.closePath();
  ctx.fill();
  if (t > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,' + (alpha * 0.7).toFixed(3) + ')';
    ctx.lineWidth = Math.max(1, w * 0.16);
    for (let k = 0; k < 2; k++) {
      const ph = (t * 0.42 + seed + k * 0.5) % 1;
      const sy = yTop + (yBottom - yTop) * ph;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.2 + k * w * 0.36, sy);
      ctx.lineTo(x - w * 0.24 + k * w * 0.36, sy + (yBottom - yTop) * 0.16);
      ctx.stroke();
    }
  }
}

// 顶部悬挂灯笼（主页装饰）
function drawLantern(x, topY, cordLen, s, swing) {
  ctx.save();
  ctx.translate(x, topY);
  ctx.rotate(swing || 0);
  ctx.strokeStyle = 'rgba(90, 70, 50, 0.5)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, cordLen);
  ctx.stroke();
  const cy = cordLen + s * 0.62;
  const glow = ctx.createRadialGradient(0, cy, 0, 0, cy, s * 2.1);
  glow.addColorStop(0, 'rgba(255, 206, 120, 0.45)');
  glow.addColorStop(1, 'rgba(255, 206, 120, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, cy, s * 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c8402f';
  ctx.beginPath();
  ctx.ellipse(0, cy, s * 0.5, s * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 214, 130, 0.85)';
  ctx.beginPath();
  ctx.ellipse(0, cy + s * 0.02, s * 0.25, s * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8a6a34';
  ctx.fillRect(-s * 0.34, cordLen - s * 0.04, s * 0.68, s * 0.14);
  ctx.fillRect(-s * 0.30, cordLen + s * 1.21, s * 0.60, s * 0.12);
  ctx.strokeStyle = '#b98a3e';
  ctx.lineWidth = Math.max(1, s * 0.08);
  ctx.beginPath();
  ctx.moveTo(0, cordLen + s * 1.33);
  ctx.lineTo(0, cordLen + s * 1.86);
  ctx.stroke();
  ctx.restore();
}

// 飞鸟
function drawBird(x, y, s, flap, alpha) {
  ctx.strokeStyle = 'rgba(104, 122, 140,' + alpha.toFixed(3) + ')';
  ctx.lineWidth = 1.2;
  const lift = s * (0.32 + 0.26 * Math.sin(flap));
  ctx.beginPath();
  ctx.moveTo(x - s, y);
  ctx.quadraticCurveTo(x - s * 0.45, y - lift, x, y);
  ctx.quadraticCurveTo(x + s * 0.45, y - lift, x + s, y);
  ctx.stroke();
}

// 白色小花（主页角落装饰）
function drawBlossom(x, y, r, seed, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  for (let i = 0; i < 5; i++) {
    ctx.save();
    ctx.rotate(seed + i * Math.PI * 2 / 5);
    ctx.fillStyle = i % 2 === 0 ? '#fffaf4' : '#f7e9e2';
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.85, r * 0.42, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#e8c66a';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 主页全屏背景：清晨仙山、瀑布楼阁、云海、灯笼、花枝与飘落花瓣
function drawHomeBackdrop(fxOn) {
  const W = screenW;
  const H = screenH;
  const t = fxOn ? animTime : 0;

  // 天空渐变
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#d6e8f1');
  bg.addColorStop(0.30, '#eef1e5');
  bg.addColorStop(0.62, '#f5ecd6');
  bg.addColorStop(1, '#e3d0a9');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 朝阳与光晕（右上）
  const sx = W * 0.80;
  const sy = H * 0.15;
  const sunR = Math.min(W * 0.10, 42);
  const sg = ctx.createRadialGradient(sx, sy, sunR * 0.2, sx, sy, sunR * 5.2);
  sg.addColorStop(0, 'rgba(255, 246, 214, 0.95)');
  sg.addColorStop(0.16, 'rgba(255, 233, 170, 0.68)');
  sg.addColorStop(0.5, 'rgba(255, 224, 150, 0.2)');
  sg.addColorStop(1, 'rgba(255, 224, 150, 0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(sx, sy, sunR * 5.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 251, 236, 0.9)';
  ctx.beginPath();
  ctx.arc(sx, sy, sunR, 0, Math.PI * 2);
  ctx.fill();

  // 远山（冷青色尖峰）
  drawRidge(
    [[0, H * 0.50], [W * 0.10, H * 0.40], [W * 0.19, H * 0.465], [W * 0.30, H * 0.315],
     [W * 0.42, H * 0.455], [W * 0.54, H * 0.375], [W * 0.66, H * 0.485], [W * 0.80, H * 0.345],
     [W * 0.92, H * 0.445], [W, H * 0.39]],
    'rgba(142, 176, 198, 0.52)'
  );
  // 山间瀑布
  drawWaterfall(W * 0.295, H * 0.375, H * 0.62, Math.max(4.5, W * 0.013), 0.7, 0.2, t);
  drawWaterfall(W * 0.795, H * 0.40, H * 0.65, Math.max(4, W * 0.011), 0.6, 0.7, t);

  // 远山楼阁剪影
  drawPagoda(W * 0.76, H * 0.565, Math.min(54, W * 0.135), '#607f93', 0.58);
  drawPagoda(W * 0.135, H * 0.60, Math.min(40, W * 0.10), '#6b899c', 0.48);

  // 中景山峦
  drawRidge(
    [[0, H * 0.64], [W * 0.18, H * 0.54], [W * 0.36, H * 0.62], [W * 0.55, H * 0.52],
     [W * 0.74, H * 0.61], [W, H * 0.55]],
    'rgba(126, 160, 176, 0.42)'
  );

  // 云海（省电模式静止，否则缓慢漂移）
  const clouds = [
    { x: ((t * 10 + 40) % (W + 180)) - 90, y: H * 0.585, rx: W * 0.27, ry: H * 0.038, a: 0.5 },
    { x: W - (((t * 7 + 130) % (W + 200)) - 100), y: H * 0.665, rx: W * 0.33, ry: H * 0.045, a: 0.46 },
    { x: ((t * 5 + 230) % (W + 190)) - 95, y: H * 0.745, rx: W * 0.3, ry: H * 0.04, a: 0.42 }
  ];
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    drawCloudCluster(c.x, c.y, c.rx, c.ry, c.a);
  }

  // 前景暖色山坡与地面
  drawRidge(
    [[0, H * 0.82], [W * 0.24, H * 0.75], [W * 0.5, H * 0.80], [W * 0.78, H * 0.73], [W, H * 0.79]],
    'rgba(209, 183, 132, 0.5)'
  );
  const ground = ctx.createLinearGradient(0, H * 0.78, 0, H);
  ground.addColorStop(0, 'rgba(224, 201, 158, 0)');
  ground.addColorStop(0.35, 'rgba(218, 193, 146, 0.75)');
  ground.addColorStop(1, '#d8c193');
  ctx.fillStyle = ground;
  ctx.fillRect(0, H * 0.78, W, H * 0.22);

  // 飞鸟
  if (fxOn) {
    for (let i = 0; i < 3; i++) {
      const bx = ((t * (10 + i * 3) + i * W * 0.33) % (W + 60)) - 30;
      const by = H * 0.2 + i * 16 + Math.sin(t * 1.5 + i) * 4;
      drawBird(bx, by, 5.5 - i * 0.8, t * 5.5 + i, 0.55 - i * 0.1);
    }
  }

  // 顶部悬挂灯笼
  const s = Math.max(10, Math.min(14, W * 0.036));
  const cord = Math.max(20, H * 0.034);
  const sw = fxOn ? Math.sin(animTime * 1.1) * 0.055 : 0;
  drawLantern(W * 0.115, 0, cord, s, sw);
  drawLantern(W * 0.76, 0, cord, s, -sw);

  // 前景角落白色花枝
  ctx.save();
  ctx.strokeStyle = 'rgba(122, 105, 78, 0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-4, H * 0.955);
  ctx.quadraticCurveTo(W * 0.08, H * 0.915, W * 0.165, H * 0.855);
  ctx.moveTo(W + 4, H * 0.955);
  ctx.quadraticCurveTo(W * 0.92, H * 0.915, W * 0.835, H * 0.855);
  ctx.stroke();
  drawBlossom(W * 0.045, H * 0.925, 7.5, 0.4, 0.95);
  drawBlossom(W * 0.10, H * 0.89, 6.2, 1.1, 0.92);
  drawBlossom(W * 0.15, H * 0.862, 5.2, 2.0, 0.88);
  drawBlossom(W * 0.955, H * 0.925, 7.5, 0.9, 0.95);
  drawBlossom(W * 0.90, H * 0.89, 6.2, 1.6, 0.92);
  drawBlossom(W * 0.85, H * 0.862, 5.2, 0.2, 0.88);
  ctx.restore();

  // 飘落花瓣
  drawSceneryPetals(W, 0, H, fxOn ? 14 : 6, 2.3, t);
}

// 主页灵气光点
function emitHomeParticles(dt, fx, L) {
  homeTipAcc += dt * (fx.particles * 0.5 + 2);
  while (homeTipAcc >= 1) {
    homeTipAcc -= 1;
    const px = Math.random() * screenW;
    const py = L.boxBottom - Math.random() * (L.boxBottom - L.subY - 10);
    spawnParticle(fx, px, py, false);
  }
}

// 绘制主页面
function drawHome(dt) {
  const L = getHomeLayout();
  const rf = getRealmFx();
  const fx = rf.fx;
  const realmIdx = rf.idx;
  const W = screenW;
  const H = screenH;

  const fxOn = !settings.lowFx;
  drawHomeBackdrop(fxOn);

  // 仙人光晕
  const S = L.S;
  const cx = W / 2;
  const headY = L.boxBottom - S + S * 0.34;
  const pulse = fxOn ? 0.85 + 0.15 * Math.sin(animTime * 2.2 + realmIdx) : 0.85;
  const glowR = S * 0.6;
  const glow = ctx.createRadialGradient(cx, headY, S * 0.06, cx, headY, glowR);
  glow.addColorStop(0, fx.glow + (fx.glowA * pulse).toFixed(3) + ')');
  glow.addColorStop(0.55, fx.glow + (fx.glowA * 0.45 * pulse).toFixed(3) + ')');
  glow.addColorStop(1, fx.glow + '0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, headY, glowR, 0, Math.PI * 2);
  ctx.fill();

  // 环绕灵环与仙人立绘
  if (fxOn) drawAuraRings(cx, headY, S, realmIdx, fx);
  const bobY = Math.sin(animTime * 1.5) * S * 0.012;
  drawImmortalSprite(cx, L.boxBottom, S, 1, bobY, realmIdx);

  // 灵气光点
  if (fxOn) {
    emitHomeParticles(dt, fx, L);
    drawParticles(dt);
  } else if (particles.length) {
    particles = [];
  }

  // 标题与装饰
  const titleSize = Math.min(42, W * 0.112);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + titleSize + 'px serif';
  ctx.fillStyle = 'rgba(201, 160, 70, 0.35)';
  ctx.fillText('修仙挂机录', W / 2 + 1.5, L.titleY + 2.5);
  ctx.fillStyle = '#3a2a1a';
  ctx.fillText('修仙挂机录', W / 2, L.titleY);

  const lineW = Math.min(150, W * 0.4);
  const lineY = L.titleY + 30;
  ctx.strokeStyle = '#c9a452';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W / 2 - lineW / 2, lineY);
  ctx.lineTo(W / 2 - 10, lineY);
  ctx.moveTo(W / 2 + 10, lineY);
  ctx.lineTo(W / 2 + lineW / 2, lineY);
  ctx.stroke();
  ctx.fillStyle = '#c9a452';
  ctx.beginPath();
  ctx.arc(W / 2, lineY, 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#8a7658';
  ctx.font = '14px sans-serif';
  ctx.fillText('一念入道 · 挂机修仙', W / 2, L.subY);

  // 当前境界信息胶囊
  const info = logic.getRealmInfo(state);
  const infoText = '当前境界 · ' + info.current.name + '　每秒 +' + formatNum(stats.perSecond);
  ctx.font = '13px sans-serif';
  const pillW = ctx.measureText(infoText).width + 30;
  const pillH = 28;
  ctx.fillStyle = 'rgba(58, 42, 26, 0.08)';
  ctx.fillRect(W / 2 - pillW / 2, L.infoY - pillH / 2, pillW, pillH);
  ctx.fillStyle = '#5a4327';
  ctx.fillText(infoText, W / 2, L.infoY + 0.5);

  // 主按钮：开始 / 继续修炼
  const p = L.primary;
  ctx.fillStyle = 'rgba(107, 68, 22, 0.22)';
  ctx.fillRect(p.x + 2, p.y + 4, p.w, p.h);
  const pg = ctx.createLinearGradient(0, p.y, 0, p.y + p.h);
  pg.addColorStop(0, '#e8b45a');
  pg.addColorStop(1, '#c98a2e');
  ctx.fillStyle = pg;
  ctx.fillRect(p.x, p.y, p.w, p.h);
  ctx.strokeStyle = 'rgba(107, 68, 22, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
  ctx.fillStyle = '#fffaf0';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(hasSaveProgress() ? '继续修炼' : '开始修炼', p.x + p.w / 2, p.y + p.h / 2 + 1);

  // 次要按钮：自定义面容
  const f = L.face;
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(f.x, f.y, f.w, f.h);
  ctx.strokeStyle = '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.strokeRect(f.x + 0.5, f.y + 0.5, f.w - 1, f.h - 1);
  ctx.fillStyle = '#5a4327';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(
    customFaceActive ? '更换面容 · 已自定义' : '自定义面容',
    f.x + f.w / 2,
    f.y + f.h / 2 + 0.5
  );

  // 底部重置与小字
  ctx.fillStyle = '#8a7658';
  ctx.font = '12px sans-serif';
  ctx.fillText('重置存档', W / 2, L.reset.y + L.reset.h / 2);
  ctx.fillStyle = '#a8957a';
  ctx.font = '10px sans-serif';
  ctx.fillText('本地单机 · 自动存档', W / 2, H - 24 - safeBottom);

  // 右上角齿轮设置按钮
  const sb = homeSettingsBtn;
  drawGearButton(sb.x + sb.w / 2, sb.y + sb.h / 2, Math.min(sb.w, sb.h) / 2);
}

// 面容入口：已设置时询问换照片或恢复默认
function openFaceMenu() {
  if (customFaceActive) {
    wx.showModal({
      title: '自定义面容',
      content: '要更换一张照片，还是恢复默认面容？',
      cancelText: '恢复默认',
      confirmText: '更换照片',
      success: function (res) {
        if (res.confirm) {
          pickFacePhoto();
        } else if (res.cancel) {
          clearCustomFace();
          wx.showToast({ title: '已恢复默认面容', icon: 'none' });
        }
      }
    });
  } else {
    pickFacePhoto();
  }
}

// 重置全部进度
function resetGameState() {
  state = storage.resetState();
  state.floatTexts = [];
  activeTab = 'building';
  for (let i = 0; i < facilityAnim.length; i++) {
    facilityAnim[i] = 0;
    facilityPulse[i] = 0;
  }
  particles = [];
  particleAcc = 0;
  homeTipAcc = 0;
  recalc();
  lastTick = Date.now();
  storage.saveState(state);
}

// 进入游戏页
function enterGame() {
  page = 'game';
  recalc();
  settleOffline();
  audio.resumeOnShow();
  lastTick = Date.now();
}

// 返回主页面
function backHome() {
  state.lastTime = Date.now();
  storage.saveState(state);
  page = 'home';
  particles = [];
}

// 打开设置页（记录返回来源：主页 / 游戏页）
function openSettings(from) {
  settingsReturnPage = from || 'home';
  page = 'settings';
  activeHelp = null;
  activeSlider = null;
}

// 关闭设置页并返回来源页面
function closeSettings() {
  if (settingsReturnPage === 'game') {
    enterGame();
  } else {
    page = 'home';
  }
}

// 主页面触摸处理
function handleHomeTouch(tx, ty) {
  const L = getHomeLayout();
  if (inRect(homeSettingsBtn, tx, ty)) {
    openSettings('home');
    return;
  }
  if (inRect(L.primary, tx, ty)) {
    enterGame();
    return;
  }
  if (inRect(L.face, tx, ty)) {
    openFaceMenu();
    return;
  }
  if (inRect(L.reset, tx, ty)) {
    wx.showModal({
      title: '重置存档',
      content: '确定清空所有进度重新开始吗？该操作无法撤销。',
      confirmText: '重置',
      confirmColor: '#e64340',
      success: function (res) {
        if (!res.confirm) return;
        resetGameState();
        wx.showToast({ title: '已重置', icon: 'none' });
      }
    });
  }
}

// ===== 设置页面绘制与交互 =====
function roundRectPath(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function getSettingsLayout() {
  const W = screenW;
  const H = screenH;
  const cardX = 18;
  const cardW = W - 36;
  const pad = 14;
  const rowX = cardX + pad;
  const rowW = cardW - pad * 2;
  const swW = 46;
  const swH = 26;
  const contentH = 462;
  const top = Math.max(60, (H - contentH) / 2 + 4) + topInset;
  let y = top;

  const L = { backBtn: { x: 16, y: 28 + topInset, w: 62, h: 30 } };

  // 音频
  L.audioTitleY = y + 14;
  y += 24;
  L.bgmRow = { x: rowX, y: y, w: rowW, h: 36 };
  L.bgmToggle = { x: rowX + rowW - swW, y: y + 5, w: swW, h: swH };
  y += 36;
  L.bgmSlider = { x: rowX, y: y, w: rowW, h: 42 };
  y += 42;
  L.sfxRow = { x: rowX, y: y, w: rowW, h: 36 };
  L.sfxToggle = { x: rowX + rowW - swW - 52, y: y + 5, w: swW, h: swH };
  L.sfxListen = { x: rowX + rowW - 46, y: y + 4, w: 46, h: 28 };
  y += 36;
  L.sfxSlider = { x: rowX, y: y, w: rowW, h: 42 };
  y += 48;

  // 体验
  L.expTitleY = y + 14;
  y += 24;
  L.vibrateRow = { x: rowX, y: y, w: rowW, h: 36 };
  L.vibrateToggle = { x: rowX + rowW - swW, y: y + 5, w: swW, h: swH };
  y += 36;
  L.lowFxRow = { x: rowX, y: y, w: rowW, h: 38 };
  L.lowFxToggle = { x: rowX + rowW - swW, y: y + 6, w: swW, h: swH };
  y += 38;
  L.resetBtn = { x: rowX, y: y + 3, w: rowW, h: 32 };
  y += 40;

  // 快捷入口：更换面容 / 返回主页
  L.otherTitleY = y + 14;
  y += 24;
  const halfW = (rowW - 10) / 2;
  L.faceBtnRow = { x: rowX, y: y, w: halfW, h: 32 };
  L.homeBtnRow = { x: rowX + halfW + 10, y: y, w: halfW, h: 32 };
  y += 32;

  // 关于与帮助
  L.aboutTitleY = y + 14;
  y += 24;
  L.helpBtn = { x: rowX, y: y, w: halfW, h: 32 };
  L.privacyBtn = { x: rowX + halfW + 10, y: y, w: halfW, h: 32 };
  y += 32;
  L.versionY = y + 14;
  L.endY = y + 26;
  L.card = { x: cardX, y: top - 8, w: cardW, h: L.endY - top + 20 };
  return L;
}

function drawSwitchRect(r, on, disabled) {
  const rad = r.h / 2;
  roundRectPath(r.x, r.y, r.w, r.h, rad);
  ctx.fillStyle = disabled ? '#cfc6b2' : on ? '#d9922e' : '#c9bfae';
  ctx.fill();
  const knobR = rad - 3;
  const knobX = on ? r.x + r.w - rad : r.x + rad;
  ctx.beginPath();
  ctx.arc(knobX, r.y + rad, knobR, 0, Math.PI * 2);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
}

function drawSliderRow(rect, label, value, disabled) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = disabled ? '#b5a88f' : '#5a4327';
  ctx.font = '13px sans-serif';
  ctx.fillText(label, rect.x, rect.y + 12);
  ctx.textAlign = 'right';
  ctx.fillStyle = disabled ? '#b5a88f' : '#8a7658';
  ctx.fillText(Math.round(value * 100) + '%', rect.x + rect.w, rect.y + 12);
  const ty = rect.y + 29;
  const th = 6;
  roundRectPath(rect.x, ty - th / 2, rect.w, th, th / 2);
  ctx.fillStyle = disabled ? '#ece3d0' : '#e3d6bb';
  ctx.fill();
  if (value > 0) {
    roundRectPath(rect.x, ty - th / 2, Math.max(th, rect.w * value), th, th / 2);
    ctx.fillStyle = disabled ? '#c9bfae' : '#d9922e';
    ctx.fill();
  }
  const knobX = rect.x + rect.w * value;
  ctx.beginPath();
  ctx.arc(knobX, ty, 9, 0, Math.PI * 2);
  ctx.fillStyle = disabled ? '#f4ede0' : '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = disabled ? '#c9bfae' : '#d9922e';
  ctx.lineWidth = 2;
  ctx.stroke();
  // 恢复左对齐，避免影响后续行文字
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
}

const HELP_TEXT = {
  help: {
    title: '玩法说明',
    body:
      '点击仙人凝聚灵气，购买设施可自动产出，功法可提升效率；灵气足够时在「境界」页突破，境界越高产量倍率越高、仙人气势越强。\n离线收益效率 50%（上限 8 小时），进度自动保存在本机；主页可更换面容或重置存档。'
  },
  privacy: {
    title: '隐私说明',
    body:
      '本游戏为本地单机游戏，不联网、不上传任何数据。\n存档与设置仅保存在您的设备本地；自定义面容照片只在本地合成并保存在小游戏私有目录，不会上传服务器。\n可随时在主页重置存档或恢复默认面容来清除相关数据。'
  }
};

function getHelpLayout() {
  const w = Math.min(screenW - 48, 330);
  const x = (screenW - w) / 2;
  const y = Math.max(80, screenH * 0.16);
  const h = screenH - y * 2;
  const bw = Math.min(160, w - 60);
  const bh = 40;
  return { x, y, w, h, btn: { x: (screenW - bw) / 2, y: y + h - bh - 18, w: bw, h: bh } };
}

function drawWrappedLines(text, x, y, maxWidth, lineHeight) {
  const paras = text.split('\n');
  let cy = y;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  for (let p = 0; p < paras.length; p++) {
    let line = '';
    const para = paras[p];
    for (let i = 0; i < para.length; i++) {
      const ch = para[i];
      const test = line + ch;
      const noLineStart = '，。、；：！？）》」』】%'.indexOf(ch) >= 0;
      if (ctx.measureText(test).width > maxWidth && line !== '' && !noLineStart) {
        ctx.fillText(line, x, cy);
        cy += lineHeight;
        line = ch;
      } else {
        line = test;
      }
    }
    if (line !== '') {
      ctx.fillText(line, x, cy);
      cy += lineHeight;
    }
    cy += 4;
  }
  return cy;
}

function drawHelpOverlay() {
  const hl = getHelpLayout();
  ctx.fillStyle = 'rgba(30, 20, 10, 0.55)';
  ctx.fillRect(0, 0, screenW, screenH);

  roundRectPath(hl.x, hl.y, hl.w, hl.h, 12);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.stroke();

  const content = HELP_TEXT[activeHelp];
  ctx.fillStyle = '#3a2a1a';
  ctx.font = 'bold 19px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(content.title, screenW / 2, hl.y + 32);

  ctx.strokeStyle = '#eadfc8';
  ctx.beginPath();
  ctx.moveTo(hl.x + 22, hl.y + 54);
  ctx.lineTo(hl.x + hl.w - 22, hl.y + 54);
  ctx.stroke();

  ctx.fillStyle = '#5a4327';
  ctx.font = '13px sans-serif';
  drawWrappedLines(content.body, hl.x + 22, hl.y + 68, hl.w - 44, 21);

  const btn = hl.btn;
  roundRectPath(btn.x, btn.y, btn.w, btn.h, 8);
  ctx.fillStyle = '#d9922e';
  ctx.fill();
  ctx.fillStyle = '#fffaf0';
  ctx.font = 'bold 15px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('我知道了', btn.x + btn.w / 2, btn.y + btn.h / 2 + 0.5);
}

function drawSettings() {
  const W = screenW;
  const H = screenH;
  const L = getSettingsLayout();

  // 背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f8f2e3');
  bg.addColorStop(0.55, '#f2e9d2');
  bg.addColorStop(1, '#e7d9bc');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  drawRidge(
    [[0, H * 0.8], [W * 0.26, H * 0.72], [W * 0.6, H * 0.8], [W, H * 0.73]],
    'rgba(203, 178, 130, 0.28)'
  );

  // 顶部返回与标题
  const bb = L.backBtn;
  roundRectPath(bb.x, bb.y, bb.w, bb.h, 15);
  ctx.fillStyle = 'rgba(255, 250, 240, 0.85)';
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#5a4327';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('‹ 返回', bb.x + bb.w / 2, bb.y + bb.h / 2 + 0.5);

  ctx.fillStyle = '#3a2a1a';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('设置', W / 2, bb.y + bb.h / 2 + 1);

  // 设置卡片
  roundRectPath(L.card.x, L.card.y, L.card.w, L.card.h, 14);
  ctx.fillStyle = 'rgba(255, 250, 240, 0.78)';
  ctx.fill();
  ctx.strokeStyle = '#e2d4b6';
  ctx.lineWidth = 1;
  ctx.stroke();

  const rowX = L.bgmRow.x;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // 分组标题
  ctx.fillStyle = '#8a7658';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('音频', rowX, L.audioTitleY);
  ctx.fillText('体验', rowX, L.expTitleY);
  ctx.fillText('快捷入口', rowX, L.otherTitleY);
  ctx.fillText('关于与帮助', rowX, L.aboutTitleY);

  // 背景音乐
  ctx.fillStyle = '#3a2a1a';
  ctx.font = '15px sans-serif';
  ctx.fillText('背景音乐', rowX, L.bgmRow.y + L.bgmRow.h / 2);
  drawSwitchRect(L.bgmToggle, settings.bgmOn, false);
  drawSliderRow(L.bgmSlider, '背景音乐音量', settings.bgmVolume, !settings.bgmOn);

  // 音效
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#3a2a1a';
  ctx.font = '15px sans-serif';
  ctx.fillText('音效', rowX, L.sfxRow.y + L.sfxRow.h / 2);
  drawSwitchRect(L.sfxToggle, settings.sfxOn, false);
  roundRectPath(L.sfxListen.x, L.sfxListen.y, L.sfxListen.w, L.sfxListen.h, 14);
  ctx.fillStyle = settings.sfxOn ? '#fffaf0' : '#f1ebdd';
  ctx.fill();
  ctx.strokeStyle = settings.sfxOn ? '#d9922e' : '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = settings.sfxOn ? '#b5741d' : '#b5a88f';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('试听', L.sfxListen.x + L.sfxListen.w / 2, L.sfxListen.y + L.sfxListen.h / 2 + 0.5);
  ctx.textAlign = 'left';
  drawSliderRow(L.sfxSlider, '音效音量', settings.sfxVolume, !settings.sfxOn);

  // 震动反馈
  ctx.fillStyle = '#3a2a1a';
  ctx.font = '15px sans-serif';
  ctx.fillText('震动反馈', rowX, L.vibrateRow.y + L.vibrateRow.h / 2);
  drawSwitchRect(L.vibrateToggle, settings.vibrate, false);

  // 省电模式
  ctx.fillStyle = '#3a2a1a';
  ctx.font = '15px sans-serif';
  ctx.fillText('省电模式', rowX, L.lowFxRow.y + 12);
  ctx.fillStyle = '#a8957a';
  ctx.font = '10px sans-serif';
  ctx.fillText('减少粒子与动态光效，降低耗电', rowX, L.lowFxRow.y + 27);
  drawSwitchRect(L.lowFxToggle, settings.lowFx, false);

  // 恢复默认设置
  const rb = L.resetBtn;
  roundRectPath(rb.x, rb.y, rb.w, rb.h, 8);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#5a4327';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('恢复默认设置', rb.x + rb.w / 2, rb.y + rb.h / 2 + 0.5);

  // 快捷入口：自定义面容 / 返回主页
  const fb = L.faceBtnRow;
  const hb = L.homeBtnRow;
  roundRectPath(fb.x, fb.y, fb.w, fb.h, 8);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.stroke();
  roundRectPath(hb.x, hb.y, hb.w, hb.h, 8);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.stroke();
  ctx.fillStyle = '#5a4327';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText(
    customFaceActive ? '更换面容' : '自定义面容',
    fb.x + fb.w / 2,
    fb.y + fb.h / 2 + 0.5
  );
  ctx.fillText('返回主页', hb.x + hb.w / 2, hb.y + hb.h / 2 + 0.5);

  // 玩法说明 / 隐私说明
  const helpR = L.helpBtn;
  const privacyR = L.privacyBtn;
  roundRectPath(helpR.x, helpR.y, helpR.w, helpR.h, 8);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.stroke();
  roundRectPath(privacyR.x, privacyR.y, privacyR.w, privacyR.h, 8);
  ctx.fillStyle = '#fffaf0';
  ctx.fill();
  ctx.strokeStyle = '#d9c7a3';
  ctx.stroke();
  ctx.fillStyle = '#5a4327';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('玩法说明', helpR.x + helpR.w / 2, helpR.y + helpR.h / 2 + 0.5);
  ctx.fillText('隐私说明', privacyR.x + privacyR.w / 2, privacyR.y + privacyR.h / 2 + 0.5);

  // 版本号
  ctx.fillStyle = '#a8957a';
  ctx.font = '10px sans-serif';
  ctx.fillText('版本 ' + APP_VERSION + ' · 本地单机 · 不上传数据', W / 2, L.versionY);

  if (activeHelp) drawHelpOverlay();
}

function vibrateShort(type) {
  if (!settings.vibrate) return;
  if (typeof wx.vibrateShort !== 'function') return;
  try {
    wx.vibrateShort({ type: type || 'light' });
  } catch (e) {}
}

function updateSliderValue(kind, tx) {
  const L = getSettingsLayout();
  const rect = kind === 'bgm' ? L.bgmSlider : L.sfxSlider;
  const ratio = Math.max(0, Math.min(1, (tx - rect.x) / rect.w));
  const v = Math.round(ratio * 100) / 100;
  if (kind === 'bgm') settings.bgmVolume = v;
  else settings.sfxVolume = v;
  audio.applySettings(settings);
  settingsMod.saveSettings(settings);
}

function handleSettingsTouch(tx, ty) {
  if (activeHelp) {
    const hl = getHelpLayout();
    if (inRect(hl.btn, tx, ty)) activeHelp = null;
    return;
  }
  const L = getSettingsLayout();

  if (inRect(L.backBtn, tx, ty)) {
    closeSettings();
    return;
  }
  if (inRect(L.bgmRow, tx, ty)) {
    settings.bgmOn = !settings.bgmOn;
    audio.applySettings(settings);
    settingsMod.saveSettings(settings);
    return;
  }
  if (inRect(L.sfxListen, tx, ty)) {
    audio.playSfx('buy', true);
    return;
  }
  if (inRect(L.sfxRow, tx, ty)) {
    settings.sfxOn = !settings.sfxOn;
    audio.applySettings(settings);
    settingsMod.saveSettings(settings);
    if (settings.sfxOn) audio.playSfx('click');
    return;
  }
  if (
    inRect(
      { x: L.bgmSlider.x, y: L.bgmSlider.y - 2, w: L.bgmSlider.w, h: L.bgmSlider.h + 4 },
      tx,
      ty
    )
  ) {
    activeSlider = 'bgm';
    updateSliderValue('bgm', tx);
    return;
  }
  if (
    inRect(
      { x: L.sfxSlider.x, y: L.sfxSlider.y - 2, w: L.sfxSlider.w, h: L.sfxSlider.h + 4 },
      tx,
      ty
    )
  ) {
    activeSlider = 'sfx';
    updateSliderValue('sfx', tx);
    return;
  }
  if (inRect(L.vibrateRow, tx, ty)) {
    settings.vibrate = !settings.vibrate;
    settingsMod.saveSettings(settings);
    vibrateShort('light');
    return;
  }
  if (inRect(L.lowFxRow, tx, ty)) {
    settings.lowFx = !settings.lowFx;
    settingsMod.saveSettings(settings);
    if (settings.lowFx) particles = [];
    return;
  }
  if (inRect(L.resetBtn, tx, ty)) {
    settings = settingsMod.defaults();
    settingsMod.saveSettings(settings);
    audio.applySettings(settings);
    wx.showToast({ title: '已恢复默认设置', icon: 'none' });
    return;
  }
  if (inRect(L.faceBtnRow, tx, ty)) {
    openFaceMenu();
    return;
  }
  if (inRect(L.homeBtnRow, tx, ty)) {
    backHome();
    return;
  }
  if (inRect(L.helpBtn, tx, ty)) {
    activeHelp = 'help';
    return;
  }
  if (inRect(L.privacyBtn, tx, ty)) {
    activeHelp = 'privacy';
    return;
  }
}

// 游戏页舞台背景：仙山晨雾、瀑布楼阁、云海与飘落花瓣（休闲游戏风格）
function drawSceneBackdrop() {
  const W = screenW;
  const H = scene.h;
  const top = scene.top;
  const bottom = scene.bottom;
  const fxOn = !settings.lowFx;
  const t = fxOn ? animTime : 0;

  // 天空：清晨雾蓝渐变到暖金地平
  const bg = ctx.createLinearGradient(0, top, 0, bottom);
  bg.addColorStop(0, '#cfe3ec');
  bg.addColorStop(0.45, '#e7efe8');
  bg.addColorStop(1, '#f2e8d0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, top, W, H);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, W, H);
  ctx.clip();

  // 远日与光晕
  const sx = W * 0.80;
  const sy = top + H * 0.21;
  const sr = Math.max(13, H * 0.085);
  const sg = ctx.createRadialGradient(sx, sy, sr * 0.2, sx, sy, sr * 4.6);
  sg.addColorStop(0, 'rgba(255, 248, 224, 0.95)');
  sg.addColorStop(0.18, 'rgba(255, 236, 180, 0.62)');
  sg.addColorStop(0.55, 'rgba(255, 226, 160, 0.16)');
  sg.addColorStop(1, 'rgba(255, 226, 160, 0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(sx, sy, sr * 4.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 251, 236, 0.92)';
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.fill();

  // 远山（冷青尖峰）
  const farPts = [
    [0.00, 0.62], [0.10, 0.44], [0.22, 0.58], [0.34, 0.38], [0.46, 0.56],
    [0.58, 0.47], [0.70, 0.60], [0.82, 0.42], [0.93, 0.55], [1.00, 0.48]
  ];
  ctx.beginPath();
  ctx.moveTo(0, bottom);
  for (let i = 0; i < farPts.length; i++) {
    ctx.lineTo(W * farPts[i][0], top + H * farPts[i][1]);
  }
  ctx.lineTo(W, bottom);
  ctx.closePath();
  ctx.fillStyle = 'rgba(136, 170, 192, 0.52)';
  ctx.fill();

  // 山间瀑布
  drawWaterfall(W * 0.315, top + H * 0.42, top + H * 0.72, Math.max(4, W * 0.013), 0.62, 0.15, t);
  drawWaterfall(W * 0.805, top + H * 0.45, top + H * 0.74, Math.max(3.5, W * 0.011), 0.56, 0.65, t);

  // 山巅楼阁剪影
  drawPagoda(W * 0.86, top + H * 0.585, Math.min(52, H * 0.19), '#5e7f95', 0.6);
  drawPagoda(W * 0.115, top + H * 0.625, Math.min(40, H * 0.145), '#6b899e', 0.5);

  // 中景山峦
  ctx.beginPath();
  ctx.moveTo(0, bottom);
  ctx.lineTo(0, top + H * 0.78);
  ctx.quadraticCurveTo(W * 0.12, top + H * 0.70, W * 0.28, top + H * 0.80);
  ctx.quadraticCurveTo(W * 0.44, top + H * 0.88, W * 0.60, top + H * 0.72);
  ctx.quadraticCurveTo(W * 0.76, top + H * 0.60, W * 0.90, top + H * 0.78);
  ctx.lineTo(W, top + H * 0.74);
  ctx.lineTo(W, bottom);
  ctx.closePath();
  ctx.fillStyle = 'rgba(118, 152, 170, 0.42)';
  ctx.fill();

  // 近景暖色坡地
  ctx.beginPath();
  ctx.moveTo(0, bottom);
  ctx.lineTo(0, top + H * 0.93);
  ctx.quadraticCurveTo(W * 0.26, top + H * 0.86, W * 0.52, top + H * 0.94);
  ctx.quadraticCurveTo(W * 0.78, top + H * 0.99, W, top + H * 0.88);
  ctx.lineTo(W, bottom);
  ctx.closePath();
  ctx.fillStyle = 'rgba(198, 175, 128, 0.36)';
  ctx.fill();

  // 云海
  const clouds = [
    { x: ((t * 11 + 40) % (W + 180)) - 90, y: top + H * 0.66, rx: W * 0.26, ry: H * 0.075, a: 0.46 },
    { x: W - (((t * 8 + 150) % (W + 200)) - 100), y: top + H * 0.79, rx: W * 0.32, ry: H * 0.085, a: 0.42 },
    { x: ((t * 6 + 260) % (W + 190)) - 95, y: top + H * 0.91, rx: W * 0.3, ry: H * 0.08, a: 0.36 }
  ];
  for (let i = 0; i < clouds.length; i++) {
    const c = clouds[i];
    drawCloudCluster(c.x, c.y, c.rx, c.ry, c.a);
  }

  // 飞鸟
  if (fxOn) {
    for (let i = 0; i < 2; i++) {
      const bx = ((t * (9 + i * 4) + i * W * 0.45 + 40) % (W + 60)) - 30;
      const by = top + H * 0.2 + i * 12 + Math.sin(t * 1.5 + i) * 3;
      drawBird(bx, by, 4.4 - i * 0.7, t * 5.5 + i, 0.48 - i * 0.1);
    }
  }

  // 飘落花瓣
  drawSceneryPetals(W, top, bottom, fxOn ? 10 : 5, 3.7, t);

  ctx.restore();
}

// 绘制中央仙人场景（舞台：仙人放大居中，设施环绕）
function drawScene(dt) {
  const rf = getRealmFx();
  const fx = rf.fx;
  const realmIdx = rf.idx;
  const S = scene.size;
  const cx = scene.cx;
  const feetY = scene.boxBottom - S * 0.092;
  const headY = scene.headY;
  const fxOn = !settings.lowFx;

  // 舞台背景
  drawSceneBackdrop();

  // 境界灵光背景（呼吸脉动）
  const pulse = fxOn ? 0.85 + 0.15 * Math.sin(animTime * 2.2 + realmIdx) : 0.85;
  const glowR = S * 0.64;
  const glow = ctx.createRadialGradient(cx, headY, S * 0.08, cx, headY, glowR);
  glow.addColorStop(0, fx.glow + (fx.glowA * pulse).toFixed(3) + ')');
  glow.addColorStop(0.55, fx.glow + (fx.glowA * 0.45 * pulse).toFixed(3) + ')');
  glow.addColorStop(1, fx.glow + '0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, scene.top, screenW, scene.h);

  // 地面投影
  ctx.save();
  ctx.translate(cx, feetY + 2);
  ctx.scale(1, 0.18);
  ctx.beginPath();
  ctx.arc(0, 0, S * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(90, 60, 30, 0.10)';
  ctx.fill();
  ctx.restore();

  // 环绕灵环（筑基起）
  if (fxOn) drawAuraRings(cx, headY, S, realmIdx, fx);

  // 元婴境界：环绕灵珠
  if (fxOn && realmIdx === 3) {
    for (let i = 0; i < 3; i++) {
      const ang = animTime * 0.8 + i * (Math.PI * 2 / 3);
      const ox = cx + Math.cos(ang) * S * 0.36;
      const oy = headY + Math.sin(ang) * S * 0.16;
      ctx.beginPath();
      ctx.arc(ox, oy, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#c79bff';
      ctx.fill();
    }
  }

  // 化神境界：旋转金芒星点
  if (fxOn && realmIdx === 4) {
    for (let i = 0; i < 12; i++) {
      const ang = animTime * 0.5 + i * (Math.PI / 6);
      const rr = S * (i % 2 === 0 ? 0.35 : 0.37);
      ctx.globalAlpha = 0.55 + 0.3 * Math.sin(animTime * 2.5 + i);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * rr, headY + Math.sin(ang) * rr, 2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe27a';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 仙人立绘（上下轻浮 + 点击缩放，锚定双脚）
  const bobY = Math.sin(animTime * 1.5) * S * 0.012;
  drawImmortalSprite(cx, scene.boxBottom, S, pressScale, bobY, realmIdx);

  // 金丹境界：丹田呼吸光
  if (fxOn && realmIdx === 2) {
    const coreY = scene.boxTop + S * 0.572 + Math.sin(animTime * 1.5) * S * 0.012;
    const ca = 0.28 + 0.16 * Math.sin(animTime * 3.2);
    const cg = ctx.createRadialGradient(cx, coreY, 0, cx, coreY, S * 0.12);
    cg.addColorStop(0, 'rgba(255, 224, 120, ' + ca.toFixed(3) + ')');
    cg.addColorStop(1, 'rgba(255, 224, 120, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(cx, coreY, S * 0.12, 0, Math.PI * 2);
    ctx.fill();
  }

  // 灵气粒子
  if (fxOn) {
    emitParticles(dt, fx);
    drawParticles(dt);
  } else if (particles.length) {
    particles = [];
  }

  // 设施绘制在仙人前层，避免被人物模型或灵环遮挡
  drawFacilities(dt);

  // 底部提示
  ctx.fillStyle = '#8a7658';
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('点击仙人打坐 · 每次 +' + formatClickPower(stats.clickPower) + ' 灵气', cx, scene.bottom - 4);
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
  const bw = Math.min(200, screenW - 80);
  const bh = 40;
  return { x: screenW / 2 - bw / 2, y: y0 + 176, w: bw, h: bh };
}

// 绘制境界面板（底部区域高度约 236px，采用固定偏移排版）
function drawRealmPanel() {
  const left = listLayout.left;
  const w = screenW - left - listLayout.right;
  const y0 = listLayout.top + 6;
  const h = screenH - safeBottom - y0 - 10;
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
  ctx.font = '12px sans-serif';
  ctx.fillText('当前境界', screenW / 2, y0 + 20);

  ctx.fillStyle = '#3a2a1a';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(info.current.name, screenW / 2, y0 + 46);

  ctx.fillStyle = '#d9922e';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('全局产量倍率 ×' + info.current.multiplier, screenW / 2, y0 + 74);

  // 分割线
  ctx.strokeStyle = '#e3d6bb';
  ctx.beginPath();
  ctx.moveTo(left + 20, y0 + 92);
  ctx.lineTo(left + w - 20, y0 + 92);
  ctx.stroke();

  if (info.maxReached) {
    ctx.fillStyle = '#3a2a1a';
    ctx.font = 'bold 17px sans-serif';
    ctx.fillText('已至化神，仙途无尽', screenW / 2, y0 + 132);
    ctx.fillStyle = '#8a7658';
    ctx.font = '13px sans-serif';
    ctx.fillText('你已站在此界巅峰', screenW / 2, y0 + 164);
    return;
  }

  const next = info.next;
  const ratio = Math.min(1, state.lingqi / next.requirement);

  // 下一境界与所需灵气
  ctx.fillStyle = '#3a2a1a';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('下一境界：' + next.name, screenW / 2, y0 + 114);

  ctx.fillStyle = '#8a7658';
  ctx.font = '12px sans-serif';
  ctx.fillText(
    '突破所需灵气 ' + formatNum(next.requirement) + '（当前 ' + formatNum(state.lingqi) + '）',
    screenW / 2,
    y0 + 137
  );

  // 进度条
  const barW = w - 60;
  const barX = left + 30;
  const barY = y0 + 154;
  const barH = 12;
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
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText(canBreak ? '突破至 ' + next.name : '灵气不足', btnRect.x + btnRect.w / 2, btnRect.y + btnRect.h / 2);

  // 底部说明
  ctx.fillStyle = '#8a7658';
  ctx.font = '10px sans-serif';
  ctx.fillText('突破消耗对应灵气，设施与功法全部保留', screenW / 2, y0 + 226);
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

    const cy = y + rowH / 2;
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(left, y + 2, w, rowH - 4);
    ctx.strokeStyle = '#d9c7a3';
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, y + 2.5, w - 1, rowH - 5);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3a2a1a';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(b.name, left + 10, cy - 9);

    ctx.fillStyle = '#8a7658';
    ctx.font = '11px sans-serif';
    ctx.fillText(
      '拥有 ' + owned + ' · 单个 +' + formatNum(b.baseRate) + ' · 合计 +' + formatNum(rate),
      left + 10,
      cy + 9
    );

    const bw = 100;
    const bh = 32;
    const bx = left + w - bw - 6;
    const by = cy - bh / 2;
    ctx.fillStyle = canBuy ? '#d9922e' : '#c9bfae';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('购买', bx + bw / 2, by + bh / 2 - 7);
    ctx.font = '11px sans-serif';
    ctx.fillText(formatNum(cost) + ' 灵气', bx + bw / 2, by + bh / 2 + 8);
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

    const cy = y + rowH / 2;
    ctx.fillStyle = learned ? '#f0ead8' : '#fffaf0';
    ctx.fillRect(left, y + 2, w, rowH - 4);
    ctx.strokeStyle = '#d9c7a3';
    ctx.lineWidth = 1;
    ctx.strokeRect(left + 0.5, y + 2.5, w - 1, rowH - 5);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = learned ? '#8a7658' : '#3a2a1a';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(up.name, left + 10, cy - 9);

    ctx.fillStyle = '#8a7658';
    ctx.font = '11px sans-serif';
    ctx.fillText(up.desc, left + 10, cy + 9);

    const bw = 98;
    const bh = 30;
    const bx = left + w - bw - 6;
    const by = cy - bh / 2;
    if (learned) {
      ctx.fillStyle = '#b8ad96';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('已学会', bx + bw / 2, by + bh / 2 + 0.5);
    } else {
      ctx.fillStyle = canBuy ? '#d9922e' : '#c9bfae';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('学习', bx + bw / 2, by + bh / 2 - 6);
      ctx.font = '10px sans-serif';
      ctx.fillText(formatNum(up.cost) + ' 灵气', bx + bw / 2, by + bh / 2 + 7);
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

  animTime += dt;

  if (page === 'home') {
    drawHome(dt);
  } else if (page === 'settings') {
    drawSettings();
  } else {
    tickProduction();

    // 点击缩放回弹
    if (pressScale < 1) {
      pressScale = Math.min(1, pressScale + dt * 2.4);
    }

    drawTop();
    drawScene(dt);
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
  }

  raf(loop);
}

// 触摸处理
wx.onTouchStart(function (e) {
  const t = e.touches[0];
  if (!t) return;
  const tx = t.clientX;
  const ty = t.clientY;

  // 设置页面触摸处理
  if (page === 'settings') {
    handleSettingsTouch(tx, ty);
    return;
  }

  // 主页面触摸处理
  if (page === 'home') {
    handleHomeTouch(tx, ty);
    return;
  }

  // 1. 设置按钮（从游戏页进入设置，主页/面容入口在设置页内）
  if (inRect(gameSettingsBtn, tx, ty)) {
    openSettings('game');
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
      audio.playSfx('breakthrough');
      vibrateShort('heavy');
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
      facilityPulse[idx] = 1;
      state.floatTexts.push({
        x: screenW / 2,
        y: listLayout.top + idx * rowH + rowH / 2,
        text: '-' + formatNum(res.cost),
        life: 0.8
      });
      storage.saveState(state);
      audio.playSfx('buy');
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
      audio.playSfx('buy');
    }
    return;
  }

  // 4. 点击仙人打坐
  const hdx = tx - scene.cx;
  const hdy = ty - scene.cy;
  const hrx = scene.size * 0.32;
  const hry = scene.size * 0.40;
  if ((hdx * hdx) / (hrx * hrx) + (hdy * hdy) / (hry * hry) <= 1) {
    pressScale = 0.93;
    state.lingqi += stats.clickPower;
    state.totalLingqi += stats.clickPower;
    state.clicks += 1;
    state.floatTexts.push({
      x: tx,
      y: ty - 20,
      text: '+' + formatClickPower(stats.clickPower),
      life: 0.8
    });
    if (!settings.lowFx) {
      const rf = getRealmFx();
      for (let i = 0; i < 8; i++) {
        spawnParticle(rf.fx, tx, ty, true);
      }
    }
    audio.playSfx('click');
    vibrateShort('light');
  }
});

// 音量滑杆拖动
if (typeof wx.onTouchMove === 'function') {
  wx.onTouchMove(function (e) {
    if (page !== 'settings' || !activeSlider) return;
    const t = e.touches[0];
    if (!t) return;
    updateSliderValue(activeSlider, t.clientX);
  });
}
if (typeof wx.onTouchEnd === 'function') {
  wx.onTouchEnd(function () {
    activeSlider = null;
  });
}

// 生命周期：切后台保存、回前台结算离线
let appHidden = false;
wx.onHide(function () {
  appHidden = true;
  // 仅切后台时记录离线上次时间，避免定时存档把离线时长清零
  state.lastTime = Date.now();
  storage.saveState(state);
  audio.pauseForHide();
});

wx.onShow(function () {
  appHidden = false;
  recalc();
  audio.resumeOnShow();
  if (page === 'game') {
    settleOffline();
  }
  lastTick = Date.now();
});

// 定时保存：仅在游戏页前台运行中推进 lastTime，其它情况保持离线锚点不变
setInterval(function () {
  if (!appHidden && page === 'game') {
    state.lastTime = Date.now();
  }
  storage.saveState(state);
}, 5000);

// 启动时恢复已保存的自定义面容
try {
  const savedFace = wx.getStorageSync(FACE_KEY);
  if (savedFace && typeof savedFace === 'string') {
    savedFacePath = savedFace;
    loadFacePhoto(savedFace);
  }
} catch (e) {}

// 启动（先进入主页面，点击开始/继续后再结算离线收益并进入游戏）
recalc();
audio.init(settings);
lastTick = Date.now();
loop();
