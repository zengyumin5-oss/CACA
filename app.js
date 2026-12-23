'use strict';

/* ------------------------------------------------------------------ *
 *  CaCa — local-first food journal
 *  All records and processed-food data live in localStorage.  No images
 *  are stored.  OCR is provided by the local server's macOS Vision tool.
 * ------------------------------------------------------------------ */

const STORAGE_KEY = 'food-journal-state-v1';
const APP_VERSION = 1;

const MEALS = [
  { id: 'breakfast', label: '早餐' },
  { id: 'lunch', label: '午餐' },
  { id: 'dinner', label: '晚餐' },
  { id: 'snack', label: '加餐' },
];
const MEAL_BY_ID = Object.fromEntries(MEALS.map(m => [m.id, m]));
const MEAL_ORDER = MEALS.map(m => m.id);

const SOURCE_LABELS = {
  label: '包装标签',
  natural: '天然参照',
  naturalDB: '天然库',
};

const FULL_NUTRIENT_META = [
  { key: 'edible', label: '食部', unit: '%' },
  { key: 'water', label: '水分', unit: 'g' },
  { key: 'energy_kj', label: '能量', unit: 'kJ' },
  { key: 'protein', label: '蛋白质', unit: 'g' },
  { key: 'fat', label: '脂肪', unit: 'g' },
  { key: 'cholesterol', label: '胆固醇', unit: 'mg' },
  { key: 'ash', label: '灰分', unit: 'g' },
  { key: 'carbohydrate', label: '碳水化合物', unit: 'g' },
  { key: 'dietary_fiber', label: '总膳食纤维', unit: 'g' },
  { key: 'carotene', label: '胡萝卜素', unit: 'μg' },
  { key: 'vitamin_a', label: '维生素A', unit: 'μg' },
  { key: 'alpha_te', label: 'α-TE', unit: 'mg' },
  { key: 'thiamin', label: '硫胺素', unit: 'mg' },
  { key: 'riboflavin', label: '核黄素', unit: 'mg' },
  { key: 'niacin', label: '烟酸', unit: 'mg' },
  { key: 'vitamin_c', label: '维生素C', unit: 'mg' },
  { key: 'calcium', label: '钙', unit: 'mg' },
  { key: 'phosphorus', label: '磷', unit: 'mg' },
  { key: 'potassium', label: '钾', unit: 'mg' },
  { key: 'sodium', label: '钠', unit: 'mg' },
  { key: 'magnesium', label: '镁', unit: 'mg' },
  { key: 'iron', label: '铁', unit: 'mg' },
  { key: 'zinc', label: '锌', unit: 'mg' },
  { key: 'selenium', label: '硒', unit: 'μg' },
  { key: 'copper', label: '铜', unit: 'mg' },
  { key: 'manganese', label: '锰', unit: 'mg' },
  { key: 'iodine', label: '碘', unit: 'μg' },
  { key: 'sfa', label: '饱和脂肪酸', unit: '%' },
  { key: 'mufa', label: '单不饱和脂肪酸', unit: '%' },
  { key: 'pufa', label: '多不饱和脂肪酸', unit: '%' },
  { key: 'fatty_total', label: '脂肪酸合计', unit: '%' },
];
const FULL_META_BY_KEY = Object.fromEntries(FULL_NUTRIENT_META.map(m => [m.key, m]));
const MAIN_NUTRIENT_META = [
  { key: 'kcal', label: '能量', unit: 'kcal' },
  { key: 'protein', label: '蛋白质', unit: 'g' },
  { key: 'fat', label: '脂肪', unit: 'g' },
  { key: 'carbohydrate', label: '碳水', unit: 'g' },
  { key: 'dietary_fiber', label: '膳食纤维', unit: 'g' },
  { key: 'sodium', label: '钠', unit: 'mg' },
];
const MAIN_KEYS = ['energy_kj', 'protein', 'fat', 'carbohydrate', 'dietary_fiber', 'sodium'];

const state = {
  version: APP_VERSION,
  records: [],
  processedFoods: [],
  recentNaturalIds: [],
};

let foods = [];
let foodById = new Map();
let currentDate = localDate(new Date());
let currentView = 'today';
let archiveQuery = '';
let addState = null;
let editorState = null;
let sheetCleanup = null;
let menuOpen = false;
let toastTimer = null;
let serverOcrAvailable = false;

/* ---------------------------- helpers ---------------------------- */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function uid(prefix = 'r') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function localDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseLocalDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(s, n) {
  const d = parseLocalDate(s);
  d.setDate(d.getDate() + n);
  return localDate(d);
}

function todayStr() {
  return localDate(new Date());
}

function formatDateLong(s) {
  const d = parseLocalDate(s);
  const today = todayStr();
  if (s === today) return '今天';
  if (s === addDays(today, -1)) return '昨天';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

function formatDateFull(s) {
  const d = parseLocalDate(s);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch (e) {
    return '';
  }
}

function numberOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  if (v === 'Tr') return 'Tr';
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function isNumberLike(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function formatValue(v, digits = 1) {
  if (v === null || v === undefined) return '-';
  if (v === 'Tr') return 'Tr';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

function formatKcal(v) {
  if (v === null || v === undefined) return '-';
  if (v === 'Tr') return 'Tr';
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return Math.round(n).toLocaleString('zh-CN');
}

function formatWeight(v, unit) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  const text = n.toLocaleString('zh-CN', { maximumFractionDigits: 1 });
  return `${text}${unit || 'g'}`;
}

function formatKcalValue(v) {
  if (!Number.isFinite(Number(v))) return null;
  return Math.round(Number(v) * 10) / 10;
}

function mealLabel(meal) {
  return (MEAL_BY_ID[meal] && MEAL_BY_ID[meal].label) || meal || '其他';
}

function sourceLabel(source) {
  return SOURCE_LABELS[source] || source || '';
}

function defaultMeal() {
  const h = new Date().getHours();
  if (h >= 5 && h < 10) return 'breakfast';
  if (h >= 10 && h < 11) return 'snack';
  if (h >= 11 && h < 14) return 'lunch';
  if (h >= 14 && h < 17) return 'snack';
  if (h >= 17 && h < 21) return 'dinner';
  return 'snack';
}

function normalizeForSearch(text) {
  return String(text || '').toLowerCase()
    .replace(/[\s()（）\[\]【】,，.。·、:：;；+＋\-—_/\\]/g, '');
}

function roundNumber(n, digits = 1) {
  if (!Number.isFinite(Number(n))) return n;
  const f = 10 ** digits;
  return Math.round(Number(n) * f) / f;
}

/* ------------------------ nutrition helpers ---------------------- */

function amountConvert(amount, fromUnit, toUnit, density = 1) {
  const a = Number(amount) || 0;
  if (fromUnit === toUnit) return a;
  const d = Number(density) > 0 ? Number(density) : 1;
  if (fromUnit === 'ml' && toUnit === 'g') return a * d;
  if (fromUnit === 'g' && toUnit === 'ml') return a / d;
  return a;
}

function naturalPer100(food) {
  const n = food.nutrients || {};
  return {
    unit: 'g',
    energy_kj: numberOrNull(n.energy_kj),
    protein: numberOrNull(n.protein),
    fat: numberOrNull(n.fat),
    carbohydrate: numberOrNull(n.carbohydrate),
    dietary_fiber: numberOrNull(n.dietary_fiber),
    sodium: numberOrNull(n.sodium),
    density: Number(food.density) > 0 ? Number(food.density) : 1,
  };
}

function processedPer100(food) {
  return {
    unit: food.basisUnit === 'ml' ? 'ml' : 'g',
    energy_kj: numberOrNull(food.energy_kj),
    protein: numberOrNull(food.protein),
    fat: numberOrNull(food.fat),
    carbohydrate: numberOrNull(food.carbohydrate),
    dietary_fiber: numberOrNull(food.dietary_fiber),
    sodium: numberOrNull(food.sodium),
    density: Number(food.density) > 0 ? Number(food.density) : 1,
  };
}

function calcFromPer100(per100, amount, unit, density = 1) {
  const p = per100 || {};
  const targetUnit = p.unit === 'ml' ? 'ml' : 'g';
  const amountInTarget = amountConvert(amount, unit, targetUnit, density ?? p.density ?? 1);
  const factor = amountInTarget / 100;
  const out = {};
  for (const key of MAIN_KEYS) {
    const v = p[key];
    if (v === null || v === undefined) {
      out[key] = null;
    } else if (v === 'Tr') {
      out[key] = 'Tr';
    } else {
      out[key] = Number(v) * factor;
    }
  }
  out.kcal = (isNumberLike(out.energy_kj) ? out.energy_kj / 4.184 : out.energy_kj === 'Tr' ? 'Tr' : null);
  return out;
}

function recordNutrients(record) {
  return calcFromPer100(record.per100, record.amount, record.unit, record.density);
}

function sumRecords(records) {
  const sums = {
    energy_kj: 0, protein: 0, fat: 0, carbohydrate: 0, dietary_fiber: 0, sodium: 0,
  };
  const any = {
    energy_kj: false, protein: false, fat: false, carbohydrate: false, dietary_fiber: false, sodium: false,
  };
  const partial = {
    energy_kj: false, protein: false, fat: false, carbohydrate: false, dietary_fiber: false, sodium: false,
  };
  for (const record of records) {
    const values = recordNutrients(record);
    for (const key of MAIN_KEYS) {
      const v = values[key];
      if (v === null || v === undefined) {
        partial[key] = true;
      } else if (v === 'Tr') {
        any[key] = true;
      } else if (Number.isFinite(Number(v))) {
        sums[key] += Number(v);
        any[key] = true;
      }
    }
  }
  const totals = {};
  for (const key of MAIN_KEYS) totals[key] = any[key] ? sums[key] : null;
  totals.kcal = totals.energy_kj !== null ? totals.energy_kj / 4.184 : null;
  partial.kcal = partial.energy_kj;
  return { totals, partial };
}

function foodName(food) {
  return food && food.name ? food.name : '';
}

function naturalKcal(food) {
  const p = naturalPer100(food);
  return isNumberLike(p.energy_kj) ? p.energy_kj / 4.184 : null;
}

function processedKcal(food) {
  const p = processedPer100(food);
  return isNumberLike(p.energy_kj) ? p.energy_kj / 4.184 : null;
}

function processedNaturalRef(food) {
  if (!food || !food.naturalRefId) return null;
  return foodById.get(Number(food.naturalRefId)) || null;
}

/* --------------------------- persistence ------------------------- */

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    if (Array.isArray(parsed.records)) {
      state.records = parsed.records.filter(r => r && r.id && r.per100);
    }
    if (Array.isArray(parsed.processedFoods)) {
      state.processedFoods = parsed.processedFoods.filter(p => p && p.id);
    }
    if (Array.isArray(parsed.recentNaturalIds)) {
      state.recentNaturalIds = parsed.recentNaturalIds.map(Number).filter(Number.isFinite);
    }
    state.version = APP_VERSION;
  } catch (err) {
    console.warn('读取本地数据失败', err);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('保存本地数据失败', err);
    showToast('本机存储空间不足或浏览器禁用了本地存储，请先导出备份。', 'error');
  }
}

/* ------------------------------ toast ---------------------------- */

