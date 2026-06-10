/* ============================================================
   PixelPort — app.js
   Portfolio Rebalance Calculator
   ============================================================ */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCIu07FTMQvOWKBZidVoHD91HHFgHvlCbA",
  authDomain: "pixelport-rebalance.firebaseapp.com",
  projectId: "pixelport-rebalance",
  storageBucket: "pixelport-rebalance.firebasestorage.app",
  messagingSenderId: "512909146399",
  appId: "1:512909146399:web:8fb76df73f8f2c3f03582a",
  measurementId: "G-Z56N5EBPM6"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

/* ── Utility ── */
function uid() {
  return Math.random().toString(36).slice(2, 10);
}

// Port ID Logic
let portId = new URLSearchParams(window.location.search).get('port');
if (!portId) {
  portId = uid();
  const url = new URL(window.location);
  url.searchParams.set('port', portId);
  window.history.replaceState({}, '', url);
}

/* ── State ── */
let state = {
  groups: [],          // { id, name, color, targetPct, assets: [{id,name,value,targetPct,color}] }
  addMoney: 0,         // เงินที่ต้องการเพิ่ม
};
const PALETTE = [
  '#00ff88', '#00e5ff', '#ffd700', '#ff2d78', '#bf5fff',
  '#ff7c00', '#39ff14', '#f72585', '#4cc9f0', '#7bf1a8',
];
let paletteIdx = 0;

function fmt(n) {
  if (Math.abs(n) >= 1_000_000) return '฿' + (n / 1_000_000).toFixed(2) + 'M';
  if (Math.abs(n) >= 1_000) return '฿' + (n / 1_000).toFixed(1) + 'K';
  return '฿' + n.toFixed(2);
}

