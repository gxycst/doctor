(function () {
  const STORAGE_NOTES_KEY = 'originator_drug_notes_v1';
  const STORAGE_CUSTOM_GUIDES_KEY = 'originator_custom_guides_v1';

  const categories = window.DRUG_CATEGORIES || [];
  const drugs = window.DRUGS_DATA || [];
  const defaultGuides = window.GUIDES_DATA || [];

  let activeView = 'catalog';
  let activeCategory = 'all';
  let searchQuery = '';
  let currentModalDrugId = null;
  let toastTimer = null;

  // DOM Elements
  const tabCatalog = document.getElementById('tabCatalog');
  const tabGuides = document.getElementById('tabGuides');
  const catalogView = document.getElementById('catalogView');
  const guidesView = document.getElementById('guidesView');
  const totalDrugBadge = document.getElementById('totalDrugBadge');
  const totalGuideBadge = document.getElementById('totalGuideBadge');

  const searchInput = document.getElementById('searchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const resultCountText = document.getElementById('resultCountText');
  const categoryBar = document.getElementById('categoryBar');
  const drugContainer = document.getElementById('drugContainer');
  const emptyState = document.getElementById('emptyState');
  const resetFilterBtn = document.getElementById('resetFilterBtn');

  const guidesGrid = document.getElementById('guidesGrid');

  // Drug Modal
  const drugModalBackdrop = document.getElementById('drugModalBackdrop');
  const closeDrugModal = document.getElementById('closeDrugModal');
  const modalDrugImg = document.getElementById('modalDrugImg');
  const modalBadges = document.getElementById('modalBadges');
  const modalDrugTitle = document.getElementById('modalDrugTitle');
  const modalDrugGeneric = document.getElementById('modalDrugGeneric');
  const modalDrugOriginator = document.getElementById('modalDrugOriginator');
  const modalJdQuery = document.getElementById('modalJdQuery');
  const modalCopyBtn = document.getElementById('modalCopyBtn');
  const modalIndications = document.getElementById('modalIndications');
  const modalHighlights = document.getElementById('modalHighlights');
  const modalUsageNotes = document.getElementById('modalUsageNotes');
  const modalTips = document.getElementById('modalTips');

  const toastEl = document.getElementById('toast');

  // ==================== Storage Helpers ====================
  function loadNotes() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_NOTES_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveNote(drugId, text) {
    const notes = loadNotes();
    const trimmed = text.trim();
    if (trimmed) {
      notes[drugId] = trimmed;
    } else {
      delete notes[drugId];
    }
    try {
      localStorage.setItem(STORAGE_NOTES_KEY, JSON.stringify(notes));
    } catch {
      // ignore quota errors
    }
  }

  function loadCustomGuides() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_CUSTOM_GUIDES_KEY) || '[]');
    } catch {
      return [];
    }
  }

  function saveCustomGuides(list) {
    try {
      localStorage.setItem(STORAGE_CUSTOM_GUIDES_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  // ==================== Clipboard & Toast ====================
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('show');
    }, 2000);
  }

  async function copyText(text, triggerBtn) {
    let ok = false;
    if (window.AndroidBridge && typeof window.AndroidBridge.copyText === 'function') {
      try {
        ok = Boolean(window.AndroidBridge.copyText(text));
      } catch {
        ok = false;
      }
    }
    if (!ok && navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      document.body.removeChild(ta);
    }

    if (ok) {
      showToast(`已复制「${text}」`);
      if (triggerBtn) {
        const prevHtml = triggerBtn.innerHTML;
        triggerBtn.classList.add('copied');
        const isIconOnly = triggerBtn.classList.contains('copy-icon-btn');
        triggerBtn.innerHTML = isIconOnly
          ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M5 13L9 17L19 7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          : '<span>✓ 已复制</span>';
        setTimeout(() => {
          triggerBtn.classList.remove('copied');
          triggerBtn.innerHTML = prevHtml;
        }, 1500);
      }
    } else {
      showToast('复制失败，请手动选中药名复制');
    }
  }

  // ==================== Filtering & Rendering ====================
  function getCategoryMap() {
    const map = {};
    categories.forEach((c) => {
      map[c.id] = c;
    });
    return map;
  }

  function getFilteredDrugs() {
    const q = searchQuery.trim().toLowerCase();
    return drugs.filter((d) => {
      if (
        activeCategory !== 'all' &&
        d.category !== activeCategory &&
        !(d.extraCategories || []).includes(activeCategory)
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        d.brandName,
        d.genericName,
        d.jdQuery,
        d.originator,
        d.dosageForm,
        d.audience,
        d.summary,
        d.indications,
        ...(d.tags || [])
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  function renderCategoryBar() {
    const counts = { all: drugs.length };
    drugs.forEach((d) => {
      counts[d.category] = (counts[d.category] || 0) + 1;
      (d.extraCategories || []).forEach((ec) => {
        counts[ec] = (counts[ec] || 0) + 1;
      });
    });

    categoryBar.innerHTML = categories
      .map((cat) => {
        const count = counts[cat.id] || 0;
        const isActive = activeCategory === cat.id;
        return `
          <button
            type="button"
            class="cat-pill ${isActive ? 'active' : ''}"
            data-cat="${cat.id}"
            role="tab"
            aria-selected="${isActive}"
          >
            <span class="cat-icon">${cat.icon}</span>
            <span class="cat-name">${cat.name}</span>
            <span class="cat-count">${count}</span>
          </button>
        `;
      })
      .join('');
  }

  function createDrugCardHtml(drug, notesMap) {
    const hasNote = Boolean(notesMap[drug.id]);
    return `
      <article class="drug-card" data-drug-id="${drug.id}" tabindex="0">
        <div class="drug-card-top">
          <div class="drug-thumb-box">
            <img
              class="drug-thumb"
              src="${drug.image}"
              alt="${drug.brandName} ${drug.genericName}"
              loading="lazy"
              onerror="this.style.display='none';this.nextElementSibling.style.display='block';"
            >
            <span class="drug-thumb-fallback" style="display:none;">💊</span>
          </div>
          <div class="drug-info">
            <div class="drug-name-row">
              <div class="drug-brand-wrap">
                <h3 class="drug-brand">${escapeHtml(drug.brandName)}</h3>
                <button
                  type="button"
                  class="copy-icon-btn"
                  data-copy="${escapeAttr(drug.jdQuery)}"
                  title="复制「${escapeAttr(drug.jdQuery)}」"
                  aria-label="复制 ${escapeAttr(drug.jdQuery)}"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                    <rect x="9" y="9" width="13" height="13" rx="2" stroke="currentColor" stroke-width="2"/>
                    <path d="M5 15H4C2.9 15 2 14.1 2 13V4C2 2.9 2.9 2 4 2H13C14.1 2 15 2.9 15 4V5" stroke="currentColor" stroke-width="2"/>
                  </svg>
                </button>
              </div>
              <span class="drug-form-tag">${escapeHtml(drug.dosageForm)}</span>
            </div>
            <div class="drug-generic" title="${escapeHtml(drug.genericName)}">${escapeHtml(drug.genericName)}</div>
            <div class="drug-meta-line">
              <span class="meta-chip">${escapeHtml(drug.audience)}</span>
              <span>${escapeHtml(formatOriginatorShort(drug.originator))}</span>
            </div>
          </div>
        </div>

        <p class="drug-summary">${escapeHtml(drug.summary)}</p>
      </article>
    `;
  }

  function renderDrugs() {
    const filtered = getFilteredDrugs();
    const notesMap = loadNotes();
    const catMap = getCategoryMap();

    resultCountText.textContent = `显示 ${filtered.length} / ${drugs.length} 种药品`;
    totalDrugBadge.textContent = String(drugs.length);

    if (filtered.length === 0) {
      drugContainer.innerHTML = '';
      emptyState.classList.remove('hidden');
      return;
    }

    emptyState.classList.add('hidden');

    // When viewing "全部" without a search query, group by disease category
    if (activeCategory === 'all' && !searchQuery.trim()) {
      const grouped = {};
      filtered.forEach((d) => {
        if (!grouped[d.category]) grouped[d.category] = [];
        grouped[d.category].push(d);
      });

      drugContainer.innerHTML = categories
        .filter((c) => c.id !== 'all' && grouped[c.id] && grouped[c.id].length > 0)
        .map((c) => {
          const items = grouped[c.id];
          return `
            <section class="category-group">
              <div class="category-group-header">
                <span>${c.icon}</span>
                <h2 class="category-group-title">${c.name}</h2>
                <span class="category-group-count">${items.length}</span>
              </div>
              <div class="drug-grid">
                ${items.map((d) => createDrugCardHtml(d, notesMap)).join('')}
              </div>
            </section>
          `;
        })
        .join('');
    } else {
      drugContainer.innerHTML = `
        <div class="drug-grid">
          ${filtered.map((d) => createDrugCardHtml(d, notesMap)).join('')}
        </div>
      `;
    }
  }

  // ==================== Guides Rendering ====================
  function renderGuides() {
    const customGuides = loadCustomGuides();
    const allGuides = [...customGuides, ...defaultGuides];
    totalGuideBadge.textContent = String(allGuides.length);

    const drugMap = {};
    drugs.forEach((d) => {
      drugMap[d.id] = d;
    });

    guidesGrid.innerHTML = allGuides
      .map((g) => {
        const relatedChips = (g.relatedDrugIds || [])
          .map((id) => drugMap[id])
          .filter(Boolean)
          .map(
            (d) => `
              <button type="button" class="guide-drug-chip" data-open-drug="${d.id}">
                <span>💊</span>
                <span>${escapeHtml(d.brandName)} · ${escapeHtml(d.genericName)}</span>
              </button>
            `
          )
          .join('');

        return `
          <article class="guide-card">
            <div class="guide-card-header">
              <div class="guide-title-wrap">
                <div class="guide-icon">${escapeHtml(g.icon || '📝')}</div>
                <div>
                  <h3 class="guide-title">${escapeHtml(g.title)}</h3>
                  <div class="guide-cat-tag">${escapeHtml(g.category || '个人记录')}</div>
                </div>
              </div>
              ${
                g.isCustom
                  ? `<button type="button" class="guide-delete-btn" data-delete-guide="${g.id}">删除</button>`
                  : ''
              }
            </div>
            ${g.summary ? `<div class="guide-summary">${escapeHtml(g.summary)}</div>` : ''}
            <ol class="guide-steps">
              ${(g.steps || []).map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
            </ol>
            ${relatedChips ? `<div class="guide-drugs">${relatedChips}</div>` : ''}
          </article>
        `;
      })
      .join('');
  }

  // ==================== Drug Detail Modal ====================
  function openDrugModal(drugId) {
    const drug = drugs.find((d) => d.id === drugId);
    if (!drug) return;

    currentModalDrugId = drugId;
    const catMap = getCategoryMap();
    const cat = catMap[drug.category];
    const notesMap = loadNotes();

    modalDrugImg.src = drug.image;
    modalDrugImg.alt = `${drug.brandName} ${drug.genericName}`;
    modalBadges.innerHTML = `
      <span class="modal-badge">${cat ? cat.icon + ' ' + cat.name : ''}</span>
      <span class="modal-badge modal-badge-muted">${escapeHtml(drug.dosageForm)}</span>
      <span class="modal-badge modal-badge-muted">${escapeHtml(drug.audience)}</span>
    `;
    modalDrugTitle.textContent = drug.brandName;
    modalDrugGeneric.textContent = drug.genericName;
    modalDrugOriginator.textContent = `原研/厂商：${drug.originator}`;

    modalJdQuery.textContent = drug.jdQuery;

    modalIndications.textContent = drug.indications;
    modalHighlights.textContent = drug.highlights;
    modalUsageNotes.textContent = drug.usageNotes;
    modalTips.textContent = drug.tips;

    drugModalBackdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeDrugModalFn() {
    drugModalBackdrop.classList.add('hidden');
    document.body.style.overflow = '';
    currentModalDrugId = null;
  }

  window.__closeModalIfOpen = function () {
    if (!drugModalBackdrop.classList.contains('hidden')) {
      closeDrugModalFn();
      return true;
    }
    return false;
  };

  // ==================== Helpers ====================
  function formatOriginatorShort(str) {
    const first = String(str || '').split('/')[0].trim();
    const openCount = (first.match(/\(/g) || []).length;
    const closeCount = (first.match(/\)/g) || []).length;
    if (openCount > closeCount) {
      return first.replace(/\s*\([^)]*$/, '').trim();
    }
    return first;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
  }

  // ==================== Event Listeners ====================
  function switchView(view) {
    activeView = view;
    tabCatalog.classList.toggle('active', view === 'catalog');
    tabGuides.classList.toggle('active', view === 'guides');
    catalogView.classList.toggle('active', view === 'catalog');
    guidesView.classList.toggle('active', view === 'guides');
  }

  tabCatalog.addEventListener('click', () => switchView('catalog'));
  tabGuides.addEventListener('click', () => switchView('guides'));

  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    clearSearchBtn.classList.toggle('hidden', !searchQuery);
    renderDrugs();
  });

  clearSearchBtn.addEventListener('click', () => {
    searchQuery = '';
    searchInput.value = '';
    clearSearchBtn.classList.add('hidden');
    renderDrugs();
    searchInput.focus();
  });

  resetFilterBtn.addEventListener('click', () => {
    activeCategory = 'all';
    searchQuery = '';
    searchInput.value = '';
    clearSearchBtn.classList.add('hidden');
    renderCategoryBar();
    renderDrugs();
  });

  categoryBar.addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-pill');
    if (!btn) return;
    activeCategory = btn.dataset.cat;
    renderCategoryBar();
    renderDrugs();
    const activeEl = categoryBar.querySelector('.cat-pill.active');
    if (activeEl && activeEl.scrollIntoView) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  });

  drugContainer.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('.copy-icon-btn, .copy-btn');
    if (copyBtn) {
      e.stopPropagation();
      copyText(copyBtn.dataset.copy, copyBtn);
      return;
    }
    const card = e.target.closest('.drug-card');
    if (card) {
      openDrugModal(card.dataset.drugId);
    }
  });

  drugContainer.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const card = e.target.closest('.drug-card');
      if (card && !e.target.closest('.copy-icon-btn, .copy-btn')) {
        e.preventDefault();
        openDrugModal(card.dataset.drugId);
      }
    }
  });

  modalCopyBtn.addEventListener('click', () => {
    if (!currentModalDrugId) return;
    const drug = drugs.find((d) => d.id === currentModalDrugId);
    if (drug) {
      copyText(drug.jdQuery, modalCopyBtn);
    }
  });

  closeDrugModal.addEventListener('click', closeDrugModalFn);
  drugModalBackdrop.addEventListener('click', (e) => {
    if (e.target === drugModalBackdrop) closeDrugModalFn();
  });

  guidesGrid.addEventListener('click', (e) => {
    const drugChip = e.target.closest('.guide-drug-chip');
    if (drugChip) {
      openDrugModal(drugChip.dataset.openDrug);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!drugModalBackdrop.classList.contains('hidden')) closeDrugModalFn();
    }
  });

  // Initial render
  renderCategoryBar();
  renderDrugs();
  renderGuides();

  // Register PWA Service Worker (works on HTTPS / localhost, skipped on file://)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
})();