function showToast(message, tone = '') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast${tone ? ` ${tone}` : ''}`;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

/* ------------------------------ sheets --------------------------- */

function openSheet(html, cleanup) {
  if (sheetCleanup) {
    try { sheetCleanup(); } catch (e) { /* noop */ }
  }
  sheetCleanup = cleanup || null;
  const content = document.getElementById('sheetContent');
  const overlay = document.getElementById('overlay');
  closeMenu();
  content.innerHTML = html;
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  document.body.classList.add('sheet-open');
  content.scrollTop = 0;
}

function closeSheet() {
  if (sheetCleanup) {
    try { sheetCleanup(); } catch (e) { /* noop */ }
  }
  sheetCleanup = null;
  addState = null;
  editorState = null;
  const content = document.getElementById('sheetContent');
  content.innerHTML = '';
  document.getElementById('overlay').classList.add('hidden');
  document.getElementById('overlay').setAttribute('aria-hidden', 'true');
  document.body.classList.remove('sheet-open');
}

function sheetHead(title, subtitle = '') {
  return `
    <div class="sheet-grip"></div>
    <div class="sheet-head">
      <div>
        <h2>${escapeHtml(title)}</h2>
        ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
      </div>
      <button class="sheet-close" type="button" data-action="close-sheet" aria-label="关闭">×</button>
    </div>
  `;
}

/* --------------------------- view switching ---------------------- */

function switchView(view) {
  currentView = view;
  document.querySelectorAll('.view-tabs button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  document.getElementById('todayView').hidden = view !== 'today';
  document.getElementById('archiveView').hidden = view !== 'archive';
  closeMenu();
  render();
}

function render() {
  if (currentView === 'archive') renderArchive();
  else renderToday();
}

/* ------------------------------ today ---------------------------- */

function renderToday() {
  const section = document.getElementById('todayView');
  if (!section) return;
  const records = state.records.filter(r => r.date === currentDate);
  const drafts = records.filter(r => r.status === 'draft');
  const { totals, partial } = sumRecords(records);
  const isToday = currentDate === todayStr();
  const hasPartial = ['kcal', 'carbohydrate', 'protein', 'fat'].some(k => partial[k]);
  const summaryKcal = records.length ? formatKcal(totals.kcal) : '0';
  const summaryCarbs = records.length ? formatValue(totals.carbohydrate, 1) : '0';
  const summaryProtein = records.length ? formatValue(totals.protein, 1) : '0';
  const summaryFat = records.length ? formatValue(totals.fat, 1) : '0';
  const draftMark = drafts.length ? '<span class="draft-note"> · 含草稿</span>' : '';

  let main;
  if (!records.length) {
    main = `
      <div class="empty-state">
        <div class="empty-mark">＋</div>
        <strong>${isToday ? '今天还没有记录' : '这一天还没有记录'}</strong>
        <p>点击下方“添加食物”，开始记录实际摄入。</p>
      </div>
    `;
  } else {
    main = renderFoodTable(records);
  }

  section.innerHTML = `
    <div class="datebar">
      <button class="date-nav" type="button" data-action="prev-date" aria-label="前一天">‹</button>
      <input class="date-input" id="dateInput" type="date" value="${currentDate}" aria-label="选择日期">
      <button class="date-nav" type="button" data-action="next-date" aria-label="后一天">›</button>
      ${isToday ? '' : '<button class="today-chip" type="button" data-action="go-today">今天</button>'}
    </div>
    <div class="summary-card">
      <div class="summary-kicker">${isToday ? '今日合计' : `${formatDateLong(currentDate)}合计`}${draftMark}</div>
      <div class="summary-kcal"><strong>${summaryKcal}</strong><small>kcal</small></div>
      <div class="summary-macros">
        <span>碳水 <b>${summaryCarbs}${partial.carbohydrate ? '*' : ''}</b> g</span>
        <span>蛋白 <b>${summaryProtein}${partial.protein ? '*' : ''}</b> g</span>
        <span>脂肪 <b>${summaryFat}${partial.fat ? '*' : ''}</b> g</span>
      </div>
      ${hasPartial ? '<div class="summary-note">* 合计未包含部分缺失值</div>' : ''}
    </div>
    ${drafts.length ? `
      <div class="draft-bar">
        <span><strong>草稿</strong> 确认后才算正式记录</span>
        <button class="btn small primary" type="button" data-action="confirm-all">全部确认</button>
      </div>
    ` : ''}
    ${main}
    <button class="fab" type="button" data-action="add"><span>＋</span>添加食物</button>
  `;

  const dateInput = document.getElementById('dateInput');
  if (dateInput) {
    dateInput.addEventListener('change', () => {
      if (dateInput.value) {
        currentDate = dateInput.value;
        renderToday();
      }
    });
  }
}

function renderFoodTable(records) {
  const header = `
    <colgroup>
      <col class="col-food"><col class="col-weight"><col class="col-kcal">
      <col class="col-macro"><col class="col-macro"><col class="col-macro">
    </colgroup>
    <thead>
      <tr>
        <th>食物</th><th>重量</th><th>kcal</th><th>碳水(g)</th><th>蛋白(g)</th><th>脂肪(g)</th>
      </tr>
    </thead>
  `;

  let bodies = '';
  for (const meal of MEALS) {
    const mealRecords = records
      .filter(r => r.meal === meal.id)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    if (!mealRecords.length) continue;
    const mealDrafts = mealRecords.some(r => r.status === 'draft');
    const mealTotals = sumRecords(mealRecords).totals;
    const mealKcal = formatKcal(mealTotals.kcal);
    bodies += `
      <tbody>
        <tr class="meal-row">
          <td colspan="6">
            <div class="meal-head">
              <div class="meal-title">
                <span>${escapeHtml(meal.label)}</span>
                <span class="meal-kcal">${mealKcal} kcal</span>
                ${mealDrafts ? '<span class="tag draft">草稿</span>' : ''}
              </div>
              <div class="meal-actions">
                ${mealDrafts ? `<button class="mini-btn" type="button" data-action="confirm-meal" data-meal="${meal.id}">确认</button>` : ''}
                <button class="mini-btn plus-btn" type="button" data-action="add" data-meal="${meal.id}" aria-label="添加食物到${escapeHtml(meal.label)}">＋</button>
              </div>
            </div>
          </td>
        </tr>
        ${mealRecords.map(recordRowHtml).join('')}
      </tbody>
    `;
  }

  return `<div class="table-card"><table class="food-table">${header}${bodies}</table></div>`;
}

function recordRowHtml(record) {
  const values = recordNutrients(record);
  const draft = record.status === 'draft';
  const brand = record.brand ? `<div class="food-brand">${escapeHtml(record.brand)}</div>` : '';
  return `
    <tr class="food-row${draft ? ' is-draft' : ''}" data-action="open-record" data-id="${escapeHtml(record.id)}">
      <td>
        <div class="food-main">
          ${draft ? '<span class="draft-dot" aria-label="草稿"></span>' : ''}
          <span>${escapeHtml(record.name)}</span>
        </div>
        ${brand}
      </td>
      <td class="weight">${formatWeight(record.amount, record.unit)}</td>
      <td class="kcal">${formatKcal(values.kcal)}</td>
      <td class="macro">${formatValue(values.carbohydrate, 1)}</td>
      <td class="macro">${formatValue(values.protein, 1)}</td>
      <td class="macro">${formatValue(values.fat, 1)}</td>
    </tr>
  `;
}

/* ---------------------------- archive ---------------------------- */

function renderArchive() {
  const section = document.getElementById('archiveView');
  if (!section) return;
  const items = sortedProcessedFoods();
  section.innerHTML = `
    <div class="archive-head">
      <div>
        <h2>加工食品档案</h2>
        <p>只存确认后的字段，不存图片 · 共 ${items.length} 项</p>
      </div>
      <button class="btn primary" type="button" data-action="new-processed">＋ 新建</button>
    </div>
    <div class="search-box">
      <input id="archiveSearch" type="search" placeholder="搜索品牌、名称或配料" value="${escapeHtml(archiveQuery)}" autocomplete="off">
      <span class="search-icon">⌕</span>
    </div>
    <div class="archive-list" id="archiveList">${archiveListHtml()}</div>
    <p class="mini-note">加工食品的营养值以包装标签为准，可选择天然食物作为参照；两者差异较大时会提醒。数据只保存在本机。</p>
  `;

  const search = document.getElementById('archiveSearch');
  if (search) {
    search.addEventListener('input', () => {
      archiveQuery = search.value;
      const list = document.getElementById('archiveList');
      if (list) list.innerHTML = archiveListHtml();
    });
  }
}

function sortedProcessedFoods() {
  return [...state.processedFoods].sort((a, b) =>
    String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
  );
}

function archiveListHtml() {
  const query = normalizeForSearch(archiveQuery);
  const items = sortedProcessedFoods().filter(p => {
    if (!query) return true;
    return normalizeForSearch([p.brand, p.name, p.ingredients].join(' ')).includes(query);
  });
  if (!state.processedFoods.length) {
    return `
      <div class="empty-state">
        <div class="empty-mark">＋</div>
        <strong>还没有加工食品档案</strong>
        <p>上传营养标签 OCR，或手动录入品牌、配料和营养成分。</p>
        <button class="btn primary" type="button" data-action="new-processed">新建第一条</button>
      </div>
    `;
  }
  if (!items.length) {
    return '<div class="empty-results">没有匹配的加工食品。</div>';
  }
  return items.map(processedCardHtml).join('');
}

function processedCardHtml(food) {
  const kcal = processedKcal(food);
  const natural = processedNaturalRef(food);
  const source = food.defaultSource === 'natural' && natural ? '天然参照' : '包装标签';
  const unit = food.basisUnit === 'ml' ? '100mL' : '100g';
  const macros = `蛋白 ${formatValue(food.protein, 1)}g · 脂肪 ${formatValue(food.fat, 1)}g · 碳水 ${formatValue(food.carbohydrate, 1)}g`;
  const warning = processedDifferenceWarning(food);
  return `
    <button class="food-card" type="button" data-action="open-processed" data-id="${escapeHtml(food.id)}">
      <div class="card-title">
        <div>
          <div class="card-name">${escapeHtml(food.name || '未命名')}</div>
          <div class="card-brand">${food.brand ? escapeHtml(food.brand) : '未填写品牌'}</div>
        </div>
        <div class="card-kcal">${formatKcal(kcal)}<small>kcal / ${unit}</small></div>
      </div>
      <div class="card-meta">
        <span class="tag source">${escapeHtml(source)}</span>
        ${natural ? `<span class="tag">参照：${escapeHtml(natural.name)}</span>` : ''}
        ${warning ? '<span class="tag draft">差异提醒</span>' : ''}
      </div>
      <div class="card-macros" style="margin-top:9px">${macros}</div>
      ${food.ingredients ? `<div class="mini-note">配料：${escapeHtml(food.ingredients.slice(0, 70))}${food.ingredients.length > 70 ? '…' : ''}</div>` : ''}
    </button>
  `;
}

/* ----------------------------- menu ------------------------------ */

function toggleMenu() {
  menuOpen = !menuOpen;
  document.getElementById('menuPopover').classList.toggle('hidden', !menuOpen);
}

function closeMenu() {
  menuOpen = false;
  document.getElementById('menuPopover').classList.add('hidden');
}

/* ----------------------------- init ------------------------------ */

async function init() {
  loadState();
  bindGlobalEvents();
  try {
    const res = await fetch('data/foods.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('食物数据加载失败');
    const data = await res.json();
    foods = Array.isArray(data.foods) ? data.foods : [];
    foodById = new Map(foods.map(food => [Number(food.id), food]));
  } catch (err) {
    console.error(err);
    document.getElementById('todayView').innerHTML = `
      <div class="empty-state">
        <div class="empty-mark">!</div>
        <strong>食物数据加载失败</strong>
        <p>请确认使用本地服务器打开页面，而不是直接双击 HTML 文件。</p>
      </div>
    `;
    return;
  }
  try {
    const healthRes = await fetch('/api/health', { cache: 'no-store' });
    const health = await healthRes.json();
    serverOcrAvailable = !!(healthRes.ok && health.ok && health.ocr);
  } catch (err) {
    serverOcrAvailable = false;
  }
  render();
}

/* --------------------------- add sheet --------------------------- */

function openAddSheet(opts = {}) {
  const existing = opts.replaceId ? state.records.find(r => r.id === opts.replaceId) : null;
  const meal = opts.meal || (existing && existing.meal) || defaultMeal();
  addState = {
    date: existing ? existing.date : (opts.date || currentDate),
    meal,
    tab: opts.tab || 'natural',
    mode: opts.mode || (opts.selectedId ? 'quantity' : 'search'),
    query: opts.query || '',
    category: opts.category || '',
    selectedId: opts.selectedId || null,
    selectedType: opts.selectedType || null,
    amount: opts.amount || (existing ? existing.amount : 100),
    unit: opts.unit || (existing ? existing.unit : null),
    source: opts.source || null,
    replaceId: opts.replaceId || null,
  };
  if (addState.selectedId) {
    if (!addState.unit) addState.unit = defaultAddUnit();
    if (!addState.source) addState.source = defaultAddSource();
  }
  renderAddSheet();
}

function renderMealPicker(selectedMeal) {
  return `
    <div class="meal-picker" aria-label="餐次">
      ${MEALS.map(meal => `
        <button class="meal-chip${meal.id === selectedMeal ? ' active' : ''}" type="button"
          data-action="choose-meal" data-meal="${meal.id}">${meal.label}</button>
      `).join('')}
    </div>
  `;
}

function naturalCategoryOptions() {
  const groups = [];
  for (const food of foods) {
    if (!groups.includes(food.group)) groups.push(food.group);
  }
  return groups;
}

function renderAddSheet() {
  if (!addState) return;
  if (addState.mode === 'quantity') {
    renderAddQuantity();
  } else {
    renderAddSearch();
  }
}

function renderAddSearch() {
  const isNatural = addState.tab === 'natural';
  const title = addState.replaceId ? '更换食物' : '添加食物';
  const subtitle = addState.replaceId ? '选择新的食物，数量之后可调整' : '先选餐次，再搜索食物';
  openSheet(`
    ${sheetHead(title, subtitle)}
    ${renderMealPicker(addState.meal)}
    <div class="tabs" aria-label="食物类型">
      <button type="button" class="${isNatural ? 'active' : ''}" data-action="add-tab" data-tab="natural">天然食材</button>
      <button type="button" class="${isNatural ? '' : 'active'}" data-action="add-tab" data-tab="processed">加工食品</button>
    </div>
    <div class="search-box">
      <input id="addSearch" type="search" value="${escapeHtml(addState.query)}"
        placeholder="${isNatural ? '搜索食物名称或别名' : '搜索品牌、名称或配料'}" autocomplete="off">
      <span class="search-icon">⌕</span>
    </div>
    ${isNatural ? `
      <div class="field">
        <select class="input" id="addCategory" aria-label="食物类别">
          <option value="">全部类别</option>
          ${naturalCategoryOptions().map(group => `<option value="${escapeHtml(group)}"${group === addState.category ? ' selected' : ''}>${escapeHtml(group)}</option>`).join('')}
        </select>
      </div>
    ` : `
      <div class="sheet-actions" style="margin-top:0;margin-bottom:12px">
        <button class="btn small" type="button" data-action="new-processed-from-add">＋ 新建加工食品</button>
      </div>
    `}
    <div class="result-list" id="addResults"></div>
  `);
  renderAddResults();
  attachAddSearchEvents();
}

function attachAddSearchEvents() {
  const search = document.getElementById('addSearch');
  if (search) {
    search.addEventListener('input', () => {
      addState.query = search.value;
      renderAddResults();
    });
  }
  const category = document.getElementById('addCategory');
  if (category) {
    category.addEventListener('change', () => {
      addState.category = category.value;
      renderAddResults();
    });
  }
}

function renderAddResults() {
  const box = document.getElementById('addResults');
  if (!box || !addState) return;
  if (addState.tab === 'natural') {
    const list = naturalSearchResults(addState.query, addState.category);
    if (!list.length) {
      box.innerHTML = `<div class="empty-results">${addState.query || addState.category
        ? '没有找到匹配的天然食物。'
        : '输入名称搜索，或先选择一个食物类别。'}</div>`;
      return;
    }
    box.innerHTML = list.map(food => {
      const kcal = naturalKcal(food);
      return `
        <button class="result-item" type="button" data-action="pick-natural" data-id="${food.id}">
          <span class="result-main">
            <span class="result-name">${escapeHtml(food.name)}</span>
            <span class="result-meta">${escapeHtml(food.group)}${food.alias ? ` · ${escapeHtml(food.alias)}` : ''}</span>
          </span>
          <span class="result-kcal">${formatKcal(kcal)}<small>kcal / 100g</small></span>
        </button>
      `;
    }).join('');
    return;
  }

  const query = normalizeForSearch(addState.query);
  const list = sortedProcessedFoods().filter(p => {
    if (!query) return true;
    return normalizeForSearch([p.brand, p.name, p.ingredients].join(' ')).includes(query);
  }).slice(0, 80);
  if (!list.length) {
    box.innerHTML = `<div class="empty-results">${state.processedFoods.length ? '没有匹配的加工食品。' : '还没有加工食品档案，先新建一条。'}</div>`;
    return;
  }
  box.innerHTML = list.map(food => {
    const kcal = processedKcal(food);
    return `
      <button class="result-item" type="button" data-action="pick-processed" data-id="${escapeHtml(food.id)}">
        <span class="result-main">
          <span class="result-name">${escapeHtml(food.name || '未命名')}</span>
          <span class="result-meta">${food.brand ? `${escapeHtml(food.brand)} · ` : ''}${food.basisUnit === 'ml' ? '每100mL' : '每100g'}${food.defaultSource === 'natural' && processedNaturalRef(food) ? ' · 默认天然参照' : ''}</span>
        </span>
        <span class="result-kcal">${formatKcal(kcal)}<small>kcal</small></span>
      </button>
    `;
  }).join('');
}

function naturalSearchResults(query, category) {
  const q = normalizeForSearch(query);
  let list;
  if (q) {
    list = foods.filter(food => {
      const haystack = normalizeForSearch([food.name, food.alias, food.group, food.subgroup].join(' '));
      return haystack.includes(q);
    });
    list.sort((a, b) => {
      const an = normalizeForSearch(a.name);
      const bn = normalizeForSearch(b.name);
      const score = (name, food) => {
        if (name === q) return 0;
        if (name.startsWith(q)) return 1;
        if (name.includes(q)) return 2;
        if (normalizeForSearch(food.alias).includes(q)) return 3;
        return 4;
      };
      return score(an, a) - score(bn, b) || a.id - b.id;
    });
  } else if (category) {
    list = foods.filter(food => food.group === category);
  } else {
    list = state.recentNaturalIds
      .map(id => foodById.get(Number(id)))
      .filter(Boolean);
    if (!list.length) {
      list = foods.slice(0, 24);
    }
  }
  return list.slice(0, 80);
}

function selectedAddObject() {
  if (!addState || !addState.selectedId) return null;
  if (addState.selectedType === 'natural') return foodById.get(Number(addState.selectedId)) || null;
  return state.processedFoods.find(p => p.id === addState.selectedId) || null;
}

function defaultAddUnit() {
  const obj = selectedAddObject();
  if (!obj) return 'g';
  if (addState.selectedType === 'processed') {
    if (addState.source === 'natural') {
      const natural = processedNaturalRef(obj);
      if (natural) return natural.form === 'liquid' ? 'ml' : 'g';
    }
    return obj.basisUnit === 'ml' ? 'ml' : 'g';
  }
  return obj.form === 'liquid' ? 'ml' : 'g';
}

function defaultAddSource() {
  if (!addState) return 'label';
  if (addState.selectedType === 'natural') return 'naturalDB';
  const obj = selectedAddObject();
  if (!obj) return 'label';
  return obj.defaultSource === 'natural' && processedNaturalRef(obj) ? 'natural' : 'label';
}

function pickNatural(id) {
  const food = foodById.get(Number(id));
  if (!food) return;
  const existing = addState.replaceId ? state.records.find(r => r.id === addState.replaceId) : null;
  addState.selectedId = food.id;
  addState.selectedType = 'natural';
  addState.mode = 'quantity';
  addState.source = 'naturalDB';
  addState.amount = existing ? existing.amount : 100;
  addState.unit = existing ? existing.unit : (food.form === 'liquid' ? 'ml' : 'g');
  renderAddSheet();
}

function pickProcessed(id) {
  const food = state.processedFoods.find(p => p.id === id);
  if (!food) return;
  const existing = addState.replaceId ? state.records.find(r => r.id === addState.replaceId) : null;
  addState.selectedId = food.id;
  addState.selectedType = 'processed';
  addState.mode = 'quantity';
  addState.source = food.defaultSource === 'natural' && processedNaturalRef(food) ? 'natural' : 'label';
  addState.amount = existing ? existing.amount : 100;
  addState.unit = existing ? existing.unit : (food.basisUnit === 'ml' ? 'ml' : 'g');
  renderAddSheet();
}

function addSourceData() {
  if (!addState) return null;
  const obj = selectedAddObject();
  if (!obj) return null;
  if (addState.selectedType === 'natural') {
    return {
      per100: naturalPer100(obj),
      density: obj.density,
      source: 'naturalDB',
      natural: obj,
    };
  }
  const natural = processedNaturalRef(obj);
  const source = addState.source === 'natural' && natural ? 'natural' : 'label';
  if (source === 'natural') {
    return {
      per100: naturalPer100(natural),
      density: natural.density,
      source: 'natural',
      natural,
    };
  }
  return {
    per100: processedPer100(obj),
    density: obj.density,
    source: 'label',
    natural,
  };
}

function renderAddQuantity() {
  const obj = selectedAddObject();
  if (!obj) { closeSheet(); return; }
  const isProcessed = addState.selectedType === 'processed';
  const natural = isProcessed ? processedNaturalRef(obj) : null;
  const sourceData = addSourceData();
  const title = addState.replaceId ? '更换食物' : '添加食物';
  const unit = addState.unit || defaultAddUnit();
  const sourcePicker = isProcessed && natural ? `
    <div class="section-label">采用哪个口径？</div>
    <div class="radio-row" id="addSourceRow">
      <label class="radio-pill">
        <input type="radio" name="addSource" value="label"${addState.source !== 'natural' ? ' checked' : ''}>
        <span>包装标签</span>
      </label>
      <label class="radio-pill">
        <input type="radio" name="addSource" value="natural"${addState.source === 'natural' ? ' checked' : ''}>
        <span>天然参照：${escapeHtml(natural.name)}</span>
      </label>
    </div>
    <div id="addSourceNote"></div>
  ` : '';
  const meta = isProcessed
    ? `${obj.brand ? `${escapeHtml(obj.brand)} · ` : ''}${obj.basisUnit === 'ml' ? '每100mL' : '每100g'}`
    : `${escapeHtml(obj.group)}${obj.alias ? ` · ${escapeHtml(obj.alias)}` : ''}`;
  const per100Kcal = sourceData && isNumberLike(sourceData.per100.energy_kj)
    ? sourceData.per100.energy_kj / 4.184 : null;

  openSheet(`
    ${sheetHead(title, isProcessed ? '加工食品' : '天然食材')}
    ${renderMealPicker(addState.meal)}
    <div class="selected-card">
      <h3>${escapeHtml(obj.name)}</h3>
      <div class="selected-brand">${meta}</div>
      <div class="selected-meta">每100${sourceData.per100.unit === 'ml' ? 'mL' : 'g'} 约 ${formatKcal(per100Kcal)} kcal</div>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="addAmount">重量 / 体积</label>
        <input class="input" id="addAmount" type="number" inputmode="decimal" min="0" step="1" value="${escapeHtml(addState.amount)}">
      </div>
      <div class="field unit-select">
        <label for="addUnit">单位</label>
        <select class="input" id="addUnit">
          <option value="g"${unit === 'g' ? ' selected' : ''}>g</option>
          <option value="ml"${unit === 'ml' ? ' selected' : ''}>mL</option>
        </select>
      </div>
    </div>
    ${sourcePicker}
    <div id="addPreview"></div>
    <div class="sheet-actions">
      <button class="btn" type="button" data-action="add-back">返回</button>
      <button class="btn primary" type="button" data-action="add-selected">${addState.replaceId ? '替换' : '添加'}</button>
    </div>
  `);
  updateAddPreview();
  attachAddQuantityEvents();
}

function attachAddQuantityEvents() {
  const amount = document.getElementById('addAmount');
  const unit = document.getElementById('addUnit');
  if (amount) amount.addEventListener('input', updateAddPreview);
  if (unit) unit.addEventListener('change', updateAddPreview);
  document.querySelectorAll('input[name="addSource"]').forEach(radio => {
    radio.addEventListener('change', () => {
      addState.source = radio.value;
      updateAddPreview();
      renderAddQuantity();
    });
  });
}

function updateAddPreview() {
  if (!addState) return;
  const amountInput = document.getElementById('addAmount');
  const unitInput = document.getElementById('addUnit');
  if (amountInput) addState.amount = amountInput.value;
  if (unitInput) addState.unit = unitInput.value;
  const amount = Number(addState.amount);
  const data = addSourceData();
  const box = document.getElementById('addPreview');
  if (!box) return;
  if (!data || !Number.isFinite(amount) || amount <= 0) {
    box.innerHTML = '<div class="preview-box"><div class="p-item"><div class="p-value">-</div><div class="p-label">kcal</div></div><div class="p-item"><div class="p-value">-</div><div class="p-label">碳水</div></div><div class="p-item"><div class="p-value">-</div><div class="p-label">蛋白</div></div><div class="p-item"><div class="p-value">-</div><div class="p-label">脂肪</div></div></div>';
    return;
  }
  const values = calcFromPer100(data.per100, amount, addState.unit, data.density);
  box.innerHTML = `
    <div class="preview-box">
      <div class="p-item"><div class="p-value">${formatKcal(values.kcal)}</div><div class="p-label">kcal</div></div>
      <div class="p-item"><div class="p-value">${formatValue(values.carbohydrate, 1)}</div><div class="p-label">碳水 g</div></div>
      <div class="p-item"><div class="p-value">${formatValue(values.protein, 1)}</div><div class="p-label">蛋白 g</div></div>
      <div class="p-item"><div class="p-value">${formatValue(values.fat, 1)}</div><div class="p-label">脂肪 g</div></div>
    </div>
  `;
  const note = document.getElementById('addSourceNote');
  if (note) note.innerHTML = addSourceNoteHtml();
}

function addSourceNoteHtml() {
  if (!addState) return '';
  if (addState.selectedType === 'natural') return '';
  const obj = selectedAddObject();
  const data = addSourceData();
  if (!obj || !data) return '';
  const natural = data.natural;
  if (!natural) return '';
  const warning = data.source === 'label' && processedDifferenceWarning(obj);
  const sourceText = data.source === 'natural' ? `当前采用天然参照：${escapeHtml(natural.name)}` : '当前采用包装标签值';
  return `${sourceText}${warning ? `<span class="source-note warn"> · 标签值与天然参照差异较大</span>` : ''}`;
}

function addSelectedRecord() {
  if (!addState) return;
  const amount = Number(addState.amount);
  const unit = addState.unit || defaultAddUnit();
  if (!Number.isFinite(amount) || amount <= 0) {
    showToast('请填写大于 0 的重量或体积。', 'error');
    return;
  }
  const data = addSourceData();
  if (!data) return;
  const obj = selectedAddObject();
  const existing = addState.replaceId ? state.records.find(r => r.id === addState.replaceId) : null;
  const per100 = { ...data.per100, density: data.density };
  const base = {
    foodType: addState.selectedType,
    foodId: obj.id,
    name: obj.name || '未命名',
    brand: addState.selectedType === 'processed' ? (obj.brand || '') : '',
    amount,
    unit,
    per100,
    density: data.density,
    source: data.source,
    naturalRefName: data.source === 'natural' && data.natural ? data.natural.name : '',
    ingredients: addState.selectedType === 'processed' ? (obj.ingredients || '') : '',
  };
  if (existing) {
    Object.assign(existing, base, {
      meal: addState.meal,
    });
  } else {
    state.records.push({
      id: uid('r'),
      date: addState.date,
      meal: addState.meal,
      status: 'draft',
      createdAt: new Date().toISOString(),
      confirmedAt: null,
      ...base,
    });
    if (addState.selectedType === 'natural') {
      state.recentNaturalIds = [Number(obj.id), ...state.recentNaturalIds.filter(id => Number(id) !== Number(obj.id))].slice(0, 12);
    }
  }
  saveState();
  closeSheet();
  render();
  showToast(existing ? '已替换食物' : '已加入草稿');
}

/* -------------------------- record detail ------------------------ */

function openRecordDetail(id) {
  const record = state.records.find(r => r.id === id);
  if (!record) return;
  const values = recordNutrients(record);
  const food = record.foodType === 'natural' ? foodById.get(Number(record.foodId)) : null;
  const source = sourceLabel(record.source);
  const facts = `
    <div class="detail-facts">
      <span class="tag${record.status === 'draft' ? ' draft' : ''}">${record.status === 'draft' ? '草稿' : '实际记录'}</span>
      <span class="tag">${escapeHtml(formatDateFull(record.date))}</span>
      <span class="tag">${escapeHtml(mealLabel(record.meal))}</span>
      <span class="tag source">${escapeHtml(source)}</span>
      ${record.naturalRefName ? `<span class="tag">参照：${escapeHtml(record.naturalRefName)}</span>` : ''}
    </div>
  `;
  const actualGrid = MAIN_NUTRIENT_META.map(meta => {
    const v = values[meta.key];
    const display = meta.key === 'kcal' ? formatKcal(v) : formatValue(v, 1);
    return `
      <div class="nutrition-item">
        <div class="n-label">${escapeHtml(meta.label)}</div>
        <div class="n-value">${display} <small>${escapeHtml(meta.unit)}</small></div>
      </div>
    `;
  }).join('');

  let extra = '';
  if (record.foodType === 'processed' && record.ingredients) {
    extra += `<div class="section-label">配料表</div><div class="ingredients-box">${escapeHtml(record.ingredients)}</div>`;
  }
  if (food) {
    const fullRows = FULL_NUTRIENT_META.map(meta => {
      const v = food.nutrients ? food.nutrients[meta.key] : null;
      return `
        <div class="fn-row">
          <span class="fn-name">${escapeHtml(meta.label)}</span>
          <span class="fn-val">${formatValue(v, 2)} ${escapeHtml(meta.unit)}</span>
        </div>
      `;
    }).join('');
    extra += `
      <details>
        <summary>全部营养成分（天然库，每100g可食部）</summary>
        <div class="full-nutrients">${fullRows}</div>
      </details>
    `;
  }
  if (record.naturalRefName) {
    extra += `<p class="source-note">这条记录采用天然参照口径：${escapeHtml(record.naturalRefName)}。天然库数值为通用参考，可能与本产品标签不同。</p>`;
  }

  openSheet(`
    ${sheetHead(record.brand ? `${record.brand} ${record.name}` : record.name, '食物详情')}
    ${facts}
    <div class="nutrition-grid">${actualGrid}</div>
    <p class="source-note">当前数量：${formatWeight(record.amount, record.unit)} · 每100${record.per100.unit === 'ml' ? 'mL' : 'g'} 数据口径：${escapeHtml(source)}</p>
    ${extra}
    <div class="divider"></div>
    <div class="field-row">
      <div class="field">
        <label for="detailAmount">数量</label>
        <input class="input" id="detailAmount" type="number" inputmode="decimal" min="0" step="1" value="${escapeHtml(record.amount)}">
      </div>
      <div class="field unit-select">
        <label for="detailUnit">单位</label>
        <select class="input" id="detailUnit">
          <option value="g"${record.unit === 'g' ? ' selected' : ''}>g</option>
          <option value="ml"${record.unit === 'ml' ? ' selected' : ''}>mL</option>
        </select>
      </div>
      <div class="field">
        <label for="detailMeal">餐次</label>
        <select class="input" id="detailMeal">
          ${MEALS.map(meal => `<option value="${meal.id}"${meal.id === record.meal ? ' selected' : ''}>${meal.label}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="sheet-actions">
      <button class="btn danger" type="button" data-action="delete-record" data-id="${escapeHtml(record.id)}">删除</button>
      <button class="btn" type="button" data-action="replace-record" data-id="${escapeHtml(record.id)}">更换食物</button>
      <button class="btn primary" type="button" data-action="save-record" data-id="${escapeHtml(record.id)}">保存</button>
    </div>
    ${record.status === 'draft' ? `<button class="btn block" style="margin-top:9px" type="button" data-action="confirm-record" data-id="${escapeHtml(record.id)}">确认这条为实际记录</button>` : ''}
  `);
}