function fmtFull(n) {
  return '฿' + n.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/* ── Storage ── */
let saveTimeout = null;
function save() {
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(async () => {
    try {
      await setDoc(doc(db, "ports", portId), state);
    } catch (e) {
      console.error("Error saving to Firestore", e);
    }
  }, 500);
}

async function load() {
  try {
    const docSnap = await getDoc(doc(db, "ports", portId));
    if (docSnap.exists()) {
      state = docSnap.data();
    } else {
      populateSampleData();
    }
    renderAll();
  } catch (e) {
    console.error("Error loading from Firestore", e);
    populateSampleData();
    renderAll();
  }
}

function populateSampleData() {
  if (state.groups.length === 0) {
    state.groups = [
      {
        id: uid(), name: 'หุ้นไทย', color: '#00ff88', targetPct: 40,
        assets: [
          { id: uid(), name: 'SET ETF', value: 50000, targetPct: 50, color: '#00ff88' },
          { id: uid(), name: 'หุ้น PTT', value: 30000, targetPct: 30, color: '#00d771' },
          { id: uid(), name: 'หุ้น KBANK', value: 20000, targetPct: 20, color: '#00b05b' },
        ]
      },
      {
        id: uid(), name: 'หุ้นต่างประเทศ', color: '#00e5ff', targetPct: 30,
        assets: [
          { id: uid(), name: 'S&P500 ETF', value: 60000, targetPct: 60, color: '#00e5ff' },
          { id: uid(), name: 'Nasdaq ETF', value: 40000, targetPct: 40, color: '#00bed4' },
        ]
      },
      {
        id: uid(), name: 'ตราสารหนี้', color: '#ffd700', targetPct: 20,
        assets: [
          { id: uid(), name: 'พันธบัตรรัฐบาล', value: 45000, targetPct: 75, color: '#ffd700' },
          { id: uid(), name: 'Bond Fund', value: 15000, targetPct: 25, color: '#e6c200' },
        ]
      },
      {
        id: uid(), name: 'ทองคำ / สินค้าโภคภัณฑ์', color: '#ff7c00', targetPct: 10,
        assets: [
          { id: uid(), name: 'Gold Fund', value: 28000, targetPct: 100, color: '#ff7c00' },
        ]
      },
    ];
    save();
  }
}

/* ── Canvas / Chart Drawing ── */
const chartInstances = {};

function drawDonut(canvas, segments, opts = {}) {
  const {
    innerRadiusRatio = 0.58,
    gap = 0.015,
    pixelSize = 2,
    glowColor = null,
    animated = false,
  } = opts;

  const dpr = window.devicePixelRatio || 1;
  const w = canvas.offsetWidth || canvas.width;
  const h = canvas.offsetHeight || canvas.height;

  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const outerR = Math.min(w, h) / 2 - 6;
  const innerR = outerR * innerRadiusRatio;

  const total = segments.reduce((s, seg) => s + (seg.value || 0), 0);

  if (total === 0) {
    // Draw placeholder ring
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(42,58,92,0.4)';
    ctx.fill();
    return;
  }

  let startAngle = -Math.PI / 2;

  segments.forEach((seg) => {
    if (!seg.value || seg.value <= 0) return;
    const fraction = seg.value / total;
    const endAngle = startAngle + fraction * Math.PI * 2 - gap;

    // Glow effect
    if (seg.color) {
      ctx.save();
      ctx.shadowColor = seg.color;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, outerR, startAngle + gap / 2, endAngle);
      ctx.arc(cx, cy, innerR, endAngle, startAngle + gap / 2, true);
      ctx.closePath();
      ctx.fillStyle = seg.color;
      ctx.fill();
      ctx.restore();

      // Inner pixel highlight
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, outerR, startAngle + gap / 2, endAngle);
      ctx.arc(cx, cy, innerR, endAngle, startAngle + gap / 2, true);
      ctx.closePath();
      const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      grad.addColorStop(0, 'rgba(255,255,255,0.08)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.02)');
      grad.addColorStop(1, 'rgba(0,0,0,0.1)');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.restore();
    }

    startAngle = endAngle + gap;
  });

  // Pixel-art inner ring decoration
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(42,58,92,0.8)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, innerR - 3, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(0,229,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/* ── Compute total value per group ── */
function groupTotal(g) {
  return g.assets.reduce((s, a) => s + (parseFloat(a.value) || 0), 0);
}

function allGroupsTotal() {
  return state.groups.reduce((s, g) => s + groupTotal(g), 0);
}

/* ── Render ── */
function renderAll() {
  renderMainChart();
  renderTargetBar();
  renderRebalance();
  renderGroupsGrid();
  renderHeader();
}

/* ── Header ── */
function renderHeader() {
  const total = allGroupsTotal();
  document.getElementById('totalValHeader').textContent = fmt(total);
}

/* ── Main Chart ── */
function renderMainChart() {
  const canvas = document.getElementById('mainChart');
  const total = allGroupsTotal();

  document.getElementById('mainTotalValue').textContent = fmt(total);

  const segments = state.groups.map(g => ({
    label: g.name,
    value: groupTotal(g),
    color: g.color,
  }));

  drawDonut(canvas, segments, { innerRadiusRatio: 0.6 });

  // Legend
  const legend = document.getElementById('mainLegend');
  if (state.groups.length === 0) {
    legend.innerHTML = '';
    return;
  }

  const groupTotalsMap = state.groups.map(g => ({
    g,
    val: groupTotal(g),
    pct: total > 0 ? (groupTotal(g) / total * 100) : 0,
  }));

  legend.innerHTML = groupTotalsMap.map(({ g, val, pct }) => `
    <div class="legend-item" title="${g.name}: ${fmtFull(val)} (${pct.toFixed(1)}%)">
      <div class="legend-dot" style="background:${g.color};box-shadow:0 0 6px ${g.color}80"></div>
      <span>${g.name}</span>
      <span style="font-family:var(--pixel-font);font-size:0.38rem;color:${g.color}">${pct.toFixed(1)}%</span>
    </div>
  `).join('');
}

/* ── Target Bar ── */
function renderTargetBar() {
  const bar = document.getElementById('targetBar');
  const display = document.getElementById('targetPercentDisplay');
  const warn = document.getElementById('targetWarning');
  const totalTarget = state.groups.reduce((s, g) => s + (parseFloat(g.targetPct) || 0), 0);

  display.textContent = `${totalTarget.toFixed(1)} / 100%`;

  if (state.groups.length === 0) {
    bar.innerHTML = '';
    warn.style.display = 'none';
    return;
  }

  bar.innerHTML = state.groups.map(g => {
    const pct = clamp(parseFloat(g.targetPct) || 0, 0, 100);
    return `<div class="target-bar-seg" style="
      width:${pct}%;
      background:${g.color};
      box-shadow:0 0 8px ${g.color}60;
      min-width:${pct > 0 ? '4px' : '0'}
    " title="${g.name}: ${pct}%"></div>`;
  }).join('');

  if (Math.abs(totalTarget - 100) > 0.5) {
    warn.style.display = 'block';
    display.style.color = 'var(--neon-pink)';
  } else {
    warn.style.display = 'none';
    display.style.color = 'var(--neon-green)';
  }
}

/* ── Rebalance Calculation ── */
function renderRebalance() {
  const resultEl = document.getElementById('rebalanceResult');
  const total = allGroupsTotal() + (parseFloat(state.addMoney) || 0);
  const totalTarget = state.groups.reduce((s, g) => s + (parseFloat(g.targetPct) || 0), 0);

  if (state.groups.length === 0) {
    resultEl.innerHTML = `<div class="empty-state"><div class="pixel-coin-anim">🪙</div><p>เพิ่มสินทรัพย์และกรอกมูลค่าเพื่อดูผล Rebalance</p></div>`;
    return;
  }

  if (Math.abs(totalTarget - 100) > 0.5) {
    resultEl.innerHTML = `<div class="empty-state" style="color:var(--neon-pink)">⚠️ กรุณาตั้งสัดส่วนรวมให้เท่ากับ 100% ก่อน</div>`;
    return;
  }

  if (total === 0) {
    resultEl.innerHTML = `<div class="empty-state"><div class="pixel-coin-anim">💰</div><p>กรอกมูลค่าสินทรัพย์เพื่อคำนวณ</p></div>`;
    return;
  }

  const items = state.groups.map(g => {
    const currentVal = groupTotal(g);
    const targetPct = parseFloat(g.targetPct) || 0;
    const targetVal = total * targetPct / 100;
    const diff = targetVal - currentVal;
    const currentPct = total > 0 ? (currentVal / total * 100) : 0;
    const drift = Math.abs(currentPct - targetPct);
    return { g, currentVal, targetVal, diff, currentPct, targetPct, drift };
  });

  resultEl.innerHTML = items.map(item => {
    const { g, currentVal, targetVal, diff, currentPct, targetPct, drift } = item;
    const actionClass = Math.abs(diff) < 1 ? 'ok' : diff > 0 ? 'buy' : 'sell';
    const actionLabel = Math.abs(diff) < 1 ? '✓ OK' : diff > 0 ? '▲ ซื้อ' : '▼ ขาย';

    let assetItemsHtml = '';
    const hasAnyTarget = g.assets.some(a => a.targetPct != null && a.targetPct !== '');
    if (hasAnyTarget) {
      const assetList = g.assets.map(a => {
        const aTgtPct = parseFloat(a.targetPct) || 0;
        const aTgtVal = targetVal * (aTgtPct / 100);
        const aCurVal = parseFloat(a.value) || 0;
        const aDiff = aTgtVal - aCurVal;

        const aActionClass = Math.abs(aDiff) < 1 ? 'ok' : aDiff > 0 ? 'buy' : 'sell';
        const aActionLabel = Math.abs(aDiff) < 1 ? '✓' : aDiff > 0 ? '▲' : '▼';
        const aColor = a.color || g.color;

        return `
          <div class="result-sub-item ${aActionClass}">
            <div class="result-sub-item-dot" style="background:${aColor};"></div>
            <div style="flex:1;min-width:0">
              <div class="result-sub-item-name">${a.name || 'ไม่ระบุชื่อ'}</div>
            </div>
            <div class="result-item-action ${aActionClass}" style="font-size:1rem;padding:2px 4px">${aActionLabel}</div>
            <div class="result-item-amount" style="font-size:1rem; color:${aActionClass === 'ok' ? 'var(--neon-cyan)' : aActionClass === 'buy' ? 'var(--neon-green)' : 'var(--neon-pink)'}">
              ${Math.abs(aDiff) < 1 ? '—' : (aDiff > 0 ? '+' : '') + fmt(aDiff)}
            </div>
          </div>
        `;
      }).join('');

      assetItemsHtml = `<div class="result-sub-list">${assetList}</div>`;
    }

    return `
      <div class="result-group">
        <div class="result-item ${actionClass}">
          <div class="result-item-dot" style="background:${g.color};box-shadow:0 0 6px ${g.color}80"></div>
          <div style="flex:1;min-width:0">
            <div class="result-item-name">${g.name}</div>
            <div style="font-size:1rem;color:var(--text-dim);font-family:var(--vt-font);margin-top:2px">
              ปัจจุบัน ${currentPct.toFixed(1)}% → เป้า ${targetPct.toFixed(1)}%
            </div>
          </div>
          <div class="result-item-action ${actionClass}">${actionLabel}</div>
          <div class="result-item-amount" style="color:${actionClass === 'ok' ? 'var(--neon-cyan)' : actionClass === 'buy' ? 'var(--neon-green)' : 'var(--neon-pink)'}">
            ${Math.abs(diff) < 1 ? '—' : (diff > 0 ? '+' : '') + fmt(diff)}
          </div>
        </div>
        ${assetItemsHtml}
      </div>`;
  }).join('');
}

/* ── Groups Grid ── */
function renderGroupsGrid() {
  const grid = document.getElementById('groupsGrid');
  const badge = document.getElementById('groupsCount');

  badge.textContent = `${state.groups.length} ประเภท`;

  if (state.groups.length === 0) {
    grid.innerHTML = `
      <div class="empty-groups">
        <div class="pixel-chest">🗃️</div>
        <p>ยังไม่มีประเภทสินทรัพย์</p>
        <p style="font-size:0.75rem;opacity:0.6;margin-top:6px">เพิ่มประเภทสินทรัพย์ด้านบนเพื่อเริ่มต้น</p>
      </div>`;
    return;
  }

  grid.innerHTML = '';
  state.groups.forEach(g => {
    const card = buildGroupCard(g);
    grid.appendChild(card);
    // Draw sub chart after mounting
    const canvas = card.querySelector(`[data-chart="${g.id}"]`);
    if (canvas) drawSubChart(canvas, g);
  });
}

function buildGroupCard(g) {
  const total = groupTotal(g);
  const allTotal = allGroupsTotal();
  const allTotalWithAdd = allTotal + (parseFloat(state.addMoney) || 0);
  const targetPct = parseFloat(g.targetPct) || 0;
  const currentPct = allTotal > 0 ? (total / allTotal * 100) : 0;
  const drift = Math.abs(currentPct - targetPct);
  const driftClass = drift < 2 ? 'good' : drift < 5 ? 'warn' : 'danger';
  const driftEmoji = drift < 2 ? '✓' : drift < 5 ? '⚠' : '🚨';

  // Compute asset target warning
  const totalAssetTarget = g.assets.reduce((s, a) => s + (parseFloat(a.targetPct) || 0), 0);
  const hasAnyAssetTarget = g.assets.some(a => a.targetPct != null && a.targetPct !== '');
  const assetTargetWarn = hasAnyAssetTarget && Math.abs(totalAssetTarget - 100) > 0.5;
  const assetTargetWarnMsg = assetTargetWarn
    ? `⚠ % รวม asset = ${totalAssetTarget.toFixed(1)}% (ควรรวมเป็น 100%)`
    : '';

  const div = document.createElement('div');
  div.className = 'group-card pixel-card';
  div.dataset.groupId = g.id;

  div.innerHTML = `
    <div class="group-header">
      <div class="group-color-badge" style="background:${g.color};box-shadow:0 0 10px ${g.color}80;color:${g.color}"></div>
      <span class="group-name">${g.name}</span>
      <span class="group-target-badge">เป้า ${targetPct}%</span>
      <button class="btn-pixel btn-del" onclick="deleteGroup('${g.id}')" title="ลบประเภท">✕</button>
    </div>

    <!-- Sub Donut Chart + Info -->
    <div class="sub-chart-wrapper">
      <div class="sub-chart-canvas-wrap">
        <canvas data-chart="${g.id}" width="130" height="130"></canvas>
        <div class="sub-chart-center">
          <div class="sub-center-value">${fmt(total)}</div>
          <div class="sub-center-label">ปัจจุบัน</div>
        </div>
      </div>
      <div class="sub-chart-info">
        <!-- Row 1: % จริง และ % เป้า -->
        <div class="group-totals">
          <div class="group-stat">
            <div class="group-stat-label">% จริง</div>
            <div class="group-stat-value neutral">${currentPct.toFixed(1)}%</div>
          </div>
          <div class="group-stat">
            <div class="group-stat-label">% เป้า</div>
            <div class="group-stat-value" style="color:${g.color}">${targetPct}%</div>
          </div>
        </div>
        <!-- Row 2: Drift (แยก row) -->
        <div class="drift-row">
          <div class="drift-row-top">
            <span class="drift-row-label">Drift</span>
            <span class="group-stat-value ${drift < 2 ? 'positive' : drift < 5 ? '' : 'negative'}">
              ${drift.toFixed(1)}%
            </span>
          </div>
          <div class="drift-bar-wrap">
            <div class="drift-bar-fill" style="
              width:${clamp(currentPct / Math.max(targetPct, 0.01) * 100, 0, 100)}%;
              background: ${drift < 2 ? 'var(--neon-green)' : drift < 5 ? 'var(--neon-orange)' : 'var(--neon-pink)'};
            "></div>
          </div>
          <div class="drift-badge ${driftClass}">${driftEmoji} ${drift < 2 ? 'สมดุลดี' : drift < 5 ? 'ควรปรับ' : 'ต้อง Rebalance'}</div>

        </div>
      </div>
    </div>

    <!-- Asset List -->
    <div class="group-assets-list" id="assets-${g.id}">
      ${g.assets.map((a, i) => buildAssetItemHTML(g.id, a, a.color || shadeColor(g.color, i * 18 - (g.assets.length - 1) * 9))).join('')}
    </div>
    <button class="btn-add-asset" onclick="addAsset('${g.id}')">⊕ เพิ่มสินทรัพย์ใน ${g.name}</button>
    <div class="asset-target-warning" style="display:${assetTargetWarn ? 'block' : 'none'}">${assetTargetWarnMsg}</div>

    <!-- Sub Legend -->
    <div class="group-footer">
      <div class="sub-legend" id="sub-legend-${g.id}">
        ${buildSubLegendHTML(g)}
      </div>
    </div>
  `;

  return div;
}

function buildAssetItemHTML(groupId, a, defaultColor) {
  const assetTarget = a.targetPct != null ? a.targetPct : '';
  const cColor = a.color || defaultColor || '#ffffff';
  return `
    <div class="asset-item" id="asset-row-${a.id}">
      <input type="color" class="asset-color-picker pixel-color" value="${cColor}" title="สีสินทรัพย์" onchange="updateAssetColor('${groupId}','${a.id}',this.value)" />
      <input
        type="text"
        class="asset-name-input"
        placeholder="ชื่อสินทรัพย์"
        value="${escHtml(a.name)}"
        onchange="updateAssetName('${groupId}','${a.id}',this.value)"
        oninput="updateAssetName('${groupId}','${a.id}',this.value)"
      />
      <input
        type="number"
        class="asset-value-input"
        placeholder="มูลค่า (฿)"
        value="${a.value || ''}"
        min="0"
        step="0.01"
        onchange="updateAssetValue('${groupId}','${a.id}',this.value)"
        oninput="updateAssetValue('${groupId}','${a.id}',this.value)"
      />
      <div class="asset-target-wrap">
        <input
          type="number"
          class="asset-target-input"
          placeholder="%"
          value="${assetTarget}"
          min="0"
          max="100"
          step="0.1"
          title="สัดส่วนเป้าหมายของ asset นี้ใน sub port (%)"
          onchange="updateAssetTargetPct('${groupId}','${a.id}',this.value)"
          oninput="updateAssetTargetPct('${groupId}','${a.id}',this.value)"
        />
        <span class="asset-target-unit">%</span>
      </div>
      <button class="btn-asset-del" onclick="deleteAsset('${groupId}','${a.id}')" title="ลบ">✕</button>
    </div>`;
}

function buildSubLegendHTML(g) {
  const total = groupTotal(g);
  const totalAssetTarget = g.assets.reduce((s, a) => s + (parseFloat(a.targetPct) || 0), 0);
  const targetOk = Math.abs(totalAssetTarget - 100) <= 0.5 || totalAssetTarget === 0;
  return g.assets.map((a, i) => {
    const pct = total > 0 ? (parseFloat(a.value || 0) / total * 100) : 0;
    const tgt = parseFloat(a.targetPct) || 0;
    const hasTgt = a.targetPct != null && a.targetPct !== '';
    const diff = hasTgt ? pct - tgt : null;
    const driftColor = diff === null ? '' : Math.abs(diff) < 2 ? 'var(--neon-green)' : Math.abs(diff) < 5 ? 'var(--neon-orange)' : 'var(--neon-pink)';
    const assetColor = a.color || shadeColor(g.color, i * 18 - (g.assets.length - 1) * 9);
    return `
      <div class="sub-legend-item">
        <div class="sub-legend-dot" style="background:${assetColor};box-shadow:0 0 4px ${assetColor}80"></div>
        <span>${a.name || '?'} <span style="color:var(--neon-cyan)">${pct.toFixed(0)}%</span>${hasTgt ? `<span style="color:${driftColor};margin-left:3px">(เป้า ${tgt}%)</span>` : ''}</span>
      </div>`;
  }).join('') + (g.assets.length > 0 && totalAssetTarget > 0 ? `
    <div class="sub-legend-total-row ${targetOk ? 'ok' : 'warn'}">
      รวม ${totalAssetTarget.toFixed(1)}% ${targetOk ? '✓' : '⚠'}
    </div>` : '');
}

function drawSubChart(canvas, g) {
  const segments = g.assets.map((a, i) => ({
    label: a.name,
    value: parseFloat(a.value) || 0,
    color: a.color || shadeColor(g.color, i * 18 - (g.assets.length - 1) * 9),
  }));
  drawDonut(canvas, segments, { innerRadiusRatio: 0.55 });
}

function shadeColor(hex, amount) {
  // Lighten/darken a hex color by amount (-100 to 100)
  let r = parseInt(hex.slice(1, 3), 16);
  let gr = parseInt(hex.slice(3, 5), 16);
  let b = parseInt(hex.slice(5, 7), 16);
  r = clamp(Math.round(r + amount * 2), 0, 255);
  gr = clamp(Math.round(gr + amount * 2), 0, 255);
  b = clamp(Math.round(b + amount * 2), 0, 255);
  return "#" + (1 << 24 | r << 16 | gr << 8 | b).toString(16).slice(1);
}

function escHtml(str) {
  return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ── Actions ── */
function addGroup() {
  const nameEl = document.getElementById('newGroupName');
  const targetEl = document.getElementById('newGroupTarget');
  const colorEl = document.getElementById('newGroupColor');

  const name = nameEl.value.trim();
  const target = parseFloat(targetEl.value) || 0;
  const color = colorEl.value;

  if (!name) {
    nameEl.focus();
    nameEl.style.borderColor = 'var(--neon-pink)';
    setTimeout(() => nameEl.style.borderColor = '', 1000);
    return;
  }
  if (target <= 0 || target > 100) {
    targetEl.focus();
    targetEl.style.borderColor = 'var(--neon-pink)';
    setTimeout(() => targetEl.style.borderColor = '', 1000);
    return;
  }

  state.groups.push({
    id: uid(),
    name,
    color,
    targetPct: target,
    assets: [],
  });

  nameEl.value = '';
  targetEl.value = '';
  // Rotate palette
  paletteIdx = (paletteIdx + 1) % PALETTE.length;
  colorEl.value = PALETTE[paletteIdx];

  save();
  renderAll();
}

function deleteGroup(id) {
  if (!confirm('ลบประเภทนี้?')) return;
  state.groups = state.groups.filter(g => g.id !== id);
  save();
  renderAll();
}

function addAsset(groupId) {
  const g = state.groups.find(g => g.id === groupId);
  if (!g) return;
  const newColor = shadeColor(g.color, g.assets.length * 18 - g.assets.length * 9);
  g.assets.push({ id: uid(), name: '', value: 0, targetPct: null, color: newColor });
  save();
  // Re-render just the asset list and chart for speed
  const list = document.getElementById(`assets-${groupId}`);
  if (list) {
    list.innerHTML = g.assets.map((a, i) => buildAssetItemHTML(groupId, a, a.color || shadeColor(g.color, i * 18 - (g.assets.length - 1) * 9))).join('');
  }
  const canvas = document.querySelector(`[data-chart="${groupId}"]`);
  if (canvas) drawSubChart(canvas, g);
  // Update sub legend
  const legendEl = document.getElementById(`sub-legend-${groupId}`);
  if (legendEl) legendEl.innerHTML = buildSubLegendHTML(g);
  // Update totals
  renderMainChart();
  renderRebalance();
  renderHeader();
}

function deleteAsset(groupId, assetId) {
  const g = state.groups.find(g => g.id === groupId);
  if (!g) return;
  g.assets = g.assets.filter(a => a.id !== assetId);
  save();
  partialRefreshGroup(groupId);
}

function updateAssetName(groupId, assetId, value) {
  const g = state.groups.find(g => g.id === groupId);
  if (!g) return;
  const a = g.assets.find(a => a.id === assetId);
  if (a) a.name = value;
  save();
  // Update legend only
  const legendEl = document.getElementById(`sub-legend-${groupId}`);
  if (legendEl) legendEl.innerHTML = buildSubLegendHTML(g);
}

function updateAssetValue(groupId, assetId, value) {
  const g = state.groups.find(g => g.id === groupId);
  if (!g) return;
  const a = g.assets.find(a => a.id === assetId);
  if (a) a.value = parseFloat(value) || 0;
  save();
  partialRefreshGroup(groupId);
}

function updateAssetTargetPct(groupId, assetId, value) {
  const g = state.groups.find(g => g.id === groupId);
  if (!g) return;
  const a = g.assets.find(a => a.id === assetId);
  if (a) a.targetPct = value === '' ? null : (parseFloat(value) || 0);
  save();
  // Update sub legend to reflect new target
  const legendEl = document.getElementById(`sub-legend-${groupId}`);
  if (legendEl) legendEl.innerHTML = buildSubLegendHTML(g);
  // Highlight warning if total != 100
  const totalAssetTarget = g.assets.reduce((s, aa) => s + (parseFloat(aa.targetPct) || 0), 0);
  const hasAnyTarget = g.assets.some(aa => aa.targetPct != null && aa.targetPct !== '');
  const card = document.querySelector(`[data-group-id="${groupId}"]`);
  if (card) {
    const warnEl = card.querySelector('.asset-target-warning');
    if (warnEl) {
      if (hasAnyTarget && Math.abs(totalAssetTarget - 100) > 0.5) {
        warnEl.style.display = 'block';
        warnEl.textContent = `⚠ % รวม asset = ${totalAssetTarget.toFixed(1)}% (ควรรวมเป็น 100%)`;
      } else {
        warnEl.style.display = 'none';
      }
    }
  }
}

function updateAssetColor(groupId, assetId, value) {
  const g = state.groups.find(g => g.id === groupId);
  if (!g) return;
  const a = g.assets.find(a => a.id === assetId);
  if (a) a.color = value;
  save();
  partialRefreshGroup(groupId);
}

function partialRefreshGroup(groupId) {
  const g = state.groups.find(g => g.id === groupId);
  if (!g) return;

  // Re-render sub chart
  const canvas = document.querySelector(`[data-chart="${groupId}"]`);
  if (canvas) drawSubChart(canvas, g);

  // Update sub center value
  const total = groupTotal(g);
  const centerVal = document.querySelector(`[data-chart="${groupId}"]`)
    ?.closest('.sub-chart-canvas-wrap')
    ?.querySelector('.sub-center-value');
  if (centerVal) centerVal.textContent = fmt(total);

  // Update sub legend
  const legendEl = document.getElementById(`sub-legend-${groupId}`);
  if (legendEl) legendEl.innerHTML = buildSubLegendHTML(g);

  // Update group card stats
  const allTotal = allGroupsTotal();
  const allTotalWithAdd = allTotal + (parseFloat(state.addMoney) || 0);
  const currentPct = allTotal > 0 ? (total / allTotal * 100) : 0;
  const drift = Math.abs(currentPct - (parseFloat(g.targetPct) || 0));
  const card = document.querySelector(`[data-group-id="${groupId}"]`);
  if (card) {
    // % จริง — statVals[0] ยังคงอยู่ใน group-totals
    const statVals = card.querySelectorAll('.group-totals .group-stat-value');
    if (statVals[0]) { statVals[0].textContent = currentPct.toFixed(1) + '%'; }

    // Drift value — ตอนนี้อยู่ใน drift-row-top (span.group-stat-value)
    const driftVal = card.querySelector('.drift-row-top .group-stat-value');
    if (driftVal) {
      driftVal.textContent = drift.toFixed(1) + '%';
      driftVal.className = `group-stat-value ${drift < 2 ? 'positive' : drift < 5 ? '' : 'negative'}`;
    }

    // Update drift bar
    const driftBarFill = card.querySelector('.drift-bar-fill');
    if (driftBarFill) {
      const tgt = parseFloat(g.targetPct) || 0;
      driftBarFill.style.width = clamp(currentPct / Math.max(tgt, 0.01) * 100, 0, 100) + '%';
      driftBarFill.style.background = drift < 2 ? 'var(--neon-green)' : drift < 5 ? 'var(--neon-orange)' : 'var(--neon-pink)';
    }

    // Drift badge
    const driftBadge = card.querySelector('.drift-badge');
    if (driftBadge) {
      driftBadge.className = `drift-badge ${drift < 2 ? 'good' : drift < 5 ? 'warn' : 'danger'}`;
      driftBadge.textContent = `${drift < 2 ? '✓' : drift < 5 ? '⚠' : '🚨'} ${drift < 2 ? 'สมดุลดี' : drift < 5 ? 'ควรปรับ' : 'ต้อง Rebalance'}`;
    }

    // Sub center
    const subCenter = card.querySelector('.sub-center-value');
    if (subCenter) subCenter.textContent = fmt(total);
  }

  renderMainChart();
  renderRebalance();
  renderHeader();
}

function resetAll() {
  if (!confirm('รีเซ็ตทั้งหมด? ข้อมูลจะถูกลบ')) return;
  state = { groups: [], addMoney: 0 };
  save();
  renderAll();
}

/* ── Pixel Background Stars ── */
function initPixelBg() {
  const bg = document.getElementById('pixelBg');
  const count = 60;
  for (let i = 0; i < count; i++) {
    const star = document.createElement('div');
    star.className = 'pixel-star';
    star.style.cssText = `
      left: ${Math.random() * 100}%;
      top: ${Math.random() * 100}%;
      --dur: ${2 + Math.random() * 4}s;
      --delay: ${Math.random() * 5}s;
      --max-op: ${0.2 + Math.random() * 0.5};
      background: ${Math.random() > 0.5 ? 'var(--neon-cyan)' : Math.random() > 0.5 ? 'var(--neon-gold)' : 'var(--neon-green)'};
      width: ${Math.random() > 0.7 ? 3 : 2}px;
      height: ${Math.random() > 0.7 ? 3 : 2}px;
    `;
    bg.appendChild(star);
  }
}

/* ── Keyboard shortcuts ── */
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    addGroup();
  }
});

/* ── Event Listeners ── */
document.getElementById('addGroupBtn').addEventListener('click', addGroup);
document.getElementById('resetBtn').addEventListener('click', resetAll);

document.getElementById('newGroupName').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') document.getElementById('newGroupTarget').focus();
});

document.getElementById('newGroupTarget').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') addGroup();
});

/* ── Global Exports for Inline Handlers ── */
window.addGroup = addGroup;
window.deleteGroup = deleteGroup;
window.addAsset = addAsset;
window.deleteAsset = deleteAsset;
window.updateAssetName = updateAssetName;
window.updateAssetValue = updateAssetValue;
window.updateAssetTargetPct = updateAssetTargetPct;
window.updateAssetColor = updateAssetColor;
window.resetAll = resetAll;

/* ── Init ── */
initPixelBg();
document.getElementById('newGroupColor').value = PALETTE[0];
load();
