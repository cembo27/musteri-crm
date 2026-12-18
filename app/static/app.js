/* ==========================================================================
   Müşteri CRM — İstemci Uygulaması (Açık/Koyu Tema + Sürükle-Bırak Kanban)
   ========================================================================== */

(() => {
  'use strict';

  const STATUS_LABELS = {
    lead: 'Potansiyel',
    active: 'Aktif',
    vip: 'VIP',
    inactive: 'Pasif',
  };

  const KANBAN_COLUMNS = [
    { key: 'lead', title: 'Potansiyel (Lead)', dot: 'var(--status-lead-dot)' },
    { key: 'active', title: 'Aktif Müşteri', dot: 'var(--status-active-dot)' },
    { key: 'vip', title: 'VIP', dot: 'var(--status-vip-dot)' },
    { key: 'inactive', title: 'Pasif', dot: 'var(--status-inactive-dot)' },
  ];

  const NOTE_TYPE_LABELS = {
    note: 'Not',
    call: 'Telefon',
    meeting: 'Toplantı',
    email: 'E-posta',
    task: 'Görev',
  };

  const VIEW_TITLES = {
    all: 'Tüm Müşteriler',
    active: 'Aktif Müşteriler',
    vip: 'VIP Müşteriler',
    lead: 'Potansiyel Müşteriler',
    inactive: 'Pasif Müşteriler',
    reminders: 'Yaklaşan Hatırlatmalar',
    archived: 'Arşiv (Silinen Müşteriler)',
  };

  const SUN_SVG =
    '<svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
  const MOON_SVG =
    '<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';

  const AVATAR_HUES = [168, 204, 34, 152, 192, 18, 218];

  const state = {
    user: null,
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    view: 'all',
    selectedTagId: null,
    q: '',
    city: '',
    sort: 'updated_desc',
    displayMode:
      localStorage.getItem('crm_display_mode') || (window.innerWidth < 768 ? 'cards' : 'table'),
    limit: 30,
    offset: 0,
    total: 0,
    customers: [],
    tags: [],
    stats: null,
    activeCustomer: null,
    selectedFormTagIds: new Set(),
    dragCustomerId: null,
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initials(name) {
    const parts = String(name || '?').trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return parts[0].slice(0, 2).toUpperCase();
  }

  function avatarStyle(name) {
    let hash = 0;
    const str = String(name || '');
    for (let i = 0; i < str.length; i += 1) {
      hash = (hash * 31 + str.charCodeAt(i)) | 0;
    }
    const hue = AVATAR_HUES[Math.abs(hash) % AVATAR_HUES.length];
    if (state.theme === 'dark') {
      return `background: hsla(${hue}, 55%, 45%, 0.18); color: hsl(${hue}, 70%, 72%); border-color: hsla(${hue}, 55%, 52%, 0.25);`;
    }
    return `background: hsl(${hue}, 48%, 93%); color: hsl(${hue}, 64%, 26%); border-color: hsl(${hue}, 38%, 85%);`;
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  }

  function formatDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  }

  function normalizePhoneForWhatsApp(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('0') && digits.length === 11) return '9' + digits;
    if (digits.length === 10 && digits.startsWith('5')) return '90' + digits;
    return digits;
  }

  function toast(message, isError = false) {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = `toast${isError ? ' error' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  // =========================================================================
  // Tema Yönetimi (Açık / Koyu)
  // =========================================================================
  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    try {
      localStorage.setItem('crm_theme', state.theme);
    } catch {}
    syncThemeButtons();
    if (state.user && state.view !== 'reminders') {
      renderCustomers();
    }
  }

  function syncThemeButtons() {
    const isDark = state.theme === 'dark';
    document.querySelectorAll('.theme-icon-slot').forEach((el) => {
      el.innerHTML = isDark ? SUN_SVG : MOON_SVG;
    });
    document.querySelectorAll('.theme-label-slot').forEach((el) => {
      el.textContent = isDark ? 'Açık Tema' : 'Koyu Tema';
    });
  }

  function toggleTheme() {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  }

  // =========================================================================
  // API İstemcisi
  // =========================================================================
  async function api(url, options = {}) {
    const opts = {
      credentials: 'same-origin',
      headers: { ...(options.headers || {}) },
      ...options,
    };
    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body !== 'string') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }

    const res = await fetch(url, opts);
    if (res.status === 401 && !url.includes('/api/auth/login')) {
      showAuthScreen();
      throw new Error('Oturum süresi doldu.');
    }

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      const msg = (data && data.detail) || (typeof data === 'string' && data) || 'İşlem başarısız oldu.';
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }
    return data;
  }

  // =========================================================================
  // Oturum Akışı
  // =========================================================================
  function showAuthScreen() {
    state.user = null;
    $('app-shell').classList.add('hidden');
    $('auth-screen').classList.remove('hidden');
    closeAllOverlays();
  }

  function showAppShell(user) {
    state.user = user;
    $('auth-screen').classList.add('hidden');
    $('app-shell').classList.remove('hidden');

    $('current-user-name').textContent = user.full_name;
    $('current-user-role').textContent = user.role === 'admin' ? 'Yönetici (Admin)' : 'Personel';
    $('current-user-avatar').textContent = initials(user.full_name);

    updateDisplayToggleUI();
    refreshAll();
  }

  async function bootstrap() {
    syncThemeButtons();
    try {
      const user = await api('/api/auth/me');
      showAppShell(user);
    } catch {
      showAuthScreen();
    }
  }

  // =========================================================================
  // Veri Yükleme
  // =========================================================================
  async function refreshAll() {
    await Promise.all([loadStats(), loadTags()]);
    if (state.view === 'reminders') {
      renderReminders();
    } else {
      await loadCustomers();
    }
  }

  async function loadStats() {
    const stats = await api('/api/stats');
    state.stats = stats;
    const c = stats.counts;
    $('count-all').textContent = c.total;
    $('count-active').textContent = c.active_count;
    $('count-vip').textContent = c.vip_count;
    $('count-lead').textContent = c.lead_count;
    $('count-inactive').textContent = c.inactive_count;
    $('count-archived').textContent = c.archived_count;
    $('count-reminders').textContent = stats.upcoming_reminders.length;

    $('stat-total').textContent = c.total;
    $('stat-active').textContent = c.active_count;
    $('stat-vip').textContent = c.vip_count;
    $('stat-reminders').textContent = stats.upcoming_reminders.length;

    syncSummaryActiveState();

    const citySelect = $('city-filter');
    const prevCity = state.city;
    citySelect.innerHTML = '<option value="">Tüm Şehirler</option>';
    stats.cities.forEach((city) => {
      const opt = document.createElement('option');
      opt.value = city;
      opt.textContent = city;
      citySelect.appendChild(opt);
    });
    citySelect.value = stats.cities.includes(prevCity) ? prevCity : '';
  }

  async function loadTags() {
    state.tags = await api('/api/tags');
    renderSidebarTags();
  }

  function buildCustomerQueryParams(includePaging = true) {
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.city) params.set('city', state.city);
    if (state.selectedTagId) params.set('tag_id', String(state.selectedTagId));

    const isKanban = state.displayMode === 'kanban' && state.view !== 'archived';
    if (state.view === 'archived') {
      params.set('archived', 'true');
    } else if (!isKanban && ['active', 'vip', 'lead', 'inactive'].includes(state.view)) {
      params.set('status', state.view);
    }

    if (includePaging) {
      params.set('sort', state.sort);
      params.set('limit', String(isKanban ? 200 : state.limit));
      params.set('offset', String(isKanban ? 0 : state.offset));
    }
    return params;
  }

  async function loadCustomers() {
    const params = buildCustomerQueryParams(true);
    const data = await api(`/api/customers?${params.toString()}`);
    state.customers = data.items;
    state.total = data.total;

    updatePageHeader();
    renderCustomers();
    renderPagination();
  }

  // =========================================================================
  // Navigasyon ve Görünüm Yönetimi
  // =========================================================================
  function navigateToView(viewName) {
    state.view = viewName;
    state.selectedTagId = null;
    state.offset = 0;

    // Arşivde Kanban yerine Tablo/Kart göster
    if (viewName === 'archived' && state.displayMode === 'kanban') {
      state.displayMode = 'table';
      updateDisplayToggleUI();
    }

    syncNavActiveState();
    syncSummaryActiveState();
    closeMobileSidebar();

    if (state.view === 'reminders') {
      switchMainSection('reminders');
      loadStats().then(renderReminders);
    } else {
      switchMainSection('customers');
      loadCustomers();
    }
  }

  function updatePageHeader() {
    let title = VIEW_TITLES[state.view] || 'Müşteriler';
    if (state.displayMode === 'kanban' && state.view !== 'archived' && state.view !== 'reminders') {
      title = 'Kanban Müşteri Panosu';
    }
    if (state.selectedTagId) {
      const tag = state.tags.find((t) => t.id === state.selectedTagId);
      if (tag) title = `Etiket: ${tag.name}`;
    }
    $('page-title').textContent = title;

    if (state.view === 'reminders') {
      const count = state.stats ? state.stats.upcoming_reminders.length : 0;
      $('page-subtitle').textContent = `${count} bekleyen hatırlatma`;
    } else {
      $('page-subtitle').textContent = `Toplam ${state.total} kayıt`;
    }
  }

  function renderSidebarTags() {
    const wrap = $('sidebar-tags');
    if (!state.tags.length) {
      wrap.innerHTML =
        '<div style="padding: 6px 10px; font-size: 12.5px; color: var(--text-muted);">Henüz etiket yok</div>';
      return;
    }

    wrap.innerHTML = state.tags
      .map(
        (tag) => `
        <button class="nav-item ${state.selectedTagId === tag.id ? 'active' : ''}" data-tag-id="${tag.id}">
          <span class="nav-item-left">
            <span class="tag-dot" style="background: ${escapeHtml(tag.color)}"></span>
            <span class="nav-item-label">${escapeHtml(tag.name)}</span>
          </span>
          <span class="nav-count">${tag.customer_count ?? 0}</span>
        </button>
      `
      )
      .join('');

    wrap.querySelectorAll('[data-tag-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.tagId);
        state.selectedTagId = state.selectedTagId === id ? null : id;
        state.view = 'all';
        state.offset = 0;
        syncNavActiveState();
        syncSummaryActiveState();
        switchMainSection('customers');
        loadCustomers();
        closeMobileSidebar();
      });
    });
  }

  function syncNavActiveState() {
    document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
      const active = !state.selectedTagId && btn.dataset.view === state.view;
      btn.classList.toggle('active', active);
    });
    renderSidebarTags();
  }

  function syncSummaryActiveState() {
    document.querySelectorAll('#summary-strip .summary-tile').forEach((tile) => {
      const active = !state.selectedTagId && tile.dataset.summaryView === state.view;
      tile.classList.toggle('active', active);
    });
  }

  function switchMainSection(section) {
    const isReminders = section === 'reminders';
    $('customers-toolbar').classList.toggle('hidden', isReminders);
    $('customers-section').classList.toggle('hidden', isReminders);
    $('reminders-section').classList.toggle('hidden', !isReminders);
  }

  function updateDisplayToggleUI() {
    $('view-table-btn').classList.toggle('active', state.displayMode === 'table');
    $('view-cards-btn').classList.toggle('active', state.displayMode === 'cards');
    $('view-kanban-btn').classList.toggle('active', state.displayMode === 'kanban');
  }

  function renderStatusBadge(status) {
    const label = STATUS_LABELS[status] || status;
    return `<span class="status-badge status-${escapeHtml(status)}">${escapeHtml(label)}</span>`;
  }

  function renderTagChips(tags) {
    if (!tags || !tags.length) return '';
    return `<div class="tag-list">${tags
      .map(
        (t) =>
          `<span class="tag-chip"><span class="tag-dot" style="background:${escapeHtml(t.color)}"></span>${escapeHtml(t.name)}</span>`
      )
      .join('')}</div>`;
  }

  // =========================================================================
  // Müşteri Listesi / Kartlar / Kanban Çizimi
  // =========================================================================
  function renderCustomers() {
    const container = $('customers-container');

    if (state.displayMode === 'kanban' && state.view !== 'archived') {
      renderKanbanBoard(container);
      return;
    }

    if (!state.customers.length) {
      const isArchiveEmpty = state.view === 'archived' && !state.q && !state.city && !state.selectedTagId;
      const isFiltered = state.q || state.city || state.selectedTagId || state.view !== 'all';
      const heading = isArchiveEmpty
        ? 'Arşivde müşteri yok'
        : isFiltered
          ? 'Eşleşen müşteri bulunamadı'
          : 'Henüz müşteri kaydı yok';
      const desc = isArchiveEmpty
        ? 'Arşive taşıdığınız müşteriler burada saklanır ve istediğiniz zaman geri yüklenebilir.'
        : isFiltered
          ? 'Arama kriterlerinizi veya filtrelerinizi temizleyerek tekrar deneyebilirsiniz.'
          : 'İlk müşterinizi ekleyerek kayıtlarınızı PostgreSQL üzerinde düzenlemeye başlayın.';
      container.innerHTML = `
        <div class="empty-state">
          <h2>${heading}</h2>
          <p>${desc}</p>
          ${
            state.view !== 'archived'
              ? '<button id="empty-new-customer-btn" class="btn btn-primary">+ Yeni Müşteri Ekle</button>'
              : ''
          }
        </div>
      `;
      const btn = $('empty-new-customer-btn');
      if (btn) btn.addEventListener('click', () => openCustomerModal());
      return;
    }

    if (state.displayMode === 'cards') {
      container.innerHTML = `
        <div class="cards-grid">
          ${state.customers
            .map(
              (c) => `
              <article class="customer-card" data-customer-id="${c.id}">
                <div class="card-head">
                  <div style="display:flex; gap:10px; align-items:center; min-width:0;">
                    <span class="avatar-sm" style="${avatarStyle(c.full_name)}">${escapeHtml(initials(c.full_name))}</span>
                    <div style="min-width:0;">
                      <div class="cell-primary" style="display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(c.full_name)}</div>
                      <div class="cell-sub">${escapeHtml(c.company || 'Bireysel')}</div>
                    </div>
                  </div>
                  ${renderStatusBadge(c.status)}
                </div>

                <div class="card-contact">
                  ${c.phone ? `<div class="tabular">${escapeHtml(c.phone)}</div>` : ''}
                  ${c.email ? `<div>${escapeHtml(c.email)}</div>` : ''}
                  ${c.city ? `<div>${escapeHtml(c.city)}</div>` : ''}
                </div>

                ${renderTagChips(c.tags)}

                <div class="card-footer">
                  <span class="tabular">${c.notes_count || 0} not${c.pending_reminders ? ` • ${c.pending_reminders} hatırlatma` : ''}</span>
                  <span class="tabular">${formatDate(c.updated_at)}</span>
                </div>
              </article>
            `
            )
            .join('')}
        </div>
      `;
    } else {
      container.innerHTML = `
        <div class="surface-panel">
          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Müşteri</th>
                  <th>İletişim</th>
                  <th>Şehir</th>
                  <th>Durum</th>
                  <th>Etiketler</th>
                  <th>Güncelleme</th>
                </tr>
              </thead>
              <tbody>
                ${state.customers
                  .map(
                    (c) => `
                    <tr data-customer-id="${c.id}">
                      <td>
                        <div class="cell-primary">
                          <span class="avatar-sm" style="${avatarStyle(c.full_name)}">${escapeHtml(initials(c.full_name))}</span>
                          <div>
                            <div>${escapeHtml(c.full_name)}</div>
                            <div class="cell-sub">${escapeHtml(c.company || 'Bireysel')}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div class="tabular">${escapeHtml(c.phone || '—')}</div>
                        <div class="cell-sub">${escapeHtml(c.email || '')}</div>
                      </td>
                      <td>${escapeHtml(c.city || '—')}</td>
                      <td>${renderStatusBadge(c.status)}</td>
                      <td>${renderTagChips(c.tags) || '<span style="color:var(--text-muted)">—</span>'}</td>
                      <td class="tabular" style="color:var(--text-secondary); white-space:nowrap;">
                        <div>${formatDate(c.updated_at)}</div>
                        <div class="cell-sub">${c.notes_count || 0} not${c.pending_reminders ? ` • ${c.pending_reminders} hat.` : ''}</div>
                      </td>
                    </tr>
                  `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    container.querySelectorAll('[data-customer-id]').forEach((el) => {
      el.addEventListener('click', () => openCustomerDrawer(Number(el.dataset.customerId)));
    });
  }

  function renderKanbanBoard(container) {
    const grouped = { lead: [], active: [], vip: [], inactive: [] };
    state.customers.forEach((c) => {
      if (grouped[c.status]) grouped[c.status].push(c);
    });

    container.innerHTML = `
      <div id="kanban-board" class="kanban-board">
        ${KANBAN_COLUMNS.map((col) => {
          const items = grouped[col.key] || [];
          return `
            <div class="kanban-column" data-kanban-status="${col.key}" id="kanban-col-${col.key}">
              <div class="kanban-col-header">
                <div class="kanban-col-title">
                  <span class="status-dot" style="background: ${col.dot};"></span>
                  <span>${col.title}</span>
                  <span class="nav-count">${items.length}</span>
                </div>
                <button
                  type="button"
                  class="btn btn-ghost btn-icon"
                  style="width:28px; height:28px;"
                  data-kanban-add="${col.key}"
                  title="${col.title} olarak yeni müşteri ekle"
                  aria-label="${col.title} ekle"
                >
                  <svg class="icon icon-sm" viewBox="0 0 24 24"><line x1="12" x2="12" y1="5" y2="19"/><line x1="5" x2="19" y1="12" y2="12"/></svg>
                </button>
              </div>
              <div class="kanban-col-body">
                ${
                  items.length
                    ? items
                        .map(
                          (c) => `
                        <article class="kanban-card" draggable="true" data-customer-id="${c.id}" data-current-status="${c.status}">
                          <div style="display:flex; gap:9px; align-items:center; min-width:0;">
                            <span class="avatar-sm" style="width:28px; height:28px; font-size:11px; ${avatarStyle(c.full_name)}">${escapeHtml(initials(c.full_name))}</span>
                            <div style="min-width:0;">
                              <div style="font-weight:600; font-size:13.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(c.full_name)}</div>
                              <div class="cell-sub" style="font-size:12px;">${escapeHtml(c.company || 'Bireysel')}</div>
                            </div>
                          </div>
                          ${
                            c.phone || c.city
                              ? `<div style="font-size:12px; color:var(--text-secondary); display:flex; justify-content:space-between; gap:8px;">
                                   <span class="tabular">${escapeHtml(c.phone || '')}</span>
                                   <span>${escapeHtml(c.city || '')}</span>
                                 </div>`
                              : ''
                          }
                          ${renderTagChips(c.tags)}
                          <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:var(--text-muted); padding-top:4px; border-top:1px solid var(--border-hairline);">
                            <span class="tabular">${c.notes_count || 0} not${c.pending_reminders ? ` • ${c.pending_reminders} hat.` : ''}</span>
                            <span class="tabular">${formatDate(c.updated_at)}</span>
                          </div>
                        </article>
                      `
                        )
                        .join('')
                    : '<div class="kanban-empty">Buraya müşteri sürükleyin</div>'
                }
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    // Hızlı "+" butonları
    container.querySelectorAll('[data-kanban-add]').forEach((btn) => {
      btn.addEventListener('click', () => openCustomerModal(null, btn.dataset.kanbanAdd));
    });

    // Kart tıklama ve sürükleme olayları
    container.querySelectorAll('.kanban-card').forEach((card) => {
      card.addEventListener('click', () => openCustomerDrawer(Number(card.dataset.customerId)));

      card.addEventListener('dragstart', (e) => {
        state.dragCustomerId = Number(card.dataset.customerId);
        card.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(state.dragCustomerId));
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        state.dragCustomerId = null;
        container.querySelectorAll('.kanban-column.drag-over').forEach((c) => c.classList.remove('drag-over'));
      });
    });

    // Sütun bırakma alanları
    container.querySelectorAll('.kanban-column').forEach((col) => {
      col.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        col.classList.add('drag-over');
      });

      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) {
          col.classList.remove('drag-over');
        }
      });

      col.addEventListener('drop', async (e) => {
        e.preventDefault();
        col.classList.remove('drag-over');
        const targetStatus = col.dataset.kanbanStatus;
        const cid = state.dragCustomerId || Number(e.dataTransfer.getData('text/plain'));
        if (!cid || !targetStatus) return;

        const cust = state.customers.find((x) => x.id === cid);
        if (!cust || cust.status === targetStatus) return;

        const oldStatus = cust.status;
        cust.status = targetStatus;
        renderKanbanBoard(container);

        try {
          await api(`/api/customers/${cid}`, { method: 'PUT', body: { status: targetStatus } });
          toast(`${cust.full_name} → ${STATUS_LABELS[targetStatus]} olarak taşındı.`);
          await loadStats();
        } catch (err) {
          cust.status = oldStatus;
          renderKanbanBoard(container);
          toast(err.message, true);
        }
      });
    });
  }

  function renderPagination() {
    const bar = $('pagination-bar');
    if (state.displayMode === 'kanban' || state.total <= state.limit) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    const start = state.offset + 1;
    const end = Math.min(state.offset + state.limit, state.total);
    $('pagination-info').textContent = `${start}–${end} / ${state.total} kayıt gösteriliyor`;
    $('prev-page-btn').disabled = state.offset === 0;
    $('next-page-btn').disabled = state.offset + state.limit >= state.total;
  }

  function renderReminders() {
    updatePageHeader();
    const container = $('reminders-container');
    const items = (state.stats && state.stats.upcoming_reminders) || [];

    if (!items.length) {
      container.innerHTML = `
        <div class="empty-state">
          <h2>Bekleyen hatırlatma yok</h2>
          <p>Bir müşteri profiline not veya görev eklerken hatırlatma tarihi seçtiğinizde burada listelenir.</p>
        </div>
      `;
      return;
    }

    const now = Date.now();
    container.innerHTML = items
      .map((r) => {
        const isOverdue = new Date(r.remind_at).getTime() < now;
        return `
          <div class="reminder-item ${isOverdue ? 'overdue' : ''}">
            <div style="min-width:0; flex:1;">
              <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                <strong>${escapeHtml(r.customer_name)}</strong>
                ${r.customer_company ? `<span style="color:var(--text-secondary); font-size:12.5px;">(${escapeHtml(r.customer_company)})</span>` : ''}
                <span class="tag-chip">${escapeHtml(NOTE_TYPE_LABELS[r.note_type] || r.note_type)}</span>
                <span class="tabular" style="font-size:12px; font-weight:600; color:${isOverdue ? 'var(--danger)' : 'var(--accent-text)'};">
                  ${isOverdue ? 'Gecikmiş • ' : ''}${formatDateTime(r.remind_at)}
                </span>
              </div>
              <div class="note-content">${escapeHtml(r.content)}</div>
            </div>
            <div style="display:flex; gap:6px; flex-shrink:0;">
              <button class="btn btn-secondary btn-sm" data-open-customer="${r.customer_id}">Profil</button>
              <button class="btn btn-primary btn-sm" data-complete-note="${r.id}">Tamamlandı</button>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('[data-open-customer]').forEach((btn) => {
      btn.addEventListener('click', () => openCustomerDrawer(Number(btn.dataset.openCustomer)));
    });

    container.querySelectorAll('[data-complete-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/notes/${btn.dataset.completeNote}`, {
            method: 'PATCH',
            body: { is_done: true },
          });
          toast('Hatırlatma tamamlandı olarak işaretlendi.');
          await loadStats();
          renderReminders();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  // =========================================================================
  // Müşteri Detay Çekmecesi
  // =========================================================================
  async function openCustomerDrawer(customerId) {
    try {
      const customer = await api(`/api/customers/${customerId}`);
      state.activeCustomer = customer;
      renderDrawer(customer);
      $('customer-drawer').classList.remove('hidden');
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderDrawer(c) {
    $('drawer-customer-name').textContent = c.full_name;
    $('drawer-customer-sub').textContent = [c.company, c.city].filter(Boolean).join(' • ') || 'Bireysel Müşteri';
    $('drawer-edit-btn').classList.toggle('hidden', Boolean(c.deleted_at));

    const waNumber = normalizePhoneForWhatsApp(c.phone);
    const customEntries = Object.entries(c.custom_fields || {});

    const body = $('drawer-body');
    body.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${
            c.deleted_at
              ? '<span class="status-badge status-inactive">Arşivde</span>'
              : `<select id="drawer-status-select" class="select" style="width:auto; padding:5px 10px; font-size:12.5px; font-weight:600;" aria-label="Müşteri durumu">
                   <option value="lead" ${c.status === 'lead' ? 'selected' : ''}>Potansiyel (Lead)</option>
                   <option value="active" ${c.status === 'active' ? 'selected' : ''}>Aktif</option>
                   <option value="vip" ${c.status === 'vip' ? 'selected' : ''}>VIP</option>
                   <option value="inactive" ${c.status === 'inactive' ? 'selected' : ''}>Pasif</option>
                 </select>`
          }
        </div>
        ${renderTagChips(c.tags)}
      </div>

      <div class="quick-actions-row">
        ${c.phone ? `<a class="btn btn-secondary btn-sm" href="tel:${escapeHtml(c.phone)}">Ara</a>` : ''}
        ${waNumber ? `<a class="btn btn-secondary btn-sm" href="https://wa.me/${escapeHtml(waNumber)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        ${c.email ? `<a class="btn btn-secondary btn-sm" href="mailto:${escapeHtml(c.email)}">E-posta</a>` : ''}
        ${
          c.deleted_at
            ? `<button id="drawer-restore-btn" class="btn btn-primary btn-sm">Arşivden Geri Yükle</button>
               <button id="drawer-hard-delete-btn" class="btn btn-danger-soft btn-sm">Kalıcı Sil</button>`
            : `<button id="drawer-archive-btn" class="btn btn-danger-soft btn-sm">Arşive Taşı</button>`
        }
      </div>

      <div>
        <h3 class="drawer-section-title">İletişim ve Temel Bilgiler</h3>
        <div class="info-grid">
          <div>
            <div class="info-item-label">Telefon</div>
            <div class="info-item-value tabular">${escapeHtml(c.phone || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">E-posta</div>
            <div class="info-item-value">${escapeHtml(c.email || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">Şirket</div>
            <div class="info-item-value">${escapeHtml(c.company || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">Şehir</div>
            <div class="info-item-value">${escapeHtml(c.city || '—')}</div>
          </div>
          <div class="info-item-full">
            <div class="info-item-label">Adres</div>
            <div class="info-item-value">${escapeHtml(c.address || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">Kayıt Tarihi</div>
            <div class="info-item-value tabular">${formatDateTime(c.created_at)}</div>
          </div>
          <div>
            <div class="info-item-label">Son Güncelleme</div>
            <div class="info-item-value tabular">${formatDateTime(c.updated_at)}</div>
          </div>
        </div>
      </div>

      ${
        customEntries.length
          ? `
        <div>
          <h3 class="drawer-section-title">Özel Alanlar</h3>
          <div class="info-grid">
            ${customEntries
              .map(
                ([k, v]) => `
                <div>
                  <div class="info-item-label">${escapeHtml(k)}</div>
                  <div class="info-item-value">${escapeHtml(v)}</div>
                </div>
              `
              )
              .join('')}
          </div>
        </div>
      `
          : ''
      }

      <div>
        <h3 class="drawer-section-title">Görüşme Notları ve Hatırlatmalar (${c.notes.length})</h3>
        <form id="add-note-form" class="note-form" style="margin-bottom: 14px;">
          <textarea id="note-content-input" class="textarea" rows="2" placeholder="Görüşme notu, talep veya yapılacak görev yazın..." required></textarea>
          <div class="note-form-row">
            <select id="note-type-select" class="select" style="width: auto; flex: 1;">
              <option value="note">Not</option>
              <option value="call">Telefon Görüşmesi</option>
              <option value="meeting">Toplantı</option>
              <option value="email">E-posta</option>
              <option value="task">Görev</option>
            </select>
            <input id="note-remind-input" type="datetime-local" class="input" style="width: auto; flex: 1.2;" title="İsteğe bağlı hatırlatma zamanı" />
            <button type="submit" id="note-submit-btn" class="btn btn-primary btn-sm">Not Ekle</button>
          </div>
        </form>

        <div id="drawer-notes-list" style="display:flex; flex-direction:column; gap:10px;">
          ${
            c.notes.length
              ? c.notes
                  .map(
                    (n) => `
                  <div class="note-card ${n.is_done ? 'done' : ''}">
                    <div class="note-meta">
                      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span class="tag-chip">${escapeHtml(NOTE_TYPE_LABELS[n.note_type] || n.note_type)}</span>
                        <span>${escapeHtml(n.author_name)}</span>
                        <span class="tabular">• ${formatDateTime(n.created_at)}</span>
                      </div>
                      <div style="display:flex; gap:4px;">
                        ${
                          n.remind_at || n.note_type === 'task'
                            ? `<button class="btn btn-ghost btn-sm" data-toggle-note="${n.id}" data-done="${n.is_done ? '1' : '0'}">${
                                n.is_done ? 'Geri Al' : 'Tamamla'
                              }</button>`
                            : ''
                        }
                        <button class="btn btn-ghost btn-sm" style="color:var(--danger);" data-delete-note="${n.id}">Sil</button>
                      </div>
                    </div>
                    <div class="note-content">${escapeHtml(n.content)}</div>
                    ${
                      n.remind_at
                        ? `<div class="tabular" style="font-size:12px; color:${n.is_done ? 'var(--text-muted)' : 'var(--accent-text)'}; font-weight:600;">Hatırlatma: ${formatDateTime(n.remind_at)}${n.is_done ? ' (Tamamlandı)' : ''}</div>`
                        : ''
                    }
                  </div>
                `
                  )
                  .join('')
              : '<div style="font-size:13px; color:var(--text-muted); padding: 8px 0;">Henüz not eklenmemiş.</div>'
          }
        </div>
      </div>
    `;

    // Hızlı durum değiştirme
    const statusSel = $('drawer-status-select');
    if (statusSel) {
      statusSel.addEventListener('change', async (e) => {
        const nextStatus = e.target.value;
        try {
          const updated = await api(`/api/customers/${c.id}`, {
            method: 'PUT',
            body: { status: nextStatus },
          });
          state.activeCustomer = updated;
          toast(`Durum "${STATUS_LABELS[nextStatus]}" olarak güncellendi.`);
          await refreshAll();
        } catch (err) {
          toast(err.message, true);
          e.target.value = c.status;
        }
      });
    }

    const archiveBtn = $('drawer-archive-btn');
    if (archiveBtn) {
      archiveBtn.addEventListener('click', async () => {
        if (!confirm(`"${c.full_name}" kaydını arşive taşımak istiyor musunuz?`)) return;
        try {
          await api(`/api/customers/${c.id}`, { method: 'DELETE' });
          toast('Müşteri arşive taşındı.');
          closeDrawer();
          await refreshAll();
        } catch (err) {
          toast(err.message, true);
        }
      });
    }

    const restoreBtn = $('drawer-restore-btn');
    if (restoreBtn) {
      restoreBtn.addEventListener('click', async () => {
        try {
          const restored = await api(`/api/customers/${c.id}/restore`, { method: 'POST' });
          state.activeCustomer = restored;
          renderDrawer(restored);
          toast('Müşteri arşivden geri yüklendi.');
          await refreshAll();
        } catch (err) {
          toast(err.message, true);
        }
      });
    }

    const hardDeleteBtn = $('drawer-hard-delete-btn');
    if (hardDeleteBtn) {
      hardDeleteBtn.addEventListener('click', async () => {
        if (!confirm(`"${c.full_name}" kaydı kalıcı olarak silinecek. Bu işlem geri alınamaz!`)) return;
        try {
          await api(`/api/customers/${c.id}?permanent=true`, { method: 'DELETE' });
          toast('Müşteri kalıcı olarak silindi.');
          closeDrawer();
          await refreshAll();
        } catch (err) {
          toast(err.message, true);
        }
      });
    }

    $('add-note-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const content = $('note-content-input').value.trim();
      if (!content) return;
      const remindVal = $('note-remind-input').value;
      const remind_at = remindVal ? new Date(remindVal).toISOString() : null;

      try {
        await api(`/api/customers/${c.id}/notes`, {
          method: 'POST',
          body: {
            note_type: $('note-type-select').value,
            content,
            remind_at,
          },
        });
        toast('Not kaydedildi.');
        const updated = await api(`/api/customers/${c.id}`);
        state.activeCustomer = updated;
        renderDrawer(updated);
        await refreshAll();
      } catch (err) {
        toast(err.message, true);
      }
    });

    body.querySelectorAll('[data-toggle-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const isDone = btn.dataset.done === '1';
        try {
          await api(`/api/notes/${btn.dataset.toggleNote}`, {
            method: 'PATCH',
            body: { is_done: !isDone },
          });
          const updated = await api(`/api/customers/${c.id}`);
          state.activeCustomer = updated;
          renderDrawer(updated);
          await refreshAll();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });

    body.querySelectorAll('[data-delete-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/notes/${btn.dataset.deleteNote}`, { method: 'DELETE' });
          toast('Not silindi.');
          const updated = await api(`/api/customers/${c.id}`);
          state.activeCustomer = updated;
          renderDrawer(updated);
          await refreshAll();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  function closeDrawer() {
    $('customer-drawer').classList.add('hidden');
    state.activeCustomer = null;
  }

  // =========================================================================
  // Müşteri Ekle / Düzenle Modalı
  // =========================================================================
  function openCustomerModal(customer = null, defaultStatus = null) {
    $('customer-modal-title').textContent = customer ? 'Müşteriyi Düzenle' : 'Yeni Müşteri';
    $('cf-id').value = customer ? customer.id : '';
    $('cf-full-name').value = customer ? customer.full_name : '';
    $('cf-company').value = customer ? customer.company : '';
    $('cf-phone').value = customer ? customer.phone : '';
    $('cf-email').value = customer ? customer.email : '';
    $('cf-city').value = customer ? customer.city : '';
    $('cf-status').value = customer ? customer.status : defaultStatus || 'active';
    $('cf-address').value = customer ? customer.address : '';

    state.selectedFormTagIds = new Set((customer?.tags || []).map((t) => t.id));
    renderFormTagSelector();

    const cfList = $('custom-fields-list');
    cfList.innerHTML = '';
    const entries = Object.entries(customer?.custom_fields || {});
    if (entries.length) {
      entries.forEach(([k, v]) => addCustomFieldRow(k, v));
    } else {
      addCustomFieldRow('', '');
    }

    $('customer-modal').classList.remove('hidden');
    setTimeout(() => $('cf-full-name').focus(), 40);
  }

  function renderFormTagSelector() {
    const wrap = $('cf-tags-selector');
    if (!state.tags.length) {
      wrap.innerHTML =
        '<span style="font-size:12.5px; color:var(--text-muted);">Önce sol menüden etiket oluşturabilirsiniz.</span>';
      return;
    }

    wrap.innerHTML = state.tags
      .map((t) => {
        const selected = state.selectedFormTagIds.has(t.id);
        return `
          <button type="button" class="tag-option ${selected ? 'selected' : ''}" data-form-tag="${t.id}">
            <span class="tag-dot" style="background:${escapeHtml(t.color)}"></span>
            <span>${escapeHtml(t.name)}</span>
          </button>
        `;
      })
      .join('');

    wrap.querySelectorAll('[data-form-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.formTag);
        if (state.selectedFormTagIds.has(id)) state.selectedFormTagIds.delete(id);
        else state.selectedFormTagIds.add(id);
        btn.classList.toggle('selected');
      });
    });
  }

  function addCustomFieldRow(key = '', value = '') {
    const row = document.createElement('div');
    row.className = 'custom-field-row';
    row.innerHTML = `
      <input type="text" class="input cf-key" placeholder="Alan adı (ör. Vergi No)" value="${escapeHtml(key)}" />
      <input type="text" class="input cf-val" placeholder="Değer" value="${escapeHtml(value)}" />
      <button type="button" class="btn btn-ghost btn-icon" title="Alanı kaldır" aria-label="Alanı kaldır">
        <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;
    row.querySelector('button').addEventListener('click', () => row.remove());
    $('custom-fields-list').appendChild(row);
  }

  function collectCustomFields() {
    const result = {};
    $('custom-fields-list')
      .querySelectorAll('.custom-field-row')
      .forEach((row) => {
        const k = row.querySelector('.cf-key').value.trim();
        const v = row.querySelector('.cf-val').value.trim();
        if (k && v) result[k] = v;
      });
    return result;
  }

  // =========================================================================
  // Etiket Yönetimi Modalı
  // =========================================================================
  function openTagModal() {
    renderTagManageList();
    $('tag-modal').classList.remove('hidden');
    setTimeout(() => $('tag-name-input').focus(), 40);
  }

  function renderTagManageList() {
    const wrap = $('tag-manage-list');
    if (!state.tags.length) {
      wrap.innerHTML = '<div style="font-size:13px; color:var(--text-muted);">Henüz kayıtlı etiket yok.</div>';
      return;
    }

    wrap.innerHTML = state.tags
      .map(
        (t) => `
        <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 10px; border:1px solid var(--border-hairline); border-radius:8px;">
          <span style="display:flex; align-items:center; gap:8px; font-weight:500;">
            <span class="tag-dot" style="background:${escapeHtml(t.color)}"></span>
            ${escapeHtml(t.name)}
            <span style="font-size:12px; color:var(--text-muted);">(${t.customer_count ?? 0})</span>
          </span>
          <button class="btn btn-ghost btn-sm" style="color:var(--danger);" data-remove-tag="${t.id}">Sil</button>
        </div>
      `
      )
      .join('');

    wrap.querySelectorAll('[data-remove-tag]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api(`/api/tags/${btn.dataset.removeTag}`, { method: 'DELETE' });
          if (state.selectedTagId === Number(btn.dataset.removeTag)) {
            state.selectedTagId = null;
          }
          toast('Etiket silindi.');
          await loadTags();
          renderTagManageList();
          await loadCustomers();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  // =========================================================================
  // Ayarlar & Kullanıcı Yönetimi Modalı
  // =========================================================================
  async function openSettingsModal() {
    const isAdmin = state.user && state.user.role === 'admin';
    $('admin-users-section').classList.toggle('hidden', !isAdmin);
    $('settings-modal').classList.remove('hidden');
    if (isAdmin) await loadUsersList();
  }

  async function loadUsersList() {
    try {
      const users = await api('/api/users');
      const wrap = $('users-list');
      wrap.innerHTML = users
        .map(
          (u) => `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 12px; border:1px solid var(--border-hairline); border-radius:8px;">
            <div>
              <div style="font-weight:600; font-size:13.5px;">${escapeHtml(u.full_name)} <span class="tag-chip">${u.role === 'admin' ? 'Admin' : 'Personel'}</span></div>
              <div style="font-size:12px; color:var(--text-secondary);">${escapeHtml(u.email)}</div>
            </div>
            ${
              u.id !== state.user.id
                ? `<button class="btn btn-ghost btn-sm" style="color:var(--danger);" data-delete-user="${u.id}">Sil</button>`
                : '<span style="font-size:12px; color:var(--text-muted);">Siz</span>'
            }
          </div>
        `
        )
        .join('');

      wrap.querySelectorAll('[data-delete-user]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('Bu kullanıcıyı silmek istiyor musunuz?')) return;
          try {
            await api(`/api/users/${btn.dataset.deleteUser}`, { method: 'DELETE' });
            toast('Kullanıcı silindi.');
            await loadUsersList();
          } catch (err) {
            toast(err.message, true);
          }
        });
      });
    } catch (err) {
      toast(err.message, true);
    }
  }

  function closeAllOverlays() {
    $('customer-drawer').classList.add('hidden');
    $('customer-modal').classList.add('hidden');
    $('tag-modal').classList.add('hidden');
    $('settings-modal').classList.add('hidden');
    closeMobileSidebar();
  }

  function closeMobileSidebar() {
    $('sidebar').classList.remove('open');
    $('sidebar-backdrop').classList.remove('open');
  }

  // =========================================================================
  // Olay Dinleyicileri
  // =========================================================================
  $('theme-toggle-btn').addEventListener('click', toggleTheme);
  $('auth-theme-toggle-btn').addEventListener('click', toggleTheme);

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = $('login-error');
    errEl.classList.add('hidden');
    const btn = $('login-submit-btn');
    btn.disabled = true;
    btn.textContent = 'Giriş yapılıyor...';

    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: {
          email: $('login-email').value.trim(),
          password: $('login-password').value,
        },
      });
      $('login-password').value = '';
      showAppShell(data.user);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Giriş Yap';
    }
  });

  $('logout-btn').addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      showAuthScreen();
      toast('Güvenli çıkış yapıldı.');
    }
  });

  document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => navigateToView(btn.dataset.view));
  });

  document.querySelectorAll('#summary-strip .summary-tile').forEach((tile) => {
    tile.addEventListener('click', () => navigateToView(tile.dataset.summaryView));
  });

  $('open-sidebar-btn').addEventListener('click', () => {
    $('sidebar').classList.add('open');
    $('sidebar-backdrop').classList.add('open');
  });
  $('close-sidebar-btn').addEventListener('click', closeMobileSidebar);
  $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  let searchTimer = null;
  $('search-input').addEventListener('input', (e) => {
    state.q = e.target.value;
    state.offset = 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadCustomers(), 220);
  });

  $('city-filter').addEventListener('change', (e) => {
    state.city = e.target.value;
    state.offset = 0;
    loadCustomers();
  });

  $('sort-select').addEventListener('change', (e) => {
    state.sort = e.target.value;
    state.offset = 0;
    loadCustomers();
  });

  function setDisplayMode(mode) {
    state.displayMode = mode;
    try {
      localStorage.setItem('crm_display_mode', mode);
    } catch {}
    if (mode === 'kanban' && state.view === 'archived') {
      state.view = 'all';
      syncNavActiveState();
      syncSummaryActiveState();
    }
    updateDisplayToggleUI();
    loadCustomers();
  }

  $('view-table-btn').addEventListener('click', () => setDisplayMode('table'));
  $('view-cards-btn').addEventListener('click', () => setDisplayMode('cards'));
  $('view-kanban-btn').addEventListener('click', () => setDisplayMode('kanban'));

  $('prev-page-btn').addEventListener('click', () => {
    state.offset = Math.max(0, state.offset - state.limit);
    loadCustomers();
  });
  $('next-page-btn').addEventListener('click', () => {
    if (state.offset + state.limit < state.total) {
      state.offset += state.limit;
      loadCustomers();
    }
  });

  $('new-customer-btn').addEventListener('click', () => openCustomerModal());
  $('drawer-edit-btn').addEventListener('click', () => {
    if (state.activeCustomer) openCustomerModal(state.activeCustomer);
  });
  $('close-customer-modal-btn').addEventListener('click', () => $('customer-modal').classList.add('hidden'));
  $('cancel-customer-modal-btn').addEventListener('click', () => $('customer-modal').classList.add('hidden'));
  $('add-custom-field-btn').addEventListener('click', () => addCustomFieldRow('', ''));

  $('customer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('cf-id').value;
    const payload = {
      full_name: $('cf-full-name').value.trim(),
      company: $('cf-company').value.trim(),
      phone: $('cf-phone').value.trim(),
      email: $('cf-email').value.trim(),
      city: $('cf-city').value.trim(),
      status: $('cf-status').value,
      address: $('cf-address').value.trim(),
      tag_ids: Array.from(state.selectedFormTagIds),
      custom_fields: collectCustomFields(),
    };

    if (!payload.full_name) {
      toast('Ad Soyad alanı zorunludur.', true);
      return;
    }

    const saveBtn = $('save-customer-btn');
    saveBtn.disabled = true;
    try {
      let saved;
      if (id) {
        saved = await api(`/api/customers/${id}`, { method: 'PUT', body: payload });
        toast('Müşteri bilgileri güncellendi.');
      } else {
        saved = await api('/api/customers', { method: 'POST', body: payload });
        toast('Yeni müşteri kaydedildi.');
      }
      $('customer-modal').classList.add('hidden');
      if (state.activeCustomer && saved && state.activeCustomer.id === saved.id) {
        state.activeCustomer = saved;
        renderDrawer(saved);
      }
      await refreshAll();
    } catch (err) {
      toast(err.message, true);
    } finally {
      saveBtn.disabled = false;
    }
  });

  $('drawer-close-btn').addEventListener('click', closeDrawer);
  $('customer-drawer').addEventListener('click', (e) => {
    if (e.target === $('customer-drawer')) closeDrawer();
  });

  $('open-tag-modal-btn').addEventListener('click', () => {
    closeMobileSidebar();
    openTagModal();
  });
  $('close-tag-modal-btn').addEventListener('click', () => $('tag-modal').classList.add('hidden'));
  $('tag-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('tag-name-input').value.trim();
    const color = $('tag-color-input').value;
    if (!name) return;
    try {
      await api('/api/tags', { method: 'POST', body: { name, color } });
      $('tag-name-input').value = '';
      toast('Etiket eklendi.');
      await loadTags();
      renderTagManageList();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $('open-settings-btn').addEventListener('click', () => {
    closeMobileSidebar();
    openSettingsModal();
  });
  $('close-settings-modal-btn').addEventListener('click', () => $('settings-modal').classList.add('hidden'));

  $('password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: {
          current_password: $('pw-current').value,
          new_password: $('pw-new').value,
        },
      });
      $('pw-current').value = '';
      $('pw-new').value = '';
      toast('Şifreniz başarıyla güncellendi.');
    } catch (err) {
      toast(err.message, true);
    }
  });

  $('add-user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/users', {
        method: 'POST',
        body: {
          full_name: $('new-user-name').value.trim(),
          email: $('new-user-email').value.trim(),
          password: $('new-user-password').value,
          role: $('new-user-role').value,
        },
      });
      $('new-user-name').value = '';
      $('new-user-email').value = '';
      $('new-user-password').value = '';
      toast('Yeni kullanıcı eklendi.');
      await loadUsersList();
    } catch (err) {
      toast(err.message, true);
    }
  });

  function triggerCsvExport() {
    const params = buildCustomerQueryParams(false);
    window.location.href = `/api/customers/export/csv?${params.toString()}`;
  }

  $('csv-export-btn').addEventListener('click', triggerCsvExport);
  $('mobile-csv-export-btn').addEventListener('click', () => {
    closeMobileSidebar();
    triggerCsvExport();
  });

  $('csv-import-btn').addEventListener('click', () => $('csv-import-input').click());
  $('mobile-csv-import-btn').addEventListener('click', () => {
    closeMobileSidebar();
    $('csv-import-input').click();
  });
  $('csv-import-input').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api('/api/customers/import/csv', { method: 'POST', body: fd });
      toast(res.message || 'CSV içe aktarma tamamlandı.');
      await refreshAll();
    } catch (err) {
      toast(err.message, true);
    } finally {
      e.target.value = '';
    }
  });

  // Klavye kısayolları: / veya Ctrl/Cmd+K arama, ESC kapatma
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllOverlays();
      return;
    }
    if (!state.user) return;
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);

    if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      if (state.view === 'reminders') navigateToView('all');
      $('search-input').focus();
    }
  });

  bootstrap();
})();