function saveRecordFromDetail(id) {
  const record = state.records.find(r => r.id === id);
  if (!record) return;
  const amount = Number(document.getElementById('detailAmount').value);
  const unit = document.getElementById('detailUnit').value;
  const meal = document.getElementById('detailMeal').value;
  if (!Number.isFinite(amount) || amount <= 0) {
    showToast('请填写大于 0 的数量。', 'error');
    return;
  }
  record.amount = amount;
  record.unit = unit;
  record.meal = meal;
  saveState();
  closeSheet();
  render();
  showToast('已保存');
}

function confirmRecordById(id) {
  const record = state.records.find(r => r.id === id);
  if (!record) return;
  record.status = 'record';
  record.confirmedAt = new Date().toISOString();
  saveState();
  closeSheet();
  render();
  showToast('已确认记录');
}

function deleteRecordById(id) {
  if (!window.confirm('删除这条记录？')) return;
  state.records = state.records.filter(r => r.id !== id);
  saveState();
  closeSheet();
  render();
  showToast('已删除');
}

function replaceRecordById(id) {
  const record = state.records.find(r => r.id === id);
  if (!record) return;
  openAddSheet({ replaceId: id, meal: record.meal, amount: record.amount, unit: record.unit, mode: 'search' });
}

function confirmMeal(meal) {
  const targets = state.records.filter(r => r.date === currentDate && r.meal === meal && r.status === 'draft');
  if (!targets.length) return;
  const now = new Date().toISOString();
  targets.forEach(r => { r.status = 'record'; r.confirmedAt = now; });
  saveState();
  render();
  showToast(`已确认${mealLabel(meal)}`);
}

function confirmAll() {
  const targets = state.records.filter(r => r.date === currentDate && r.status === 'draft');
  if (!targets.length) return;
  const now = new Date().toISOString();
  targets.forEach(r => { r.status = 'record'; r.confirmedAt = now; });
  saveState();
  render();
  showToast('已全部确认');
}

/* ----------------------- processed editor ------------------------ */

function openProcessedEditor(opts = {}) {
  const existing = opts.id ? state.processedFoods.find(p => p.id === opts.id) : null;
  editorState = {
    id: existing ? existing.id : null,
    fromAdd: !!opts.fromAdd,
    addContext: opts.addContext || null,
    naturalRefId: existing ? (existing.naturalRefId || null) : null,
  };
  const html = processedEditorHtml(existing);
  openSheet(html, () => {
    // No image was ever persisted.  Data URLs are released with the DOM.
    editorState = null;
  });
  attachProcessedEditorEvents();
  updateNaturalRefUi();
  updateServingVisibility();
  renderComparison();
}

function processedEditorHtml(existing) {
  const isEdit = !!existing;
  const form = existing ? (existing.form || 'solid') : 'solid';
  const basisUnit = form === 'liquid' ? 'ml' : 'g';
  const natural = existing ? processedNaturalRef(existing) : null;
  const energyKj = existing && existing.energy_kj !== null && existing.energy_kj !== undefined ? existing.energy_kj : '';
  const naturalRefLabel = natural ? natural.name : '';
  return `
    <div id="processedEditor">
      ${sheetHead(isEdit ? '编辑加工食品' : '新建加工食品', serverOcrAvailable ? '可上传标签或粘贴实况文本；图片不会保存' : '粘贴实况文本解析；图片不会保存')}
      <div class="editor-ocr">
        <div class="ocr-icon">⌁</div>
        <div class="editor-ocr-main">
          <strong>识别营养标签</strong>
          <small>${serverOcrAvailable ? '上传图片或粘贴实况文本；图片不会保存。' : '当前未接入图片 OCR；可粘贴 iPhone 实况文本。'}</small>
        </div>
        <div class="editor-ocr-actions">
          ${serverOcrAvailable ? '<button class="btn small primary" id="ocrBtn" type="button">上传</button>' : ''}
          <button class="btn small${serverOcrAvailable ? '' : ' primary'}" id="pasteBtn" type="button">粘贴</button>
        </div>
        <input id="ocrFile" type="file" accept="image/*" capture="environment" hidden>
      </div>
      <div id="pastePanel" class="paste-panel hidden">
        <label class="sr-only" for="pasteText">粘贴标签文字</label>
        <textarea class="input" id="pasteText" placeholder="把 iPhone 实况文本识别出的整段标签文字粘贴到这里"></textarea>
        <div class="paste-actions">
          <button class="btn small primary" id="pasteParseBtn" type="button">解析并填入</button>
          <button class="btn small" id="pasteClearBtn" type="button">清空</button>
        </div>
        <p class="source-note">不需要 OCR API 或 Mac。推荐在 iPhone 相册中长按标签图片，选择“显示文本/实况文本”，复制整段后粘贴。</p>
      </div>
      <div id="ocrPreviewWrap" class="ocr-preview-wrap hidden"></div>
      <div id="ocrStatus" class="ocr-status"></div>
      <div id="ocrWarnings"></div>

      <div class="editor-section">
        <div class="field-row">
          <div class="field">
            <label for="pBrand">品牌</label>
            <input class="input" id="pBrand" type="text" value="${escapeHtml(existing?.brand || '')}" placeholder="如：XX牌" autocomplete="off">
          </div>
          <div class="field">
            <label for="pName">产品名称</label>
            <input class="input" id="pName" type="text" value="${escapeHtml(existing?.name || '')}" placeholder="如：纯燕麦片" autocomplete="off">
          </div>
        </div>
        <div class="field">
          <label for="pIngredients">配料表</label>
          <textarea class="input" id="pIngredients" placeholder="按包装上的配料表填写">${escapeHtml(existing?.ingredients || '')}</textarea>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="pForm">形态</label>
            <select class="input" id="pForm">
              <option value="solid"${form === 'solid' ? ' selected' : ''}>固体（g）</option>
              <option value="liquid"${form === 'liquid' ? ' selected' : ''}>液体（mL）</option>
            </select>
          </div>
          <div class="field">
            <label for="pBasis">标签基准</label>
            <select class="input" id="pBasis">
              <option value="100">每100${basisUnit === 'ml' ? 'mL' : 'g'}</option>
              <option value="serving">每份</option>
            </select>
          </div>
        </div>
        <div class="field hidden" id="servingField">
          <label for="pServing">一份是多少 <span id="servingUnitLabel">${basisUnit === 'ml' ? 'mL' : 'g'}</span></label>
          <input class="input" id="pServing" type="number" inputmode="decimal" min="0" step="1" value="${existing ? 100 : 100}">
        </div>
      </div>

      <div class="section-label">包装标签营养成分</div>
      <div class="field-row">
        <div class="field">
          <label for="pEnergy">能量</label>
          <input class="input" id="pEnergy" type="number" inputmode="decimal" min="0" step="0.1" value="${escapeHtml(energyKj)}" placeholder="0">
        </div>
        <div class="field unit-select">
          <label for="pEnergyUnit">单位</label>
          <select class="input" id="pEnergyUnit">
            <option value="kJ" selected>kJ</option>
            <option value="kcal">kcal</option>
          </select>
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="pProtein">蛋白质 (g)</label>
          <input class="input" id="pProtein" type="number" inputmode="decimal" min="0" step="0.1" value="${existing && existing.protein !== null && existing.protein !== undefined ? escapeHtml(existing.protein) : ''}" placeholder="0">
        </div>
        <div class="field">
          <label for="pFat">脂肪 (g)</label>
          <input class="input" id="pFat" type="number" inputmode="decimal" min="0" step="0.1" value="${existing && existing.fat !== null && existing.fat !== undefined ? escapeHtml(existing.fat) : ''}" placeholder="0">
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="pCarb">碳水化合物 (g)</label>
          <input class="input" id="pCarb" type="number" inputmode="decimal" min="0" step="0.1" value="${existing && existing.carbohydrate !== null && existing.carbohydrate !== undefined ? escapeHtml(existing.carbohydrate) : ''}" placeholder="0">
        </div>
        <div class="field">
          <label for="pFiber">膳食纤维 (g)</label>
          <input class="input" id="pFiber" type="number" inputmode="decimal" min="0" step="0.1" value="${existing && existing.dietary_fiber !== null && existing.dietary_fiber !== undefined ? escapeHtml(existing.dietary_fiber) : ''}" placeholder="可留空">
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="pSodium">钠 (mg)</label>
          <input class="input" id="pSodium" type="number" inputmode="decimal" min="0" step="0.1" value="${existing && existing.sodium !== null && existing.sodium !== undefined ? escapeHtml(existing.sodium) : ''}" placeholder="可留空">
        </div>
        <div class="field">
          <label for="pDensity">密度 (g/mL)</label>
          <input class="input" id="pDensity" type="number" inputmode="decimal" min="0" step="0.01" value="${existing && existing.density ? escapeHtml(existing.density) : '1'}" placeholder="1">
        </div>
      </div>
      <p class="source-note">包装上通常只标能量、蛋白质、脂肪、碳水化合物、钠；膳食纤维没有就留空。密度只在 g/mL 互转时使用，不清楚可保持 1。</p>

      <div class="section-label">天然食物参照（可选）</div>
      <div class="field ref-search-wrap">
        <label for="naturalSearch">搜索天然食物</label>
        <input class="input" id="naturalSearch" type="search" value="${escapeHtml(naturalRefLabel)}" placeholder="如：燕麦片" autocomplete="off">
        <input id="naturalRefId" type="hidden" value="${existing && existing.naturalRefId ? escapeHtml(existing.naturalRefId) : ''}">
        <div id="refSelected"></div>
        <div id="refCandidates" class="ref-candidates"></div>
      </div>
      <div id="comparison"></div>

      <div class="section-label">默认采用哪个口径？</div>
      <div class="radio-row" id="defaultSourceRow">
        <label class="radio-pill">
          <input type="radio" name="defaultSource" id="defaultLabel" value="label"${(existing?.defaultSource || 'label') !== 'natural' ? ' checked' : ''}>
          <span>包装标签</span>
        </label>
        <label class="radio-pill">
          <input type="radio" name="defaultSource" id="defaultNatural" value="natural"${existing?.defaultSource === 'natural' ? ' checked' : ''}>
          <span>天然参照</span>
        </label>
      </div>
      <p class="source-note">只影响以后加入记录时的默认选择；可以随时在添加时切换。差异大时建议先核对标签识别值。</p>

      <div class="sheet-actions">
        ${isEdit ? '<button class="btn danger" type="button" data-action="delete-processed" data-id="' + escapeHtml(existing.id) + '">删除</button>' : ''}
        <button class="btn" type="button" data-action="cancel-editor">取消</button>
        <button class="btn primary" type="button" data-action="save-processed">保存</button>
      </div>
    </div>
  `;
}

function attachProcessedEditorEvents() {
  const ocrBtn = document.getElementById('ocrBtn');
  const ocrFile = document.getElementById('ocrFile');
  if (ocrBtn && ocrFile) {
    ocrBtn.addEventListener('click', () => ocrFile.click());
    ocrFile.addEventListener('change', () => {
      const file = ocrFile.files && ocrFile.files[0];
      if (file) handleOcrFile(file);
      ocrFile.value = '';
    });
  }
  const pasteBtn = document.getElementById('pasteBtn');
  const pastePanel = document.getElementById('pastePanel');
  const pasteText = document.getElementById('pasteText');
  if (pasteBtn && pastePanel) {
    pasteBtn.addEventListener('click', () => {
      pastePanel.classList.toggle('hidden');
      if (!pastePanel.classList.contains('hidden') && pasteText) pasteText.focus();
    });
  }
  const pasteParseBtn = document.getElementById('pasteParseBtn');
  if (pasteParseBtn) pasteParseBtn.addEventListener('click', parsePastedText);
  const pasteClearBtn = document.getElementById('pasteClearBtn');
  if (pasteClearBtn) pasteClearBtn.addEventListener('click', () => {
    if (pasteText) pasteText.value = '';
    if (pasteText) pasteText.focus();
  });
  if (pasteText) {
    pasteText.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') parsePastedText();
    });
  }
  const form = document.getElementById('pForm');
  const basis = document.getElementById('pBasis');
  if (form) form.addEventListener('change', () => { updateServingVisibility(); renderComparison(); });
  if (basis) basis.addEventListener('change', () => { updateServingVisibility(); renderComparison(); });
  const naturalSearch = document.getElementById('naturalSearch');
  if (naturalSearch) {
    naturalSearch.addEventListener('input', () => {
      editorState.naturalRefId = null;
      document.getElementById('naturalRefId').value = '';
      renderNaturalCandidates();
      updateNaturalRefUi();
      renderComparison();
    });
  }
  const editor = document.getElementById('processedEditor');
  if (editor) {
    editor.addEventListener('input', () => { renderComparison(); });
  }
  document.querySelectorAll('input[name="defaultSource"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const naturalRef = document.getElementById('naturalRefId').value;
      if (radio.value === 'natural' && !naturalRef) {
        document.getElementById('defaultLabel').checked = true;
      }
      renderComparison();
    });
  });
}

function updateServingVisibility() {
  const form = document.getElementById('pForm');
  const basis = document.getElementById('pBasis');
  const servingField = document.getElementById('servingField');
  const servingLabel = document.getElementById('servingUnitLabel');
  const basisOption = basis ? basis.options[0] : null;
  const formValue = form ? form.value : 'solid';
  const unit = formValue === 'liquid' ? 'ml' : 'g';
  if (basisOption) basisOption.textContent = `每100${unit === 'ml' ? 'mL' : 'g'}`;
  if (servingLabel) servingLabel.textContent = unit === 'ml' ? 'mL' : 'g';
  if (servingField) servingField.classList.toggle('hidden', !basis || basis.value !== 'serving');
}

function readEditorForm() {
  const value = (id) => {
    const el = document.getElementById(id);
    return el ? el.value : '';
  };
  const form = value('pForm') || 'solid';
  const basis = value('pBasis') || '100';
  const basisUnit = form === 'liquid' ? 'ml' : 'g';
  const servingSize = value('pServing');
  const energyValue = value('pEnergy');
  const energyUnit = value('pEnergyUnit') || 'kJ';
  const naturalRefId = value('naturalRefId');
  const defaultSource = document.querySelector('input[name="defaultSource"]:checked')?.value || 'label';
  const density = value('pDensity');
  return {
    brand: value('pBrand').trim(),
    name: value('pName').trim(),
    ingredients: value('pIngredients').trim(),
    form,
    basis,
    basisUnit,
    servingSize: servingSize === '' ? null : Number(servingSize),
    energyValue: energyValue === '' ? null : Number(energyValue),
    energyUnit,
    protein: value('pProtein') === '' ? null : Number(value('pProtein')),
    fat: value('pFat') === '' ? null : Number(value('pFat')),
    carbohydrate: value('pCarb') === '' ? null : Number(value('pCarb')),
    dietary_fiber: value('pFiber') === '' ? null : Number(value('pFiber')),
    sodium: value('pSodium') === '' ? null : Number(value('pSodium')),
    density: density === '' ? 1 : Number(density),
    naturalRefId: naturalRefId ? Number(naturalRefId) : null,
    defaultSource,
  };
}

function labelPer100FromEditor() {
  const f = readEditorForm();
  if (!f.name) return null;
  let factor = 1;
  if (f.basis === 'serving') {
    if (!Number.isFinite(f.servingSize) || f.servingSize <= 0) return null;
    factor = 100 / f.servingSize;
  }
  const energy = f.energyValue === null || f.energyValue === undefined
    ? null
    : (f.energyUnit === 'kcal' ? f.energyValue * 4.184 : f.energyValue);
  return {
    unit: f.basisUnit,
    energy_kj: energy === null ? null : energy * factor,
    protein: f.protein === null ? null : f.protein * factor,
    fat: f.fat === null ? null : f.fat * factor,
    carbohydrate: f.carbohydrate === null ? null : f.carbohydrate * factor,
    dietary_fiber: f.dietary_fiber === null ? null : f.dietary_fiber * factor,
    sodium: f.sodium === null ? null : f.sodium * factor,
    density: Number(f.density) > 0 ? f.density : 1,
  };
}

function naturalForLabelUnit(natural, labelUnit) {
  const p = naturalPer100(natural);
  if (labelUnit === 'ml') {
    const d = Number(natural.density) > 0 ? Number(natural.density) : 1;
    return {
      ...p,
      energy_kj: isNumberLike(p.energy_kj) ? p.energy_kj * d : p.energy_kj,
      protein: isNumberLike(p.protein) ? p.protein * d : p.protein,
      fat: isNumberLike(p.fat) ? p.fat * d : p.fat,
      carbohydrate: isNumberLike(p.carbohydrate) ? p.carbohydrate * d : p.carbohydrate,
      dietary_fiber: isNumberLike(p.dietary_fiber) ? p.dietary_fiber * d : p.dietary_fiber,
      sodium: isNumberLike(p.sodium) ? p.sodium * d : p.sodium,
    };
  }
  return p;
}

function compareRows(label, natural) {
  const defs = [
    { key: 'energy_kj', label: '能量', unit: 'kcal', main: true, kcal: true },
    { key: 'protein', label: '蛋白质', unit: 'g', main: true },
    { key: 'fat', label: '脂肪', unit: 'g', main: true },
    { key: 'carbohydrate', label: '碳水', unit: 'g', main: true },
    { key: 'dietary_fiber', label: '膳食纤维', unit: 'g', main: false },
    { key: 'sodium', label: '钠', unit: 'mg', main: false },
  ];
  return defs.map(def => {
    let lv = label[def.key];
    let nv = natural[def.key];
    if (def.kcal) {
      lv = isNumberLike(lv) ? lv / 4.184 : lv;
      nv = isNumberLike(nv) ? nv / 4.184 : nv;
    }
    const diff = (isNumberLike(lv) && isNumberLike(nv) && Number(nv) !== 0)
      ? ((Number(lv) - Number(nv)) / Number(nv)) * 100
      : null;
    return { ...def, labelValue: lv, naturalValue: nv, diff };
  });
}

function diffClass(diff, main) {
  if (diff === null) return { cls: 'ok', text: '-' };
  const abs = Math.abs(diff);
  const cls = main && abs >= 20 ? 'big' : abs >= 10 ? 'mid' : 'ok';
  return { cls, text: `${diff > 0 ? '+' : ''}${diff.toFixed(0)}%` };
}

function renderComparison() {
  const box = document.getElementById('comparison');
  if (!box) return;
  const refId = document.getElementById('naturalRefId')?.value;
  const natural = refId ? foodById.get(Number(refId)) : null;
  if (!natural) {
    box.innerHTML = '';
    return;
  }
  const label = labelPer100FromEditor();
  if (!label) {
    box.innerHTML = '<div class="comparison"><div class="comparison-head"><strong>与天然参照对比</strong></div><p class="comparison-note">请先填写产品名称和每份数量，才能按每100g/mL比较。</p></div>';
    return;
  }
  const naturalInLabelUnit = naturalForLabelUnit(natural, label.unit);
  const rows = compareRows(label, naturalInLabelUnit);
  const warning = rows.some(row => row.main && row.diff !== null && Math.abs(row.diff) >= 20);
  const unit = label.unit === 'ml' ? '每100mL' : '每100g';
  const body = rows.map(row => {
    const dc = diffClass(row.diff, row.main);
    const lv = row.kcal ? (isNumberLike(row.labelValue) ? formatValue(row.labelValue, 0) : formatValue(row.labelValue, 0)) : formatValue(row.labelValue, 1);
    const nv = row.kcal ? (isNumberLike(row.naturalValue) ? formatValue(row.naturalValue, 0) : formatValue(row.naturalValue, 1)) : formatValue(row.naturalValue, 1);
    return `
      <tr>
        <td>${row.label}</td>
        <td>${lv}</td>
        <td>${nv}</td>
        <td class="cmp-diff ${dc.cls}">${dc.text}</td>
      </tr>
    `;
  }).join('');
  box.innerHTML = `
    <div class="comparison">
      <div class="comparison-head">
        <strong>与天然参照对比（${unit}）</strong>
        ${warning ? '<span class="cmp-warn">差异较大</span>' : '<span class="tag">参考</span>'}
      </div>
      <table class="cmp-table">
        <thead><tr><th>项目</th><th>标签</th><th>天然</th><th>差异</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
      <p class="comparison-note">天然值只是通用参考，品牌、原料和加工方式都会造成差异。能量、蛋白质、脂肪或碳水任一项相差超过 20% 会标记为“差异较大”；请先核对 OCR 结果。</p>
    </div>
  `;
}

function processedDifferenceWarning(food) {
  const natural = processedNaturalRef(food);
  if (!natural) return false;
  const label = processedPer100(food);
  const naturalInLabelUnit = naturalForLabelUnit(natural, label.unit);
  const rows = compareRows(label, naturalInLabelUnit);
  return rows.some(row => row.main && row.diff !== null && Math.abs(row.diff) >= 20);
}

function renderNaturalCandidates() {
  const box = document.getElementById('refCandidates');
  if (!box) return;
  const search = document.getElementById('naturalSearch');
  const nameInput = document.getElementById('pName');
  const query = (search?.value || nameInput?.value || '').trim();
  if (!query) {
    box.innerHTML = '';
    return;
  }
  const candidates = findNaturalCandidates(query).slice(0, 8);
  if (!candidates.length) {
    box.innerHTML = '<p class="source-note">没有找到相近的天然食物；可以换个关键词，或留空不对比。</p>';
    return;
  }
  box.innerHTML = candidates.map(food => {
    const kcal = naturalKcal(food);
    return `
      <button class="ref-candidate" type="button" data-action="select-natural-ref" data-id="${food.id}">
        <span>
          <span class="rc-name">${escapeHtml(food.name)}</span>
          <span class="rc-meta">${escapeHtml(food.group)}${food.alias ? ` · ${escapeHtml(food.alias)}` : ''}</span>
        </span>
        <span class="rc-kcal">${formatKcal(kcal)} kcal</span>
      </button>
    `;
  }).join('');
}

function findNaturalCandidates(query) {
  const q = normalizeForSearch(query).replace(/纯|原味|无添加|牌/g, '');
  if (!q) return [];
  const scored = [];
  for (const food of foods) {
    const name = normalizeForSearch(food.name);
    const alias = normalizeForSearch(food.alias);
    let score = 0;
    if (name === q) score = 100;
    else if (name.includes(q) || q.includes(name)) score = 80;
    else if (alias && (alias.includes(q) || q.includes(alias))) score = 65;
    else {
      const qChars = [...new Set(q)];
      const nameChars = [...new Set(name)];
      const common = qChars.filter(ch => nameChars.includes(ch)).length;
      if (common >= Math.max(2, Math.ceil(qChars.length * 0.6))) score = 50 - Math.abs(name.length - q.length);
    }
    if (score > 0) scored.push({ food, score });
  }
  scored.sort((a, b) => b.score - a.score || a.food.id - b.food.id);
  return scored.map(item => item.food);
}

function updateNaturalRefUi() {
  const selected = document.getElementById('refSelected');
  const hidden = document.getElementById('naturalRefId');
  const defaultNatural = document.getElementById('defaultNatural');
  const labelRadio = document.getElementById('defaultLabel');
  if (!selected || !hidden) return;
  const refId = hidden.value;
  const natural = refId ? foodById.get(Number(refId)) : null;
  if (!natural) {
    selected.innerHTML = '';
    if (defaultNatural) {
      defaultNatural.disabled = true;
      defaultNatural.checked = false;
    }
    if (labelRadio) labelRadio.checked = true;
    return;
  }
  const kcal = naturalKcal(natural);
  selected.innerHTML = `
    <div class="ref-selected">
      <span>
        <span class="ref-name">参照：${escapeHtml(natural.name)}</span>
        <span class="ref-meta">${escapeHtml(natural.group)}${natural.alias ? ` · ${escapeHtml(natural.alias)}` : ''} · ${formatKcal(kcal)} kcal/100g</span>
      </span>
      <button class="btn small ghost" type="button" data-action="remove-natural-ref">移除</button>
    </div>
  `;
  if (defaultNatural) defaultNatural.disabled = false;
}

function selectNaturalRef(id) {
  const natural = foodById.get(Number(id));
  if (!natural) return;
  const search = document.getElementById('naturalSearch');
  if (search) search.value = natural.name;
  document.getElementById('naturalRefId').value = natural.id;
  editorState.naturalRefId = natural.id;
  document.getElementById('refCandidates').innerHTML = '';
  updateNaturalRefUi();
  renderComparison();
}

function removeNaturalRef() {
  document.getElementById('naturalRefId').value = '';
  editorState.naturalRefId = null;
  const search = document.getElementById('naturalSearch');
  if (search) search.value = '';
  document.getElementById('refCandidates').innerHTML = '';
  updateNaturalRefUi();
  renderComparison();
}

function saveProcessedFromEditor() {
  const f = readEditorForm();
  if (!f.name) {
    showToast('请填写产品名称。', 'error');
    return;
  }
  if (f.basis === 'serving' && (!Number.isFinite(f.servingSize) || f.servingSize <= 0)) {
    showToast('标签按“每份”标注时，请填写一份是多少。', 'error');
    return;
  }
  let label = labelPer100FromEditor();
  if (!label) {
    showToast('营养成分无法换算成每100g/mL，请检查。', 'error');
    return;
  }
  const natural = f.naturalRefId ? foodById.get(Number(f.naturalRefId)) : null;
  const defaultSource = f.defaultSource === 'natural' && natural ? 'natural' : 'label';
  const now = new Date().toISOString();
  const existing = editorState && editorState.id ? state.processedFoods.find(p => p.id === editorState.id) : null;
  const obj = {
    id: existing ? existing.id : uid('p'),
    brand: f.brand,
    name: f.name,
    ingredients: f.ingredients,
    form: f.form,
    basisUnit: label.unit,
    energy_kj: label.energy_kj,
    protein: label.protein,
    fat: label.fat,
    carbohydrate: label.carbohydrate,
    dietary_fiber: label.dietary_fiber,
    sodium: label.sodium,
    density: label.density,
    naturalRefId: natural ? natural.id : null,
    defaultSource,
    createdAt: existing ? (existing.createdAt || now) : now,
    updatedAt: now,
  };
  if (existing) Object.assign(existing, obj);
  else state.processedFoods.push(obj);
  saveState();

  const fromAdd = editorState && editorState.fromAdd;
  const addContext = editorState && editorState.addContext ? editorState.addContext : null;
  closeSheet();
  if (fromAdd) {
    openAddSheet({
      meal: addContext?.meal || defaultMeal(),
      tab: 'processed',
      selectedId: obj.id,
      selectedType: 'processed',
      mode: 'quantity',
    });
  } else {
    renderArchive();
  }
  showToast('加工食品档案已保存');
}

function cancelEditor() {
  const fromAdd = editorState && editorState.fromAdd;
  const addContext = editorState && editorState.addContext ? editorState.addContext : null;
  closeSheet();
  if (fromAdd) {
    openAddSheet({ meal: addContext?.meal || defaultMeal(), tab: 'processed', query: '' });
  }
}

function deleteProcessed(id) {
  if (!window.confirm('删除这条加工食品档案？历史记录仍会保留。')) return;
  state.processedFoods = state.processedFoods.filter(p => p.id !== id);
  saveState();
  closeSheet();
  renderArchive();
  showToast('档案已删除');
}

/* --------------------------- OCR flow ---------------------------- */

async function handleOcrFile(file) {
  if (!file.type || !file.type.startsWith('image/')) {
    showToast('请选择图片文件。', 'error');
    return;
  }
  if (file.size > 18 * 1024 * 1024) {
    showToast('图片超过 18MB，请裁剪或压缩后再试。', 'error');
    return;
  }
  try {
    const dataUrl = await compressImage(file);
    const preview = document.getElementById('ocrPreviewWrap');
    if (preview) {
      preview.innerHTML = `<img class="ocr-preview" src="${dataUrl}" alt="待识别的营养标签">`;
      preview.classList.remove('hidden');
    }
    const status = document.getElementById('ocrStatus');
    if (status) status.textContent = '正在识别营养标签，请稍候…';
    if (editorState) editorState.imageDataUrl = dataUrl;

    const res = await fetch('/api/ocr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: dataUrl }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: '识别服务返回了无法解析的内容' }));
    if (!res.ok || !data.ok) throw new Error(data.error || 'OCR 识别失败');
    applyOcrResult(data);
    if (status) status.textContent = '识别完成，请对照原图核对；图片不会保存。';
  } catch (err) {
    console.error(err);
    const status = document.getElementById('ocrStatus');
    if (status) status.textContent = `识别失败：${err.message || '请手动录入'}`;
    showToast('OCR 未完成，请手动录入或重试。', 'error');
  }
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractLabelValue(text, labels, unitPattern) {
  for (const label of labels) {
    const re = new RegExp(escapeRegExp(label) + '.*?([0-9]+(?:\\.[0-9]+)?)\\s*' + unitPattern, 'i');
    const match = text.match(re);
    if (match) return parseFloat(match[1]);
  }
  return null;
}

function extractEnergyText(text) {
  let kj = null;
  let kcal = null;
  if (/能量|热量|Energy/i.test(text)) {
    const mKj = text.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:kJ|kj|千焦)/);
    if (mKj) kj = parseFloat(mKj[1]);
    const mKcal = text.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:kcal|Kcal|千卡|大卡)/i);
    if (mKcal) kcal = parseFloat(mKcal[1]);
  }
  return { kj, kcal };
}

function parseLabelText(rawText) {
  const text = String(rawText || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  const flatAll = lines.join('').replace(/\s+/g, '');
  const result = {
    name: '',
    brand: '',
    ingredients: '',
    basis: 'unknown',
    servingSize: null,
    servingUnit: '',
    energyKj: null,
    energyKcal: null,
    protein: null,
    fat: null,
    carbohydrate: null,
    dietary_fiber: null,
    sodium: null,
    rawText: text,
    rows: lines,
    warnings: [],
  };

  // Basis
  if (/每100(?:g|克|ml|毫升)/i.test(flatAll)) {
    const match = flatAll.match(/每100(?:g|克|ml|毫升)/i);
    const token = match ? match[0].toLowerCase() : '';
    result.basis = (token.includes('ml') || token.includes('毫升')) ? '100ml' : '100g';
  } else if (/每份|一份|per\s*serv/i.test(flatAll)) {
    result.basis = 'serving';
    const match = flatAll.match(/每份[（(]?\s*([0-9]+(?:\.[0-9]+)?)\s*(g|克|ml|毫升)/i);
    if (match) {
      result.servingSize = parseFloat(match[1]);
      result.servingUnit = (match[2].toLowerCase().includes('ml') || match[2].includes('毫升')) ? 'ml' : 'g';
    }
  }

  // Brand / name
  const tableIndex = lines.findIndex(line => /营养成分表|营养成分/.test(line));
  const headLines = tableIndex >= 0 ? lines.slice(0, tableIndex) : lines.slice(0, 4);
  for (const line of headLines) {
    const brandMatch = line.match(/(?:品牌|商标)\s*[:：]\s*(.*)/);
    if (brandMatch) result.brand = brandMatch[1].trim();
    const nameMatch = line.match(/(?:产品名称|品名|名称)\s*[:：]\s*(.*)/);
    if (nameMatch) result.name = nameMatch[1].trim();
  }
  if (!result.name || !result.brand) {
    const ignored = /配料|营养成分|项目|每100|每份|NRV|生产日期|保质期|净含量/;
    const candidates = headLines.filter(line => !ignored.test(line) && !/^[\d.,%]+$/.test(line));
    if (candidates.length) {
      if (!result.brand && candidates.length >= 2) result.brand = candidates[0];
      if (!result.name) result.name = candidates.length >= 2 ? candidates[candidates.length - 1] : candidates[0];
    }
  }

  // Ingredients
  const ingredientLines = [];
  let collecting = false;
  for (const line of lines) {
    const flat = line.replace(/\s+/g, '');
    if (/配料表|配料/.test(flat)) {
      const after = line.replace(/^.*?配料(?:表)?\s*[:：]?\s*/, '').trim();
      if (after) ingredientLines.push(after);
      collecting = true;
      continue;
    }
    if (collecting) {
      if (/营养成分表|营养成分|项目|每100|每份/.test(flat)) break;
      ingredientLines.push(line);
    }
  }
  result.ingredients = ingredientLines.join(' ').trim();

  // Nutrients, line by line
  for (const line of lines) {
    const flat = line.replace(/\s+/g, '');
    const energy = extractEnergyText(flat);
    if (result.energyKj === null) result.energyKj = energy.kj;
    if (result.energyKcal === null) result.energyKcal = energy.kcal;
    if (result.protein === null) result.protein = extractLabelValue(flat, ['蛋白质', 'Protein'], '(?:g|克)');
    if (result.fat === null && /脂肪/.test(flat) && !/脂肪酸|饱和/.test(flat)) {
      result.fat = extractLabelValue(flat, ['脂肪', 'Fat'], '(?:g|克)');
    }
    if (result.carbohydrate === null) result.carbohydrate = extractLabelValue(flat, ['碳水化合物', '碳水', 'Carbohydrate'], '(?:g|克)');
    if (result.dietary_fiber === null) result.dietary_fiber = extractLabelValue(flat, ['膳食纤维', '纤维', 'Dietary fiber'], '(?:g|克)');
    if (result.sodium === null) result.sodium = extractLabelValue(flat, ['钠', 'Sodium'], '(?:mg|毫克)');
  }

  // Fallbacks for one-line pasted text
  if (result.energyKj === null && result.energyKcal === null) {
    const energy = extractEnergyText(flatAll);
    result.energyKj = energy.kj;
    result.energyKcal = energy.kcal;
  }
  if (result.protein === null) result.protein = extractLabelValue(flatAll, ['蛋白质', 'Protein'], '(?:g|克)');
  if (result.fat === null) {
    const m = flatAll.match(/脂肪(?!酸).*?([0-9]+(?:\.[0-9]+)?)\s*(?:g|克)/);
    if (m) result.fat = parseFloat(m[1]);
  }
  if (result.carbohydrate === null) result.carbohydrate = extractLabelValue(flatAll, ['碳水化合物', '碳水', 'Carbohydrate'], '(?:g|克)');
  if (result.dietary_fiber === null) result.dietary_fiber = extractLabelValue(flatAll, ['膳食纤维', '纤维', 'Dietary fiber'], '(?:g|克)');
  if (result.sodium === null) result.sodium = extractLabelValue(flatAll, ['钠', 'Sodium'], '(?:mg|毫克)');

  if (result.energyKj !== null && result.energyKcal === null) {
    result.energyKcal = Math.round((result.energyKj / 4.184) * 10) / 10;
  }
  if (result.energyKcal !== null && result.energyKj === null) {
    result.energyKj = Math.round((result.energyKcal * 4.184) * 10) / 10;
  }

  if (result.basis === 'unknown') result.warnings.push('未识别到营养标签的计量基准，请确认按每100g/每100mL/每份填写。');
  if (result.energyKj === null && result.energyKcal === null) result.warnings.push('未识别到能量。');
  if (result.protein === null) result.warnings.push('未识别到蛋白质。');
  if (result.fat === null) result.warnings.push('未识别到脂肪。');
  if (result.carbohydrate === null) result.warnings.push('未识别到碳水化合物。');
  if (result.sodium === null) result.warnings.push('未识别到钠。');
  return result;
}

function parsePastedText() {
  const input = document.getElementById('pasteText');
  const text = input ? input.value.trim() : '';
  if (!text) {
    showToast('请先粘贴标签文字。', 'amber');
    return;
  }
  const data = parseLabelText(text);
  const hasNutrition = [
    data.energyKj, data.energyKcal, data.protein, data.fat, data.carbohydrate,
    data.dietary_fiber, data.sodium,
  ].some(v => v !== null && v !== undefined);
  if (!hasNutrition) {
    showToast('没有解析到营养数据，请确认粘贴的是完整标签文字。', 'amber');
    return;
  }
  applyOcrResult(data, 'paste');
  const panel = document.getElementById('pastePanel');
  if (panel) panel.classList.add('hidden');
  showToast('文字解析完成，请核对字段');
}


function compressImage(file, maxSize = 2200) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('图片无法解码'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function applyOcrResult(data, mode = 'ocr') {
  const setValue = (id, value) => {
    const el = document.getElementById(id);
    if (el && value !== null && value !== undefined && value !== '') el.value = value;
  };
  setValue('pBrand', data.brand);
  setValue('pName', data.name);
  setValue('pIngredients', data.ingredients);
  if (data.energyKj !== null && data.energyKj !== undefined) {
    setValue('pEnergy', data.energyKj);
    setValue('pEnergyUnit', 'kJ');
  } else if (data.energyKcal !== null && data.energyKcal !== undefined) {
    setValue('pEnergy', data.energyKcal);
    setValue('pEnergyUnit', 'kcal');
  }
  setValue('pProtein', data.protein);
  setValue('pFat', data.fat);
  setValue('pCarb', data.carbohydrate);
  setValue('pFiber', data.dietary_fiber);
  setValue('pSodium', data.sodium);
  if (data.basis === '100g') {
    setValue('pBasis', '100');
  } else if (data.basis === '100ml') {
    setValue('pBasis', '100');
    setValue('pForm', 'liquid');
  } else if (data.basis === 'serving') {
    setValue('pBasis', 'serving');
    if (data.servingUnit === 'ml') setValue('pForm', 'liquid');
    else if (data.servingUnit === 'g') setValue('pForm', 'solid');
    if (data.servingSize) setValue('pServing', data.servingSize);
  }
  const status = document.getElementById('ocrStatus');
  const warnings = document.getElementById('ocrWarnings');
  if (status) status.textContent = mode === 'paste'
    ? '文字解析完成，请核对字段；粘贴文字不涉及图片。'
    : '识别完成，请对照原图核对；图片不会保存。';
  if (warnings) {
    const list = Array.isArray(data.warnings) ? data.warnings : [];
    warnings.innerHTML = list.length
      ? `<div class="ocr-warning">${list.map(w => escapeHtml(w)).join('<br>')}</div>`
      : '';
  }
  const preview = document.getElementById('ocrPreviewWrap');
  if (mode !== 'paste' && preview && data.rawText) {
    preview.insertAdjacentHTML('beforeend', `<details><summary style="padding-left:8px">识别原文</summary><div class="raw-ocr">${escapeHtml(data.rawText)}</div></details>`);
  }
  updateServingVisibility();
  const name = document.getElementById('pName')?.value || '';
  if (name) {
    const search = document.getElementById('naturalSearch');
    if (search && !document.getElementById('naturalRefId')?.value) {
      search.value = name;
      renderNaturalCandidates();
    }
  }
  renderComparison();
}

/* ------------------------ export / backup ------------------------ */

function excelNumber(value, digits = 2) {
  if (value === null || value === undefined) return '-';
  if (value === 'Tr') return 'Tr';
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return Math.round(n * (10 ** digits)) / (10 ** digits);
}

function exportExcel() {
  if (typeof XLSX === 'undefined') {
    showToast('Excel 导出组件未加载。', 'error');
    return;
  }
  const confirmed = state.records
    .filter(r => r.status === 'record')
    .sort((a, b) => {
      const d = String(a.date).localeCompare(String(b.date));
      if (d !== 0) return d;
      const m = MEAL_ORDER.indexOf(a.meal) - MEAL_ORDER.indexOf(b.meal);
      if (m !== 0) return m;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
  if (!confirmed.length && !state.processedFoods.length) {
    showToast('还没有可导出的记录或档案。', 'amber');
    return;
  }
  const wb = XLSX.utils.book_new();

  const recordRows = [
    ['日期', '餐次', '食物', '品牌', '类型', '数量', '单位', '能量(kcal)', '蛋白质(g)', '脂肪(g)', '碳水(g)', '膳食纤维(g)', '钠(mg)', '数据口径'],
  ];
  for (const r of confirmed) {
    const v = recordNutrients(r);
    recordRows.push([
      r.date,
      mealLabel(r.meal),
      r.name,
      r.brand || '',
      r.foodType === 'natural' ? '天然食材' : '加工食品',
      r.amount,
      r.unit,
      excelNumber(v.kcal, 1),
      excelNumber(v.protein, 2),
      excelNumber(v.fat, 2),
      excelNumber(v.carbohydrate, 2),
      excelNumber(v.dietary_fiber, 2),
      excelNumber(v.sodium, 2),
      sourceLabel(r.source),
    ]);
  }
  const wsRecords = XLSX.utils.aoa_to_sheet(recordRows);
  wsRecords['!cols'] = [
    { wch: 12 }, { wch: 8 }, { wch: 28 }, { wch: 18 }, { wch: 10 }, { wch: 9 }, { wch: 7 },
    { wch: 12 }, { wch: 11 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, wsRecords, 'CaCa记录');

  const archiveRows = [
    ['品牌', '名称', '配料表', '形态', '每100单位', '能量(kJ)', '能量(kcal)', '蛋白质(g)', '脂肪(g)', '碳水(g)', '膳食纤维(g)', '钠(mg)', '天然参照', '默认口径', '更新时间'],
  ];
  for (const p of sortedProcessedFoods()) {
    const natural = processedNaturalRef(p);
    archiveRows.push([
      p.brand || '',
      p.name || '',
      p.ingredients || '',
      p.form === 'liquid' ? '液体' : '固体',
      p.basisUnit === 'ml' ? '100mL' : '100g',
      excelNumber(p.energy_kj, 1),
      excelNumber(processedKcal(p), 1),
      excelNumber(p.protein, 2),
      excelNumber(p.fat, 2),
      excelNumber(p.carbohydrate, 2),
      excelNumber(p.dietary_fiber, 2),
      excelNumber(p.sodium, 2),
      natural ? natural.name : '',
      p.defaultSource === 'natural' && natural ? '天然参照' : '包装标签',
      p.updatedAt ? String(p.updatedAt).slice(0, 19).replace('T', ' ') : '',
    ]);
  }
  const wsArchive = XLSX.utils.aoa_to_sheet(archiveRows);
  wsArchive['!cols'] = [
    { wch: 16 }, { wch: 28 }, { wch: 50 }, { wch: 8 }, { wch: 11 }, { wch: 11 }, { wch: 12 },
    { wch: 11 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 10 }, { wch: 18 }, { wch: 12 }, { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsArchive, '加工食品档案');

  const drafts = state.records.filter(r => r.status === 'draft').length;
  const infoRows = [
    ['CaCa 导出'],
    ['导出时间', new Date().toLocaleString('zh-CN')],
    ['确认记录', confirmed.length],
    ['加工食品档案', state.processedFoods.length],
    ['未确认草稿', drafts],
    ['数据来源', '食物营养成分查询平台：https://nlc.chinanutri.cn/fq/'],
    ['说明', 'Excel 只包含已确认的实际记录；草稿未导出。JSON 备份才包含草稿。'],
    ['单位', '记录表和档案表分别标明 g/mL 及每100g/100mL。'],
    ['缺失值', '显示为 -；Tr 表示源站标注的微量。'],
    ['版权提示', '源站声明：数据未经中国疾病预防控制中心营养与健康所允许，任何单位和个人不得用于商业目的。'],
  ];
  const wsInfo = XLSX.utils.aoa_to_sheet(infoRows);
  wsInfo['!cols'] = [{ wch: 18 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, wsInfo, '说明');

  const filename = `CaCa_饮食记录_${todayStr()}.xlsx`;
  XLSX.writeFile(wb, filename, { compression: true });
  showToast(`已导出 ${confirmed.length} 条记录${drafts ? `（${drafts} 条草稿未导出）` : ''}`);
}

function exportJson() {
  const payload = {
    app: 'food-journal',
    exportedAt: new Date().toISOString(),
    ...state,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `CaCa_备份_${todayStr()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('已导出 JSON 备份');
}

function importJsonFile(file) {
  const reader = new FileReader();
  reader.onerror = () => showToast('读取备份失败。', 'error');
  reader.onload = () => {
    try {
      let data = JSON.parse(String(reader.result));
      if (data && data.app === 'food-journal' && data.records) {
        // already our wrapper
      } else if (data && data.data && data.data.records) {
        data = data.data;
      }
      if (!data || !Array.isArray(data.records)) throw new Error('备份中没有 records');
      if (!window.confirm('导入会替换当前本机数据，确定继续？')) return;
      state.records = data.records.filter(r => r && r.id && r.per100);
      state.processedFoods = Array.isArray(data.processedFoods) ? data.processedFoods.filter(p => p && p.id) : [];
      state.recentNaturalIds = Array.isArray(data.recentNaturalIds) ? data.recentNaturalIds.map(Number).filter(Number.isFinite) : [];
      saveState();
      currentDate = todayStr();
      currentView = 'today';
      switchView('today');
      showToast(`已导入 ${state.records.length} 条记录、${state.processedFoods.length} 条档案`);
    } catch (err) {
      console.error(err);
      showToast('备份文件格式不正确。', 'error');
    }
  };
  reader.readAsText(file);
}

function openHelpSheet() {
  openSheet(`
    ${sheetHead('CaCa 数据与说明', '这个工具只在自己的浏览器里保存数据')}
    <div class="help-text">
      <p><b>本机数据</b><br>所有记录和加工食品档案保存在当前浏览器的 localStorage。没有账号，没有云端同步；清空浏览器数据、换手机或换浏览器后，原数据不会自动出现，请用“导出 JSON 备份”并妥善保存。</p>
      <p><b>天然食物</b><br>内置 1,356 条天然食物，按每 100g 可食部提供营养数据。原始来源：<a href="https://nlc.chinanutri.cn/fq/" target="_blank" rel="noopener">食物营养成分查询平台</a>。</p>
      <p><b>加工食品与 OCR</b><br>加工食品可以手动录入，也可以上传营养标签，由本机 macOS Vision 识别后填入；还可以直接粘贴 iPhone“实况文本”识别出的整段文字来解析。粘贴模式不需要 OCR API 或 Mac。图片只用于识别，识别后不保存；识别结果必须由你核对。</p>
      <p><b>口径与对比</b><br>加工食品默认采用包装标签值，也可以选择一条天然食物作为参照。能量、蛋白质、脂肪或碳水任一项相差超过 20% 会提醒；不会自动替换。标签值和天然值不会逐项混用。</p>
      <p><b>记录</b><br>添加的食物先进入草稿。可以按餐确认，也可以全部确认；确认后只保留实际记录，不保留计划方案。草稿本身是本地临时数据，也包含在 JSON 备份里。</p>
      <p><b>导出</b><br>Excel 只导出已确认记录和加工食品档案；JSON 是完整、可恢复的备份（包含草稿）。</p>
      <p><b>版权提示</b><br>源站声明：本网站食物营养成分数据来源于中国疾病预防控制中心营养与健康所建立的中国食物成分表，未经中国疾病预防控制中心营养与健康所允许，任何单位和个人不得用于商业目的。</p>
    </div>
    <div class="sheet-actions">
      <button class="btn primary" type="button" data-action="close-sheet">知道了</button>
    </div>
  `);
}

/* --------------------------- big events -------------------------- */

function chooseMeal(meal) {
  if (!addState) return;
  addState.meal = meal;
  document.querySelectorAll('.meal-chip').forEach(chip => {
    chip.classList.toggle('active', chip.dataset.meal === meal);
  });
}

function handleGlobalClick(e) {
  const viewBtn = e.target.closest('[data-view]');
  if (viewBtn) {
    switchView(viewBtn.dataset.view);
    return;
  }
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;
  if (!action) return;

  if (action === 'add') {
    openAddSheet({ meal: target.dataset.meal || null });
    return;
  }
  if (action === 'choose-meal') { chooseMeal(target.dataset.meal); return; }
  if (action === 'add-tab') {
    if (!addState) return;
    addState.tab = target.dataset.tab === 'processed' ? 'processed' : 'natural';
    addState.query = '';
    addState.category = '';
    addState.mode = 'search';
    addState.selectedId = null;
    addState.selectedType = null;
    renderAddSheet();
    return;
  }
  if (action === 'pick-natural') { pickNatural(target.dataset.id); return; }
  if (action === 'pick-processed') { pickProcessed(target.dataset.id); return; }
  if (action === 'add-back') {
    if (!addState) return;
    addState.mode = 'search';
    addState.selectedId = null;
    addState.selectedType = null;
    addState.source = null;
    renderAddSheet();
    return;
  }
  if (action === 'add-selected') { addSelectedRecord(); return; }
  if (action === 'open-record') {
    openRecordDetail(target.dataset.id || target.closest('[data-id]')?.dataset.id);
    return;
  }
  if (action === 'save-record') { saveRecordFromDetail(target.dataset.id); return; }
  if (action === 'delete-record') { deleteRecordById(target.dataset.id); return; }
  if (action === 'replace-record') { replaceRecordById(target.dataset.id); return; }
  if (action === 'confirm-record') { confirmRecordById(target.dataset.id); return; }
  if (action === 'confirm-meal') { confirmMeal(target.dataset.meal); return; }
  if (action === 'confirm-all') { confirmAll(); return; }
  if (action === 'prev-date') { currentDate = addDays(currentDate, -1); renderToday(); return; }
  if (action === 'next-date') { currentDate = addDays(currentDate, 1); renderToday(); return; }
  if (action === 'go-today') { currentDate = todayStr(); renderToday(); return; }
  if (action === 'new-processed') { openProcessedEditor(); return; }
  if (action === 'new-processed-from-add') {
    const context = { meal: addState ? addState.meal : defaultMeal() };
    openProcessedEditor({ fromAdd: true, addContext: context });
    return;
  }
  if (action === 'open-processed') { openProcessedEditor({ id: target.dataset.id }); return; }
  if (action === 'select-natural-ref') { selectNaturalRef(target.dataset.id); return; }
  if (action === 'remove-natural-ref') { removeNaturalRef(); return; }
  if (action === 'save-processed') { saveProcessedFromEditor(); return; }
  if (action === 'cancel-editor') { cancelEditor(); return; }
  if (action === 'delete-processed') { deleteProcessed(target.dataset.id); return; }
  if (action === 'export-excel') { closeMenu(); exportExcel(); return; }
  if (action === 'export-json') { closeMenu(); exportJson(); return; }
  if (action === 'import-json') {
    closeMenu();
    document.getElementById('importFile').click();
    return;
  }
  if (action === 'show-help') { closeMenu(); openHelpSheet(); return; }
  if (action === 'close-sheet') { closeSheet(); return; }
}

function bindGlobalEvents() {
  document.addEventListener('click', handleGlobalClick);
  document.getElementById('menuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleMenu();
  });
  document.addEventListener('click', (e) => {
    if (menuOpen && !e.target.closest('#menuPopover') && !e.target.closest('#menuBtn')) {
      closeMenu();
    }
  });
  const overlay = document.getElementById('overlay');
  if (overlay) {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeSheet();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMenu();
      closeSheet();
    }
  });
  const importFile = document.getElementById('importFile');
  if (importFile) {
    importFile.addEventListener('change', () => {
      const file = importFile.files && importFile.files[0];
      if (file) importJsonFile(file);
      importFile.value = '';
    });
  }
}

init();
