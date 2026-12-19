/* ==========================================================================
   Harbor — İstemci Uygulaması (Ana Sayfa + Müşteriler + Ham Madde Stok)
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

  const STOCK_STATUS_LABELS = {
    ok: 'Yeterli',
    low: 'Kritik',
    out: 'Tükendi',
  };

  const MOVEMENT_LABELS = {
    in: 'Stok Giriş',
    out: 'Stok Çıkış',
    adjust: 'Sayım Düzeltme',
  };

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
    module: 'home', // home | customers | inventory
    // Müşteriler durumu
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
    // Ham Madde Stok durumu
    invQ: '',
    invCategoryId: null,
    invStockState: '',
    invSort: 'updated_desc',
    invDisplayMode:
      localStorage.getItem('harbor_inv_mode') || (window.innerWidth < 768 ? 'cards' : 'table'),
    materials: [],
    materialCategories: [],
    invExpandedCatIds: new Set(),
    invExpandedInitialized: false,
    invSummary: null,
    activeMaterial: null,
    // Satış Ürünleri durumu
    prodQ: '',
    prodCategoryId: null,
    prodStockState: '',
    prodSort: 'updated_desc',
    prodDisplayMode:
      localStorage.getItem('harbor_prod_mode') || (window.innerWidth < 768 ? 'cards' : 'table'),
    products: [],
    productCategories: [],
    prodExpandedCatIds: new Set(),
    prodExpandedInitialized: false,
    prodSummary: null,
    activeProduct: null,
    allMaterialsCache: [],
    // Ana Sayfa özeti
    overview: null,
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

  function formatNumber(n, maxFrac = 2) {
    return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: maxFrac }).format(Number(n || 0));
  }

  function formatCurrency(n) {
    return '₺' + new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(Number(n || 0));
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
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
  // Tema Yönetimi
  // =========================================================================
  function applyTheme(theme) {
    state.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.theme);
    try {
      localStorage.setItem('crm_theme', state.theme);
    } catch {}
    syncThemeButtons();
    if (state.user && state.module === 'customers' && state.view !== 'reminders') {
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
  // Oturum & Modül Yönlendirme (Ana Sayfa / Müşteriler / Ham Madde Stok)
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

    const todayText = new Intl.DateTimeFormat('tr-TR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
    $('home-greeting').textContent = `Hoş geldiniz, ${user.full_name}`;
    $('home-date').textContent = todayText.charAt(0).toUpperCase() + todayText.slice(1);

    updateDisplayToggleUI();
    updateInvDisplayToggleUI();
    switchModule('home');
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

  async function switchModule(mod) {
    state.module = mod;
    closeMobileSidebar();
    closeAllDrawers();

    // Sol menü aktif modül
    document.querySelectorAll('#module-nav .module-nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.module === mod);
    });

    // Alt menüler
    $('sidebar-home-sub').classList.toggle('hidden', mod !== 'home');
    $('sidebar-customers-sub').classList.toggle('hidden', mod !== 'customers');
    $('sidebar-inventory-sub').classList.toggle('hidden', mod !== 'inventory');
    $('sidebar-products-sub').classList.toggle('hidden', mod !== 'products');
    $('sidebar-soap-sub').classList.toggle('hidden', mod !== 'soap');

    // Mobil CSV blokları
    $('mobile-customers-csv').classList.toggle('hidden', mod !== 'customers');
    $('mobile-inventory-csv').classList.toggle('hidden', mod !== 'inventory');
    $('mobile-products-csv').classList.toggle('hidden', mod !== 'products');

    // Üst bar aksiyon butonları
    $('csv-import-btn').classList.toggle('hidden', mod !== 'customers');
    $('csv-export-btn').classList.toggle('hidden', mod !== 'customers');
    $('new-customer-btn').classList.toggle('hidden', mod !== 'customers');
    $('inv-export-btn').classList.toggle('hidden', mod !== 'inventory');
    $('new-material-btn').classList.toggle('hidden', mod !== 'inventory');
    $('prod-export-btn').classList.toggle('hidden', mod !== 'products');
    $('new-product-btn').classList.toggle('hidden', mod !== 'products');

    // Ana görünüm bölümleri
    $('home-view').classList.toggle('hidden', mod !== 'home');
    $('customers-module-view').classList.toggle('hidden', mod !== 'customers');
    $('inventory-module-view').classList.toggle('hidden', mod !== 'inventory');
    $('products-module-view').classList.toggle('hidden', mod !== 'products');
    $('soap-module-view').classList.toggle('hidden', mod !== 'soap');

    if (mod === 'home') {
      $('page-title').textContent = 'Ana Sayfa';
      $('page-subtitle').textContent = 'Harbor Operasyon Özeti';
      await loadOverview();
    } else if (mod === 'customers') {
      await refreshCustomersModule();
    } else if (mod === 'inventory') {
      await loadMaterials();
    } else if (mod === 'products') {
      updateProdDisplayToggleUI();
      await loadProducts();
    } else if (mod === 'soap') {
      $('page-title').textContent = 'Sabun Üretimi & Hesaplayıcı';
      $('page-subtitle').textContent = 'Hammadde, Kostik (NaOH/KOH) ve Çıkan Sabun Miktarı';
      await initSoapModule();
    }
  }

  // =========================================================================
  // ANA SAYFA (Overview)
  // =========================================================================
  async function loadOverview() {
    try {
      const ov = await api('/api/overview');
      state.overview = ov;

      const cc = ov.customers.counts;
      const ic = ov.inventory.counts;
      const sc = (ov.soap && ov.soap.counts) || { total_batches: 0, total_bars: 0, total_cured_kg: 0 };
      const pc = (ov.products && ov.products.counts) || {
        total_products: 0,
        total_stock_units: 0,
        total_sale_value: 0,
      };

      $('mod-count-customers').textContent = cc.total;
      $('mod-count-inventory').textContent = ic.total_materials;
      $('mod-count-products').textContent = pc.total_products;
      $('mod-count-soap').textContent = sc.total_batches;

      $('home-cust-total').textContent = cc.total;
      $('home-cust-active-vip').textContent = (cc.active_count || 0) + (cc.vip_count || 0);
      $('home-cust-reminders').textContent = ov.customers.upcoming_reminders.length;

      $('home-inv-total').textContent = ic.total_materials;
      $('home-inv-critical').textContent = ic.critical_total;
      $('home-inv-value').textContent = formatCurrency(ic.total_value);

      $('home-prod-total').textContent = pc.total_products;
      $('home-prod-units').textContent = formatNumber(pc.total_stock_units, 0);
      $('home-prod-value').textContent = formatCurrency(pc.total_sale_value);

      $('home-soap-batches').textContent = sc.total_batches;
      $('home-soap-bars').textContent = formatNumber(sc.total_bars, 0);
      $('home-soap-kg').textContent = `${formatNumber(sc.total_cured_kg, 2)} kg`;

      renderHomeFeeds(ov);
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderHomeFeeds(ov) {
    const invFeed = $('home-inventory-feed');
    const lowItems = ov.inventory.low_stock_items || [];
    const movements = ov.inventory.recent_movements || [];

    if (!lowItems.length && !movements.length) {
      invFeed.innerHTML =
        '<div class="feed-empty">Henüz ham madde kaydı yok. "Yeni Ham Madde" ile ilk stoğunuzu ekleyin.</div>';
    } else {
      const parts = [];
      lowItems.forEach((m) => {
        parts.push(`
          <div class="feed-row" data-home-material="${m.id}">
            <div style="min-width:0;">
              <div style="font-weight:600; font-size:13.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(m.name)}</div>
              <div class="cell-sub tabular">${formatNumber(m.quantity, 3)} ${escapeHtml(m.unit)} / Kritik: ${formatNumber(m.min_stock, 3)} ${escapeHtml(m.unit)}</div>
            </div>
            <span class="status-badge stock-badge-${m.stock_status}">${STOCK_STATUS_LABELS[m.stock_status]}</span>
          </div>
        `);
      });

      if (!lowItems.length) {
        movements.slice(0, 5).forEach((mv) => {
          const sign = mv.movement_type === 'in' ? '+' : mv.movement_type === 'out' ? '-' : '=';
          parts.push(`
            <div class="feed-row" data-home-material="${mv.material_id}">
              <div style="min-width:0;">
                <div style="font-weight:600; font-size:13.5px;">${escapeHtml(mv.material_name)}</div>
                <div class="cell-sub">${escapeHtml(mv.note || MOVEMENT_LABELS[mv.movement_type])} • ${formatDateTime(mv.created_at)}</div>
              </div>
              <span class="tag-chip movement-pill-${mv.movement_type} tabular">${sign}${formatNumber(mv.quantity, 3)} ${escapeHtml(mv.material_unit)}</span>
            </div>
          `);
        });
      }
      invFeed.innerHTML = parts.join('');
      invFeed.querySelectorAll('[data-home-material]').forEach((row) => {
        row.addEventListener('click', () => openMaterialDrawer(Number(row.dataset.homeMaterial)));
      });
    }

    const custFeed = $('home-customers-feed');
    const reminders = ov.customers.upcoming_reminders || [];
    const recentCusts = ov.customers.recent || [];

    if (!reminders.length && !recentCusts.length) {
      custFeed.innerHTML =
        '<div class="feed-empty">Henüz müşteri kaydı yok. "Yeni Müşteri" ile ilk kaydınızı oluşturun.</div>';
    } else {
      const parts = [];
      reminders.slice(0, 3).forEach((r) => {
        parts.push(`
          <div class="feed-row" data-home-customer="${r.customer_id}">
            <div style="min-width:0;">
              <div style="font-weight:600; font-size:13.5px;">${escapeHtml(r.customer_name)}</div>
              <div class="cell-sub" style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(r.content)}</div>
            </div>
            <span class="tag-chip tabular" style="flex-shrink:0;">${formatDate(r.remind_at)}</span>
          </div>
        `);
      });

      recentCusts.slice(0, reminders.length ? 3 : 5).forEach((c) => {
        parts.push(`
          <div class="feed-row" data-home-customer="${c.id}">
            <div style="display:flex; align-items:center; gap:9px; min-width:0;">
              <span class="avatar-sm" style="width:30px; height:30px; font-size:11px; ${avatarStyle(c.full_name)}">${escapeHtml(initials(c.full_name))}</span>
              <div style="min-width:0;">
                <div style="font-weight:600; font-size:13.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(c.full_name)}</div>
                <div class="cell-sub">${escapeHtml(c.company || c.city || 'Bireysel')}</div>
              </div>
            </div>
            ${renderStatusBadge(c.status)}
          </div>
        `);
      });

      custFeed.innerHTML = parts.join('');
      custFeed.querySelectorAll('[data-home-customer]').forEach((row) => {
        row.addEventListener('click', () => openCustomerDrawer(Number(row.dataset.homeCustomer)));
      });
    }
  }

  // =========================================================================
  // MÜŞTERİLER MODÜLÜ
  // =========================================================================
  async function refreshCustomersModule() {
    await Promise.all([loadStats(), loadTags()]);
    if (state.view === 'reminders') {
      switchMainSection('reminders');
      renderReminders();
    } else {
      switchMainSection('customers');
      await loadCustomers();
    }
  }

  async function refreshCurrentContext() {
    if (state.module === 'home') {
      await loadOverview();
    } else if (state.module === 'customers') {
      await refreshCustomersModule();
    } else if (state.module === 'inventory') {
      await loadMaterials();
    } else if (state.module === 'products') {
      await loadProducts();
    }
  }

  async function loadStats() {
    const stats = await api('/api/stats');
    state.stats = stats;
    const c = stats.counts;
    $('mod-count-customers').textContent = c.total;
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

  function navigateToView(viewName) {
    state.view = viewName;
    state.selectedTagId = null;
    state.offset = 0;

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
    if (state.module !== 'customers') return;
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
    syncSelectedHighlights();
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
                <button type="button" class="btn btn-ghost btn-icon" style="width:28px; height:28px;" data-kanban-add="${col.key}" title="${col.title} ekle" aria-label="${col.title} ekle">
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

    container.querySelectorAll('[data-kanban-add]').forEach((btn) => {
      btn.addEventListener('click', () => openCustomerModal(null, btn.dataset.kanbanAdd));
    });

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

    container.querySelectorAll('.kanban-column').forEach((col) => {
      col.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        col.classList.add('drag-over');
      });
      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) col.classList.remove('drag-over');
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
          await api(`/api/notes/${btn.dataset.completeNote}`, { method: 'PATCH', body: { is_done: true } });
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
  // HAM MADDE STOK MODÜLÜ (Hiyerarşik Kategori Ağacı + Stok Takibi)
  // =========================================================================
  function getCatById(id) {
    if (id === null || id === undefined || id === '') return null;
    const num = Number(id);
    return (state.materialCategories || []).find((c) => c.id === num) || null;
  }

  function getCatChildren(parentId = null) {
    const pid = parentId === null || parentId === undefined || parentId === '' ? null : Number(parentId);
    return (state.materialCategories || []).filter((c) => (c.parent_id ?? null) === pid);
  }

  function getCatAncestors(catId) {
    const chain = [];
    let curr = getCatById(catId);
    let guard = 0;
    while (curr && guard < 10) {
      chain.unshift(curr);
      curr = curr.parent_id ? getCatById(curr.parent_id) : null;
      guard += 1;
    }
    return chain;
  }

  function getCatDescendantIds(catId) {
    const ids = new Set();
    const queue = [Number(catId)];
    while (queue.length) {
      const curId = queue.shift();
      if (ids.has(curId)) continue;
      ids.add(curId);
      getCatChildren(curId).forEach((ch) => queue.push(ch.id));
    }
    return ids;
  }

  function ensureDefaultExpandedCategories() {
    if (state.invExpandedInitialized) return;
    const roots = getCatChildren(null);
    if (!roots.length) return;
    roots.forEach((r) => state.invExpandedCatIds.add(r.id));
    state.invExpandedInitialized = true;
  }

  function selectInvCategory(catId, { fromSidebar = false } = {}) {
    const nextId = catId ? Number(catId) : null;
    state.invCategoryId = nextId;
    if (nextId) {
      getCatAncestors(nextId).forEach((anc) => state.invExpandedCatIds.add(anc.id));
      if (getCatChildren(nextId).length) state.invExpandedCatIds.add(nextId);
    }
    if (fromSidebar) closeMobileSidebar();
    loadMaterials();
  }

  function buildMaterialParams() {
    const params = new URLSearchParams();
    if (state.invQ.trim()) params.set('q', state.invQ.trim());
    if (state.invCategoryId) params.set('category_id', String(state.invCategoryId));
    if (state.invStockState) params.set('stock_state', state.invStockState);
    params.set('sort', state.invSort);
    return params;
  }

  async function loadMaterials() {
    try {
      const params = buildMaterialParams();
      const data = await api(`/api/materials?${params.toString()}`);
      state.materials = data.items;
      state.invSummary = data.summary;

      const s = data.summary;
      $('mod-count-inventory').textContent = s.total_materials;
      $('inv-count-all').textContent = s.total_materials;
      $('inv-count-low').textContent = s.critical_total;
      $('inv-count-out').textContent = s.out_of_stock_count;

      $('inv-stat-total').textContent = s.total_materials;
      $('inv-stat-low').textContent = s.critical_total;
      $('inv-stat-out').textContent = s.out_of_stock_count;
      $('inv-stat-value').textContent = formatCurrency(s.total_value);

      state.materialCategories = data.category_objects || [];
      ensureDefaultExpandedCategories();
      if (state.invCategoryId && !getCatById(state.invCategoryId)) {
        state.invCategoryId = null;
      }

      populateInvCategoryFilterSelect();
      renderSidebarInvCategories();
      renderInvCategoryExplorer();
      syncInventoryNavActive();

      if (state.module === 'inventory') {
        const titles = {
          '': 'Ham Madde Stok',
          low: 'Kritik / Azalan Ham Maddeler',
          out: 'Tükenen Ham Maddeler',
          ok: 'Yeterli Stoktaki Ham Maddeler',
        };
        const activeCat = getCatById(state.invCategoryId);
        const baseTitle = titles[state.invStockState] || 'Ham Madde Stok';
        $('page-title').textContent = activeCat ? activeCat.name : baseTitle;
        const pathLabel = activeCat ? `${activeCat.full_path.replace(/ > /g, ' › ')} • ` : '';
        const filteredValue = (data.items || []).reduce((acc, item) => acc + Number(item.total_value || 0), 0);
        $('page-subtitle').textContent = `${pathLabel}${data.total} kalem • ${formatCurrency(filteredValue)}`;
      }

      renderMaterials();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function populateInvCategoryFilterSelect() {
    const catSelect = $('inv-category-filter');
    if (!catSelect) return;
    catSelect.innerHTML = '<option value="">Tüm Kategoriler</option>';
    (state.materialCategories || []).forEach((c) => {
      const opt = document.createElement('option');
      opt.value = String(c.id);
      const prefix = c.depth === 0 ? '' : c.depth === 1 ? '  ↳ ' : '      • ';
      opt.textContent = `${prefix}${c.name} (${c.material_count ?? 0})`;
      catSelect.appendChild(opt);
    });
    catSelect.value = state.invCategoryId ? String(state.invCategoryId) : '';
  }

  function renderSidebarInvCategories() {
    const wrap = $('sidebar-inv-categories');
    if (!wrap) return;
    const roots = getCatChildren(null);
    if (!roots.length) {
      wrap.innerHTML =
        '<div style="padding: 6px 10px; font-size: 12.5px; color: var(--text-muted);">Kategori yok</div>';
      return;
    }

    function renderNode(cat) {
      const children = getCatChildren(cat.id);
      const hasKids = children.length > 0;
      const expanded = state.invExpandedCatIds.has(cat.id);
      const isActive = state.invCategoryId === cat.id;
      const dotSize = cat.depth >= 2 ? 'width:6px; height:6px;' : '';

      return `
        <div class="cat-tree-node">
          <div class="cat-tree-row">
            ${
              hasKids
                ? `<button type="button" class="cat-tree-toggle ${expanded ? 'is-expanded' : ''}" data-cat-toggle="${cat.id}" aria-label="${escapeHtml(cat.name)} alt kategorilerini aç/kapat" aria-expanded="${expanded}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                  </button>`
                : '<span class="cat-tree-toggle-spacer" aria-hidden="true"></span>'
            }
            <button type="button" class="cat-tree-btn depth-${Math.min(cat.depth, 2)} ${isActive ? 'active' : ''}" data-inv-cat-id="${cat.id}" title="${escapeHtml(cat.full_path)}">
              <span class="cat-tree-btn-left">
                <span class="tag-dot" style="background:${escapeHtml(cat.color || '#0f766e')}; ${dotSize}"></span>
                <span class="cat-tree-label">${escapeHtml(cat.name)}</span>
              </span>
              <span class="nav-count">${cat.material_count ?? 0}</span>
            </button>
          </div>
          ${
            hasKids && expanded
              ? `<div class="cat-tree-children">${children.map(renderNode).join('')}</div>`
              : ''
          }
        </div>
      `;
    }

    wrap.innerHTML = `<div class="cat-tree-list">${roots.map(renderNode).join('')}</div>`;

    wrap.querySelectorAll('[data-cat-toggle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.catToggle);
        if (state.invExpandedCatIds.has(id)) state.invExpandedCatIds.delete(id);
        else state.invExpandedCatIds.add(id);
        renderSidebarInvCategories();
      });
    });

    wrap.querySelectorAll('[data-inv-cat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.invCatId);
        if (state.invCategoryId === id) {
          selectInvCategory(null, { fromSidebar: true });
        } else {
          selectInvCategory(id, { fromSidebar: true });
        }
      });
    });
  }

  function renderInvCategoryExplorer() {
    const rootWrap = $('inv-root-tabs');
    const crumbWrap = $('inv-cat-breadcrumb');
    const pillsWrap = $('inv-subcat-pills');
    if (!rootWrap || !crumbWrap || !pillsWrap) return;

    const roots = getCatChildren(null);
    const activeCat = getCatById(state.invCategoryId);
    const activeAncestors = activeCat ? getCatAncestors(activeCat.id) : [];
    const activeRootId = activeAncestors.length ? activeAncestors[0].id : null;
    const totalAll = state.invSummary?.total_materials ?? 0;

    rootWrap.innerHTML = `
      <button type="button" class="cat-root-tab ${!state.invCategoryId ? 'active' : ''}" data-explorer-cat="">
        <span>Tümü</span>
        <span class="cat-root-count">${totalAll}</span>
      </button>
      ${roots
        .map(
          (r) => `
          <button type="button" class="cat-root-tab ${activeRootId === r.id ? 'active' : ''}" data-explorer-cat="${r.id}">
            <span class="tag-dot" style="background:${escapeHtml(r.color || '#0f766e')};"></span>
            <span>${escapeHtml(r.name)}</span>
            <span class="cat-root-count">${r.material_count ?? 0}</span>
          </button>
        `
        )
        .join('')}
    `;

    if (activeCat) {
      crumbWrap.classList.remove('hidden');
      crumbWrap.innerHTML = `
        <button type="button" class="cat-crumb-btn" data-explorer-cat="">Tümü</button>
        ${activeAncestors
          .map((anc, idx) => {
            const isLast = idx === activeAncestors.length - 1;
            return `
              <span class="cat-crumb-sep">›</span>
              <button type="button" class="cat-crumb-btn ${isLast ? 'is-current' : ''}" ${isLast ? 'disabled' : `data-explorer-cat="${anc.id}"`}>${escapeHtml(anc.name)}</button>
            `;
          })
          .join('')}
      `;

      const children = getCatChildren(activeCat.id);
      let pillNodes = [];
      let parentBackNode = null;
      if (children.length) {
        pillNodes = children;
      } else if (activeCat.parent_id) {
        parentBackNode = getCatById(activeCat.parent_id);
        pillNodes = getCatChildren(activeCat.parent_id);
      }

      if (pillNodes.length) {
        pillsWrap.classList.remove('hidden');
        pillsWrap.innerHTML = `
          ${
            parentBackNode
              ? `<button type="button" class="cat-subpill" data-explorer-cat="${parentBackNode.id}">
                  <span>Tümü (${escapeHtml(parentBackNode.name)})</span>
                </button>`
              : ''
          }
          ${pillNodes
            .map(
              (n) => `
              <button type="button" class="cat-subpill ${state.invCategoryId === n.id ? 'active' : ''}" data-explorer-cat="${n.id}">
                <span class="tag-dot" style="background:${escapeHtml(n.color || '#0f766e')};"></span>
                <span>${escapeHtml(n.name)}</span>
                <span style="font-size:11px; opacity:0.75;" class="tabular">(${n.material_count ?? 0})</span>
              </button>
            `
            )
            .join('')}
        `;
      } else {
        pillsWrap.classList.add('hidden');
        pillsWrap.innerHTML = '';
      }
    } else {
      crumbWrap.classList.add('hidden');
      crumbWrap.innerHTML = '';
      pillsWrap.classList.add('hidden');
      pillsWrap.innerHTML = '';
    }

    $('inv-category-explorer')
      .querySelectorAll('[data-explorer-cat]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.explorerCat;
          selectInvCategory(val ? Number(val) : null);
        });
      });
  }

  // Modal İçi 3 Seviyeli Kategori Seçici
  function syncMaterialCatPreview() {
    const l1 = $('mf-cat-l1')?.value || '';
    const l2 = $('mf-cat-l2')?.value || '';
    const l3 = !$('mf-cat-l3-group')?.classList.contains('hidden') ? $('mf-cat-l3')?.value || '' : '';
    const finalId = l3 || l2 || l1 || '';
    if ($('mf-category-id')) $('mf-category-id').value = finalId;

    const preview = $('mf-cat-preview');
    if (!preview) return;
    const cat = getCatById(finalId);
    if (!cat) {
      preview.classList.add('hidden');
      preview.innerHTML = '';
      return;
    }
    preview.classList.remove('hidden');
    preview.innerHTML = `
      <span class="tag-dot" style="background:${escapeHtml(cat.color || '#0f766e')}"></span>
      <span>Seçili yol: <strong>${escapeHtml(cat.full_path.replace(/ > /g, ' › '))}</strong></span>
    `;
  }

  function populateMaterialCatL2(l1Id, selectedL2Id = '') {
    const l2Sel = $('mf-cat-l2');
    const l3Group = $('mf-cat-l3-group');
    const l3Sel = $('mf-cat-l3');
    if (!l2Sel) return;

    const children = l1Id ? getCatChildren(l1Id) : [];
    if (!l1Id || !children.length) {
      l2Sel.innerHTML = `<option value="">${l1Id ? 'Alt kategori yok' : 'Önce ana grup seçin...'}</option>`;
      l2Sel.disabled = true;
      l2Sel.value = '';
      if (l3Group) l3Group.classList.add('hidden');
      if (l3Sel) l3Sel.innerHTML = '<option value="">Alt kategori seçin...</option>';
      syncMaterialCatPreview();
      return;
    }

    l2Sel.disabled = false;
    l2Sel.innerHTML =
      '<option value="">Alt kategori seçin...</option>' +
      children
        .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
        .join('');
    l2Sel.value = selectedL2Id && children.some((c) => String(c.id) === String(selectedL2Id)) ? String(selectedL2Id) : '';
    populateMaterialCatL3(l2Sel.value, '');
  }

  function populateMaterialCatL3(l2Id, selectedL3Id = '') {
    const l3Group = $('mf-cat-l3-group');
    const l3Sel = $('mf-cat-l3');
    if (!l3Group || !l3Sel) return;

    const children = l2Id ? getCatChildren(l2Id) : [];
    if (!l2Id || !children.length) {
      l3Group.classList.add('hidden');
      l3Sel.innerHTML = '<option value="">Detay kategori seçin...</option>';
      l3Sel.value = '';
      syncMaterialCatPreview();
      return;
    }

    l3Group.classList.remove('hidden');
    l3Sel.innerHTML =
      '<option value="">Detay kategori seçin (opsiyonel)...</option>' +
      children
        .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
        .join('');
    l3Sel.value = selectedL3Id && children.some((c) => String(c.id) === String(selectedL3Id)) ? String(selectedL3Id) : '';
    syncMaterialCatPreview();
  }

  function populateMaterialCategoryPicker(selectedCatId = null) {
    const l1Sel = $('mf-cat-l1');
    if (!l1Sel) return;
    const roots = getCatChildren(null);
    l1Sel.innerHTML =
      '<option value="">Ana grup seçin...</option>' +
      roots.map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('');

    const targetId = selectedCatId !== null && selectedCatId !== undefined ? selectedCatId : $('mf-category-id')?.value;
    const chain = targetId ? getCatAncestors(targetId) : [];
    const l1Val = chain[0] ? String(chain[0].id) : '';
    const l2Val = chain[1] ? String(chain[1].id) : '';
    const l3Val = chain[2] ? String(chain[2].id) : '';

    l1Sel.value = l1Val;
    populateMaterialCatL2(l1Val, l2Val);
    if (l2Val) populateMaterialCatL3(l2Val, l3Val);
    syncMaterialCatPreview();
  }

  function renderMaterialCategoryDisplay(m) {
    if (!m.category && !m.category_name) return '<span style="color:var(--text-muted)">—</span>';
    const leafName = m.category_name || m.category;
    const parentTrail = [];
    if (m.category_root_name && m.category_root_name !== leafName) parentTrail.push(m.category_root_name);
    if (m.category_parent_name && m.category_parent_name !== m.category_root_name && m.category_parent_name !== leafName) {
      parentTrail.push(m.category_parent_name);
    }
    const parentHtml = parentTrail.length
      ? `<div class="cat-cell-parent">${parentTrail.map(escapeHtml).join(' › ')}</div>`
      : '';
    return `
      <div title="${escapeHtml(m.category || leafName)}">
        ${parentHtml}
        <span class="tag-chip"><span class="tag-dot" style="background:${escapeHtml(m.category_color || '#0f766e')}"></span>${escapeHtml(leafName)}</span>
      </div>
    `;
  }

  function syncInventoryNavActive() {
    document.querySelectorAll('#inventory-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('active', !state.invCategoryId && btn.dataset.invFilter === state.invStockState);
    });
    document.querySelectorAll('#inventory-summary-strip [data-inv-summary]').forEach((tile) => {
      tile.classList.toggle('active', tile.dataset.invSummary === state.invStockState);
    });
  }

  function updateInvDisplayToggleUI() {
    $('inv-view-table-btn').classList.toggle('active', state.invDisplayMode === 'table');
    $('inv-view-cards-btn').classList.toggle('active', state.invDisplayMode === 'cards');
  }

  function stockFillPercent(m) {
    if (m.quantity <= 0) return 0;
    if (!m.min_stock || m.min_stock <= 0) return 100;
    return Math.min(100, Math.max(8, Math.round((m.quantity / (m.min_stock * 2)) * 100)));
  }

  function renderMaterials() {
    const container = $('inventory-container');
    if (!state.materials.length) {
      const isFiltered = state.invQ || state.invCategoryId || state.invStockState;
      container.innerHTML = `
        <div class="empty-state">
          <h2>${isFiltered ? 'Eşleşen ham madde veya ambalaj bulunamadı' : 'Henüz ham madde / ambalaj kaydı yok'}</h2>
          <p>${
            isFiltered
              ? 'Arama veya kategori filtresini temizleyerek tüm kayıtları görebilirsiniz.'
              : 'Depodaki ham maddelerinizi (yağlar, esanslar, renklendiriciler, aktifler, mineraller) ve ambalajlarınızı ekleyerek stok seviyelerini takip edin.'
          }</p>
          <button id="empty-new-material-btn" class="btn btn-primary">+ Yeni Ham Madde Ekle</button>
        </div>
      `;
      $('empty-new-material-btn').addEventListener('click', () => openMaterialModal());
      return;
    }

    if (state.invDisplayMode === 'cards') {
      container.innerHTML = `
        <div class="cards-grid">
          ${state.materials
            .map((m) => {
              const pct = stockFillPercent(m);
              return `
                <article class="customer-card" data-material-id="${m.id}">
                  <div class="card-head">
                    <div style="min-width:0;">
                      <div style="font-weight:700; font-size:15px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(m.name)}</div>
                      <div style="display:flex; align-items:flex-end; gap:6px; flex-wrap:wrap; margin-top:4px;">
                        ${m.category || m.category_name ? renderMaterialCategoryDisplay(m) : ''}
                        ${m.sku ? `<span class="cell-sub tabular">${escapeHtml(m.sku)}</span>` : ''}
                      </div>
                    </div>
                    <span class="status-badge stock-badge-${m.stock_status}">${STOCK_STATUS_LABELS[m.stock_status]}</span>
                  </div>

                  <div>
                    <div style="display:flex; justify-content:space-between; align-items:baseline;">
                      <strong class="tabular" style="font-size:18px;">${formatNumber(m.quantity, 3)} ${escapeHtml(m.unit)}</strong>
                      <span class="cell-sub tabular">Kritik: ${formatNumber(m.min_stock, 3)}</span>
                    </div>
                    <div class="stock-bar-track" style="width:100%;">
                      <div class="stock-bar-fill stock-bar-${m.stock_status}" style="width:${pct}%"></div>
                    </div>
                  </div>

                  <div class="card-contact">
                    ${m.location ? `<div>Depo/Raf: ${escapeHtml(m.location)}</div>` : ''}
                    ${m.supplier ? `<div>Tedarikçi: ${escapeHtml(m.supplier)}</div>` : ''}
                    <div class="tabular">Birim: ${formatCurrency(m.unit_cost)} • Değer: <strong>${formatCurrency(m.total_value)}</strong></div>
                  </div>

                  <div class="card-footer">
                    <div class="stock-qty-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-quick-move="${m.id}" data-move-type="in">+ Giriş</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-quick-move="${m.id}" data-move-type="out">- Çıkış</button>
                    </div>
                    <span class="tabular">${formatDate(m.updated_at)}</span>
                  </div>
                </article>
              `;
            })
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
                  <th>Ham Madde</th>
                  <th>Kategori / Raf</th>
                  <th>Mevcut Stok</th>
                  <th>Durum</th>
                  <th>Maliyet / Değer</th>
                  <th>Hızlı Hareket</th>
                </tr>
              </thead>
              <tbody>
                ${state.materials
                  .map((m) => {
                    const pct = stockFillPercent(m);
                    return `
                      <tr data-material-id="${m.id}">
                        <td>
                          <div style="font-weight:600;">${escapeHtml(m.name)}</div>
                          <div class="cell-sub">${[m.sku, m.supplier].filter(Boolean).map(escapeHtml).join(' • ') || '—'}</div>
                        </td>
                        <td>
                          <div>${renderMaterialCategoryDisplay(m)}</div>
                          ${m.location ? `<div class="cell-sub" style="margin-top:3px;">${escapeHtml(m.location)}</div>` : ''}
                        </td>
                        <td class="tabular">
                          <div><strong>${formatNumber(m.quantity, 3)}</strong> ${escapeHtml(m.unit)}</div>
                          <div class="cell-sub">Kritik: ${formatNumber(m.min_stock, 3)}</div>
                          <div class="stock-bar-track"><div class="stock-bar-fill stock-bar-${m.stock_status}" style="width:${pct}%"></div></div>
                        </td>
                        <td><span class="status-badge stock-badge-${m.stock_status}">${STOCK_STATUS_LABELS[m.stock_status]}</span></td>
                        <td class="tabular">
                          <div><strong>${formatCurrency(m.total_value)}</strong></div>
                          <div class="cell-sub">${formatCurrency(m.unit_cost)} / ${escapeHtml(m.unit)}</div>
                        </td>
                        <td>
                          <div class="stock-qty-actions">
                            <button type="button" class="btn btn-secondary btn-sm" data-quick-move="${m.id}" data-move-type="in">+ Giriş</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-quick-move="${m.id}" data-move-type="out">- Çıkış</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    container.querySelectorAll('[data-quick-move]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const mid = Number(btn.dataset.quickMove);
        const mat = state.materials.find((x) => x.id === mid);
        if (mat) openMovementModal(mat, btn.dataset.moveType);
      });
    });

    container.querySelectorAll('[data-material-id]').forEach((el) => {
      el.addEventListener('click', () => openMaterialDrawer(Number(el.dataset.materialId)));
    });
    syncSelectedHighlights();
  }

  // =========================================================================
  // Sağ Detay Paneli (Split-Pane) Durum & Seçili Satır Yönetimi
  // =========================================================================
  function syncDrawerState() {
    const custOpen = !$('customer-drawer').classList.contains('hidden');
    const matOpen = !$('material-drawer').classList.contains('hidden');
    const prodOpen = !$('product-drawer').classList.contains('hidden');
    document.body.classList.toggle('drawer-open', custOpen || matOpen || prodOpen);
    syncSelectedHighlights();
  }

  function syncSelectedHighlights() {
    document.querySelectorAll('.is-selected').forEach((el) => el.classList.remove('is-selected'));
    if (state.activeCustomer) {
      document
        .querySelectorAll(`[data-customer-id="${state.activeCustomer.id}"], [data-home-customer="${state.activeCustomer.id}"]`)
        .forEach((el) => el.classList.add('is-selected'));
    }
    if (state.activeMaterial) {
      document
        .querySelectorAll(`[data-material-id="${state.activeMaterial.id}"], [data-home-material="${state.activeMaterial.id}"]`)
        .forEach((el) => el.classList.add('is-selected'));
    }
    if (state.activeProduct) {
      document
        .querySelectorAll(`[data-product-id="${state.activeProduct.id}"]`)
        .forEach((el) => el.classList.add('is-selected'));
    }
  }

  function closeAllDrawers() {
    $('customer-drawer').classList.add('hidden');
    $('material-drawer').classList.add('hidden');
    $('product-drawer').classList.add('hidden');
    state.activeCustomer = null;
    state.activeMaterial = null;
    state.activeProduct = null;
    syncDrawerState();
  }

  // =========================================================================
  // Ham Madde Detay Çekmecesi & Stok Hareketi
  // =========================================================================
  async function openMaterialDrawer(materialId) {
    try {
      const m = await api(`/api/materials/${materialId}`);
      $('customer-drawer').classList.add('hidden');
      $('product-drawer').classList.add('hidden');
      state.activeCustomer = null;
      state.activeProduct = null;
      state.activeMaterial = m;
      renderMaterialDrawer(m);
      $('material-drawer').classList.remove('hidden');
      syncDrawerState();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderMaterialDrawer(m) {
    $('drawer-material-name').textContent = m.name;
    const catPretty = m.category ? m.category.replace(/ > /g, ' › ') : '';
    $('drawer-material-sub').textContent = [m.sku, catPretty, m.location].filter(Boolean).join(' • ') || 'Ham Madde';

    const customEntries = Object.entries(m.custom_fields || {});
    const body = $('material-drawer-body');
    body.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
        <div>
          <div style="font-family:var(--font-display); font-size:26px; font-weight:700; line-height:1.1;" class="tabular">
            ${formatNumber(m.quantity, 3)} <span style="font-size:15px; font-weight:600; color:var(--text-secondary);">${escapeHtml(m.unit)}</span>
          </div>
          <div class="cell-sub tabular">Kritik eşik: ${formatNumber(m.min_stock, 3)} ${escapeHtml(m.unit)} • Değer: ${formatCurrency(m.total_value)}</div>
        </div>
        <span class="status-badge stock-badge-${m.stock_status}">${STOCK_STATUS_LABELS[m.stock_status]}</span>
      </div>

      <div class="quick-actions-row">
        <button id="drawer-mat-in-btn" class="btn btn-primary btn-sm">+ Stok Giriş</button>
        <button id="drawer-mat-out-btn" class="btn btn-secondary btn-sm">- Stok Çıkış</button>
        <button id="drawer-mat-adjust-btn" class="btn btn-secondary btn-sm">Sayım Düzelt</button>
        <button id="drawer-mat-delete-btn" class="btn btn-danger-soft btn-sm">Sil</button>
      </div>

      <div>
        <h3 class="drawer-section-title">Ham Madde Bilgileri</h3>
        <div class="info-grid">
          <div>
            <div class="info-item-label">Stok Kodu (SKU)</div>
            <div class="info-item-value tabular">${escapeHtml(m.sku || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">Kategori</div>
            <div class="info-item-value">
              ${
                catPretty
                  ? `<span style="display:inline-flex; align-items:center; gap:6px;"><span class="tag-dot" style="background:${escapeHtml(m.category_color || '#0f766e')};"></span><span>${escapeHtml(catPretty)}</span></span>`
                  : '—'
              }
            </div>
          </div>
          <div>
            <div class="info-item-label">Tedarikçi</div>
            <div class="info-item-value">${escapeHtml(m.supplier || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">Depo / Raf</div>
            <div class="info-item-value">${escapeHtml(m.location || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">Birim Maliyet</div>
            <div class="info-item-value tabular">${formatCurrency(m.unit_cost)} / ${escapeHtml(m.unit)}</div>
          </div>
          <div>
            <div class="info-item-label">Son Güncelleme</div>
            <div class="info-item-value tabular">${formatDateTime(m.updated_at)}</div>
          </div>
          ${
            m.notes
              ? `<div class="info-item-full"><div class="info-item-label">Açıklama</div><div class="info-item-value">${escapeHtml(m.notes)}</div></div>`
              : ''
          }
        </div>
      </div>

      ${
        customEntries.length
          ? `
        <div>
          <h3 class="drawer-section-title">Özel Özellikler</h3>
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
        <h3 class="drawer-section-title">Stok Hareket Geçmişi (${(m.movements || []).length})</h3>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${
            m.movements && m.movements.length
              ? m.movements
                  .map((mv) => {
                    const sign = mv.movement_type === 'in' ? '+' : mv.movement_type === 'out' ? '-' : '=';
                    return `
                      <div class="note-card">
                        <div class="note-meta">
                          <span class="tag-chip movement-pill-${mv.movement_type}">${MOVEMENT_LABELS[mv.movement_type]}</span>
                          <span class="tabular">${escapeHtml(mv.author_name)} • ${formatDateTime(mv.created_at)}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                          <strong class="tabular">${sign}${formatNumber(mv.quantity, 3)} ${escapeHtml(m.unit)}</strong>
                          <span class="cell-sub tabular">${formatNumber(mv.previous_qty, 3)} → <strong>${formatNumber(mv.new_qty, 3)} ${escapeHtml(m.unit)}</strong></span>
                        </div>
                        ${mv.note ? `<div class="note-content" style="color:var(--text-secondary);">${escapeHtml(mv.note)}</div>` : ''}
                      </div>
                    `;
                  })
                  .join('')
              : '<div style="font-size:13px; color:var(--text-muted);">Henüz stok hareketi yok.</div>'
          }
        </div>
      </div>
    `;

    $('drawer-mat-in-btn').addEventListener('click', () => openMovementModal(m, 'in'));
    $('drawer-mat-out-btn').addEventListener('click', () => openMovementModal(m, 'out'));
    $('drawer-mat-adjust-btn').addEventListener('click', () => openMovementModal(m, 'adjust'));
    $('drawer-mat-delete-btn').addEventListener('click', async () => {
      if (!confirm(`"${m.name}" ham madde kaydını kalıcı olarak silmek istiyor musunuz?`)) return;
      try {
        await api(`/api/materials/${m.id}`, { method: 'DELETE' });
        toast('Ham madde kaydı silindi.');
        closeMaterialDrawer();
        await refreshCurrentContext();
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  function closeMaterialDrawer() {
    $('material-drawer').classList.add('hidden');
    state.activeMaterial = null;
    syncDrawerState();
  }

  async function openMaterialModal(material = null) {
    closeMobileSidebar();
    if (!state.materialCategories || !state.materialCategories.length) {
      try {
        state.materialCategories = await api('/api/material-categories');
        ensureDefaultExpandedCategories();
      } catch {}
    }
    $('material-modal-title').textContent = material ? 'Ham Maddeyi Düzenle' : 'Yeni Ham Madde';
    $('mf-id').value = material ? material.id : '';
    $('mf-name').value = material ? material.name : '';
    $('mf-sku').value = material ? material.sku : '';
    populateMaterialCategoryPicker(material ? material.category_id : state.invCategoryId || '');
    $('mf-unit').value = material ? material.unit : 'kg';
    $('mf-quantity').value = material ? material.quantity : '0';
    $('mf-qty-group').classList.toggle('hidden', Boolean(material));
    $('mf-min-stock').value = material ? material.min_stock : '0';
    $('mf-unit-cost').value = material ? material.unit_cost : '0';
    $('mf-supplier').value = material ? material.supplier : '';
    $('mf-location').value = material ? material.location : '';
    $('mf-notes').value = material ? material.notes : '';

    const cfList = $('mat-custom-fields-list');
    cfList.innerHTML = '';
    const entries = Object.entries(material?.custom_fields || {});
    if (entries.length) entries.forEach(([k, v]) => addMatCustomFieldRow(k, v));
    else addMatCustomFieldRow('', '');

    $('material-modal').classList.remove('hidden');
    setTimeout(() => $('mf-name').focus(), 40);
  }

  function addMatCustomFieldRow(key = '', value = '') {
    const row = document.createElement('div');
    row.className = 'custom-field-row';
    row.innerHTML = `
      <input type="text" class="input mf-cf-key" placeholder="Alan adı (ör. Lot No)" value="${escapeHtml(key)}" />
      <input type="text" class="input mf-cf-val" placeholder="Değer" value="${escapeHtml(value)}" />
      <button type="button" class="btn btn-ghost btn-icon" title="Alanı kaldır" aria-label="Alanı kaldır">
        <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;
    row.querySelector('button').addEventListener('click', () => row.remove());
    $('mat-custom-fields-list').appendChild(row);
  }

  function collectMatCustomFields() {
    const result = {};
    $('mat-custom-fields-list')
      .querySelectorAll('.custom-field-row')
      .forEach((row) => {
        const k = row.querySelector('.mf-cf-key').value.trim();
        const v = row.querySelector('.mf-cf-val').value.trim();
        if (k && v) result[k] = v;
      });
    return result;
  }

  function openMovementModal(material, type = 'in') {
    $('mv-material-id').value = material.id;
    $('mv-type').value = type;
    $('mv-quantity').value = type === 'adjust' ? String(material.quantity) : '';
    $('mv-note').value = '';
    $('mv-material-banner').innerHTML = `
      <strong>${escapeHtml(material.name)}</strong><br />
      <span class="cell-sub tabular">Mevcut stok: <strong>${formatNumber(material.quantity, 3)} ${escapeHtml(material.unit)}</strong></span>
    `;
    syncMovementLabel();
    $('movement-modal').classList.remove('hidden');
    setTimeout(() => $('mv-quantity').focus(), 40);
  }

  function syncMovementLabel() {
    const t = $('mv-type').value;
    $('mv-quantity-label').textContent =
      t === 'adjust' ? 'Yeni Toplam Miktar' : t === 'out' ? 'Çıkış Miktarı' : 'Giriş Miktarı';
  }

  // =========================================================================
  // Müşteri Detay Çekmecesi & Müşteri Modalı
  // =========================================================================
  async function openCustomerDrawer(customerId) {
    try {
      const customer = await api(`/api/customers/${customerId}`);
      $('material-drawer').classList.add('hidden');
      $('product-drawer').classList.add('hidden');
      state.activeMaterial = null;
      state.activeProduct = null;
      state.activeCustomer = customer;
      renderDrawer(customer);
      $('customer-drawer').classList.remove('hidden');
      syncDrawerState();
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
          <div><div class="info-item-label">Telefon</div><div class="info-item-value tabular">${escapeHtml(c.phone || '—')}</div></div>
          <div><div class="info-item-label">E-posta</div><div class="info-item-value">${escapeHtml(c.email || '—')}</div></div>
          <div><div class="info-item-label">Şirket</div><div class="info-item-value">${escapeHtml(c.company || '—')}</div></div>
          <div><div class="info-item-label">Şehir</div><div class="info-item-value">${escapeHtml(c.city || '—')}</div></div>
          <div class="info-item-full"><div class="info-item-label">Adres</div><div class="info-item-value">${escapeHtml(c.address || '—')}</div></div>
          <div><div class="info-item-label">Kayıt Tarihi</div><div class="info-item-value tabular">${formatDateTime(c.created_at)}</div></div>
          <div><div class="info-item-label">Son Güncelleme</div><div class="info-item-value tabular">${formatDateTime(c.updated_at)}</div></div>
        </div>
      </div>

      ${
        customEntries.length
          ? `
        <div>
          <h3 class="drawer-section-title">Özel Alanlar</h3>
          <div class="info-grid">
            ${customEntries
              .map(([k, v]) => `<div><div class="info-item-label">${escapeHtml(k)}</div><div class="info-item-value">${escapeHtml(v)}</div></div>`)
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

    const statusSel = $('drawer-status-select');
    if (statusSel) {
      statusSel.addEventListener('change', async (e) => {
        const nextStatus = e.target.value;
        try {
          const updated = await api(`/api/customers/${c.id}`, { method: 'PUT', body: { status: nextStatus } });
          state.activeCustomer = updated;
          toast(`Durum "${STATUS_LABELS[nextStatus]}" olarak güncellendi.`);
          await refreshCurrentContext();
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
          await refreshCurrentContext();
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
          await refreshCurrentContext();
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
          await refreshCurrentContext();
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
          body: { note_type: $('note-type-select').value, content, remind_at },
        });
        toast('Not kaydedildi.');
        const updated = await api(`/api/customers/${c.id}`);
        state.activeCustomer = updated;
        renderDrawer(updated);
        await refreshCurrentContext();
      } catch (err) {
        toast(err.message, true);
      }
    });

    body.querySelectorAll('[data-toggle-note]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const isDone = btn.dataset.done === '1';
        try {
          await api(`/api/notes/${btn.dataset.toggleNote}`, { method: 'PATCH', body: { is_done: !isDone } });
          const updated = await api(`/api/customers/${c.id}`);
          state.activeCustomer = updated;
          renderDrawer(updated);
          await refreshCurrentContext();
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
          await refreshCurrentContext();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  function closeDrawer() {
    $('customer-drawer').classList.add('hidden');
    state.activeCustomer = null;
    syncDrawerState();
  }

  function openCustomerModal(customer = null, defaultStatus = null) {
    closeMobileSidebar();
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
    if (entries.length) entries.forEach(([k, v]) => addCustomFieldRow(k, v));
    else addCustomFieldRow('', '');

    $('customer-modal').classList.remove('hidden');
    setTimeout(() => $('cf-full-name').focus(), 40);
  }

  function renderFormTagSelector() {
    const wrap = $('cf-tags-selector');
    if (!state.tags.length) {
      wrap.innerHTML =
        '<span style="font-size:12.5px; color:var(--text-muted);">Müşteriler menüsünden etiket oluşturabilirsiniz.</span>';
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
  // Etiket & Ayarlar Modalları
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
          if (state.selectedTagId === Number(btn.dataset.removeTag)) state.selectedTagId = null;
          toast('Etiket silindi.');
          await loadTags();
          renderTagManageList();
          if (state.module === 'customers') await loadCustomers();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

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
    closeAllDrawers();
    $('customer-modal').classList.add('hidden');
    $('material-modal').classList.add('hidden');
    $('movement-modal').classList.add('hidden');
    $('mat-category-modal').classList.add('hidden');
    $('product-modal').classList.add('hidden');
    $('product-stock-modal').classList.add('hidden');
    $('prod-category-modal').classList.add('hidden');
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
        body: { email: $('login-email').value.trim(), password: $('login-password').value },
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

  // Modül geçişleri
  document.querySelectorAll('#module-nav .module-nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchModule(btn.dataset.module));
  });

  $('launch-customers-card').addEventListener('click', () => switchModule('customers'));
  $('launch-inventory-card').addEventListener('click', () => switchModule('inventory'));
  $('launch-products-card').addEventListener('click', () => switchModule('products'));
  $('launch-soap-card').addEventListener('click', () => switchModule('soap'));
  $('home-goto-cust-btn').addEventListener('click', () => switchModule('customers'));
  $('home-goto-inv-btn').addEventListener('click', () => switchModule('inventory'));

  $('home-add-customer-btn').addEventListener('click', () => openCustomerModal());
  $('home-add-material-btn').addEventListener('click', () => openMaterialModal());
  $('home-add-product-btn').addEventListener('click', () => openProductModal());
  $('sidebar-quick-customer-btn').addEventListener('click', () => openCustomerModal());
  $('sidebar-quick-material-btn').addEventListener('click', () => openMaterialModal());
  $('sidebar-quick-product-btn').addEventListener('click', () => openProductModal());
  $('sidebar-quick-soap-btn').addEventListener('click', () => switchModule('soap'));

  // Müşteriler navigasyonu
  document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => navigateToView(btn.dataset.view));
  });
  document.querySelectorAll('#summary-strip .summary-tile').forEach((tile) => {
    tile.addEventListener('click', () => navigateToView(tile.dataset.summaryView));
  });

  // Ham Madde Stok navigasyonu
  document.querySelectorAll('#inventory-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.invStockState = btn.dataset.invFilter;
      state.invCategoryId = null;
      closeMobileSidebar();
      loadMaterials();
    });
  });
  document.querySelectorAll('#inventory-summary-strip [data-inv-summary]').forEach((tile) => {
    tile.addEventListener('click', () => {
      state.invStockState = tile.dataset.invSummary;
      loadMaterials();
    });
  });

  $('open-sidebar-btn').addEventListener('click', () => {
    $('sidebar').classList.add('open');
    $('sidebar-backdrop').classList.add('open');
  });
  $('close-sidebar-btn').addEventListener('click', closeMobileSidebar);
  $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  // Müşteri arama/filtre/görünüm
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

  // Stok arama/filtre/görünüm
  let invSearchTimer = null;
  $('inv-search-input').addEventListener('input', (e) => {
    state.invQ = e.target.value;
    clearTimeout(invSearchTimer);
    invSearchTimer = setTimeout(() => loadMaterials(), 220);
  });
  $('inv-category-filter').addEventListener('change', (e) => {
    selectInvCategory(e.target.value ? Number(e.target.value) : null);
  });
  $('inv-sort-select').addEventListener('change', (e) => {
    state.invSort = e.target.value;
    loadMaterials();
  });

  function setInvDisplayMode(mode) {
    state.invDisplayMode = mode;
    try {
      localStorage.setItem('harbor_inv_mode', mode);
    } catch {}
    updateInvDisplayToggleUI();
    renderMaterials();
  }
  $('inv-view-table-btn').addEventListener('click', () => setInvDisplayMode('table'));
  $('inv-view-cards-btn').addEventListener('click', () => setInvDisplayMode('cards'));

  // Müşteri form & çekmece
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
      await refreshCurrentContext();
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

  // Ham madde form, kademeli kategori seçici, hareket & çekmece
  $('mf-cat-l1').addEventListener('change', (e) => {
    populateMaterialCatL2(e.target.value, '');
  });
  $('mf-cat-l2').addEventListener('change', (e) => {
    populateMaterialCatL3(e.target.value, '');
  });
  $('mf-cat-l3').addEventListener('change', () => {
    syncMaterialCatPreview();
  });

  $('new-material-btn').addEventListener('click', () => openMaterialModal());
  $('drawer-material-edit-btn').addEventListener('click', () => {
    if (state.activeMaterial) openMaterialModal(state.activeMaterial);
  });
  $('close-material-modal-btn').addEventListener('click', () => $('material-modal').classList.add('hidden'));
  $('cancel-material-modal-btn').addEventListener('click', () => $('material-modal').classList.add('hidden'));
  $('add-mat-custom-field-btn').addEventListener('click', () => addMatCustomFieldRow('', ''));
  $('drawer-material-close-btn').addEventListener('click', closeMaterialDrawer);
  $('material-drawer').addEventListener('click', (e) => {
    if (e.target === $('material-drawer')) closeMaterialDrawer();
  });

  $('material-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('mf-id').value;
    const rawCatId = $('mf-category-id').value;
    const chosenCat = rawCatId ? getCatById(rawCatId) : null;
    const payload = {
      name: $('mf-name').value.trim(),
      sku: $('mf-sku').value.trim(),
      category_id: chosenCat ? chosenCat.id : null,
      category: chosenCat ? chosenCat.full_path : '',
      unit: $('mf-unit').value,
      min_stock: Number($('mf-min-stock').value || 0),
      unit_cost: Number($('mf-unit-cost').value || 0),
      supplier: $('mf-supplier').value.trim(),
      location: $('mf-location').value.trim(),
      notes: $('mf-notes').value.trim(),
      custom_fields: collectMatCustomFields(),
    };
    if (!id) {
      payload.quantity = Number($('mf-quantity').value || 0);
    }
    if (!payload.name) {
      toast('Ham madde adı zorunludur.', true);
      return;
    }

    const saveBtn = $('save-material-btn');
    saveBtn.disabled = true;
    try {
      let saved;
      if (id) {
        saved = await api(`/api/materials/${id}`, { method: 'PUT', body: payload });
        toast('Ham madde bilgileri güncellendi.');
      } else {
        saved = await api('/api/materials', { method: 'POST', body: payload });
        toast('Yeni ham madde kaydedildi.');
      }
      $('material-modal').classList.add('hidden');
      if (state.activeMaterial && saved && state.activeMaterial.id === saved.id) {
        state.activeMaterial = saved;
        renderMaterialDrawer(saved);
      }
      await refreshCurrentContext();
    } catch (err) {
      toast(err.message, true);
    } finally {
      saveBtn.disabled = false;
    }
  });

  $('mv-type').addEventListener('change', syncMovementLabel);
  $('close-movement-modal-btn').addEventListener('click', () => $('movement-modal').classList.add('hidden'));
  $('cancel-movement-modal-btn').addEventListener('click', () => $('movement-modal').classList.add('hidden'));

  $('movement-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const mid = Number($('mv-material-id').value);
    const payload = {
      movement_type: $('mv-type').value,
      quantity: Number($('mv-quantity').value),
      note: $('mv-note').value.trim(),
    };
    const saveBtn = $('save-movement-btn');
    saveBtn.disabled = true;
    try {
      const updated = await api(`/api/materials/${mid}/movements`, { method: 'POST', body: payload });
      $('movement-modal').classList.add('hidden');
      toast('Stok hareketi kaydedildi.');
      if (state.activeMaterial && state.activeMaterial.id === updated.id) {
        state.activeMaterial = updated;
        renderMaterialDrawer(updated);
      }
      await refreshCurrentContext();
    } catch (err) {
      toast(err.message, true);
    } finally {
      saveBtn.disabled = false;
    }
  });

  // Etiketler & Ayarlar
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
        body: { current_password: $('pw-current').value, new_password: $('pw-new').value },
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

  // CSV İçe/Dışa Aktarma
  function triggerCsvExport() {
    const params = buildCustomerQueryParams(false);
    window.location.href = `/api/customers/export/csv?${params.toString()}`;
  }
  function triggerInvExport() {
    const params = buildMaterialParams();
    window.location.href = `/api/materials/export/csv?${params.toString()}`;
  }

  $('csv-export-btn').addEventListener('click', triggerCsvExport);
  $('mobile-csv-export-btn').addEventListener('click', () => {
    closeMobileSidebar();
    triggerCsvExport();
  });
  $('inv-export-btn').addEventListener('click', triggerInvExport);
  $('mobile-inv-export-btn').addEventListener('click', () => {
    closeMobileSidebar();
    triggerInvExport();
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
      await refreshCurrentContext();
    } catch (err) {
      toast(err.message, true);
    } finally {
      e.target.value = '';
    }
  });

  // Klavye kısayolları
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
      if (state.module === 'inventory') {
        $('inv-search-input').focus();
      } else if (state.module === 'products') {
        $('prod-search-input').focus();
      } else {
        if (state.module === 'home') switchModule('customers');
        else if (state.view === 'reminders') navigateToView('all');
        setTimeout(() => $('search-input').focus(), 60);
      }
    }
  });

  // =========================================================================
  // SABUN ÜRETİMİ & REÇETE HESAPLAYICI MODÜLÜ
  // =========================================================================
  const KOH_FACTOR = 1.4025;

  const OIL_PRESETS = [
    { name: 'Zeytinyağı', sap: 0.135 },
    { name: 'Hindistan Cevizi Yağı', sap: 0.183 },
    { name: 'Defne Yağı', sap: 0.141 },
    { name: 'Hint Yağı', sap: 0.128 },
    { name: 'Shea Yağı', sap: 0.128 },
    { name: 'Kakao Yağı', sap: 0.137 },
    { name: 'Palm Yağı', sap: 0.142 },
    { name: 'Ayçiçek Yağı', sap: 0.135 },
    { name: 'Tatlı Badem Yağı', sap: 0.136 },
    { name: 'Avokado Yağı', sap: 0.133 },
    { name: 'Kanola Yağı', sap: 0.133 },
    { name: 'Balmumu', sap: 0.069 },
    { name: 'Özel Yağ', sap: 0.135 },
  ];

  const MATERIAL_KIND_LABELS = {
    oil: 'Yağ / Mum',
    lye: 'Kostik / Alkali',
    fragrance: 'Esans & Uçucu Yağ',
    additive: 'Renklendirici / Aktif / Mineral',
    packaging: 'Ambalaj & Etiket',
    general: 'Genel',
  };

  const ADDITIVE_CATEGORY_OPTIONS = [
    'Uçucu (Aromatik) Yağlar',
    'Doğal Sabun Esansları',
    'Sabun Parfümleri',
    'Lüks Sabun Parfümleri',
    'Mikalar',
    'Neon Pigmentler',
    'Bitki Tozları',
    'Bitki Ekstraktları',
    'Hayvansal Sütler',
    'Vitaminler',
    'Jel Mineraller',
    'Kristal Mineraller',
  ];

  // =========================================================================
  // Ham Madde & Ambalaj Kategori Yönetimi Modalı (Hiyerarşik)
  // =========================================================================
  function populateMatCatParentSelect(excludeCatId = null, selectedParentId = '') {
    const sel = $('mat-cat-parent-select');
    if (!sel) return;
    const excluded = excludeCatId ? getCatDescendantIds(excludeCatId) : new Set();
    sel.innerHTML = '<option value="">— Ana Grup (En Üst Seviye) —</option>';
    (state.materialCategories || []).forEach((c) => {
      if (excluded.has(c.id)) return;
      if (c.depth >= 2) return; // En fazla 3 seviye (Ana Grup > Alt Kategori > Detay Kategori)
      const opt = document.createElement('option');
      opt.value = String(c.id);
      opt.textContent = c.depth === 0 ? c.name : `  ↳ ${c.full_path.replace(/ > /g, ' › ')}`;
      sel.appendChild(opt);
    });
    sel.value = selectedParentId ? String(selectedParentId) : '';
  }

  function resetMatCatForm(presetParentId = '') {
    $('mat-cat-edit-id').value = '';
    $('mat-cat-name-input').value = '';
    populateMatCatParentSelect(null, presetParentId);
    const parent = presetParentId ? getCatById(presetParentId) : null;
    $('mat-cat-kind-select').value = parent ? parent.kind : 'general';
    $('mat-cat-color-input').value = parent ? parent.color || '#0f766e' : '#0f766e';
    $('save-mat-cat-btn').textContent = '+ Ekle';
    $('cancel-mat-cat-edit-btn').classList.add('hidden');
  }

  async function openMatCategoryModal() {
    closeMobileSidebar();
    try {
      state.materialCategories = await api('/api/material-categories');
      ensureDefaultExpandedCategories();
      resetMatCatForm();
      renderMatCategoryManageList();
      $('mat-category-modal').classList.remove('hidden');
      setTimeout(() => $('mat-cat-name-input').focus(), 40);
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderMatCategoryManageList() {
    const wrap = $('mat-cat-manage-list');
    const cats = state.materialCategories || [];
    if (!cats.length) {
      wrap.innerHTML = '<div style="font-size:13px; color:var(--text-muted);">Henüz kayıtlı kategori yok.</div>';
      return;
    }

    wrap.innerHTML = cats
      .map((c) => {
        const depthCls = `depth-${Math.min(c.depth || 0, 2)}`;
        const canAddSub = (c.depth || 0) < 2;
        const parentHint = c.depth >= 2 && c.parent_name ? `${c.parent_name} • ` : '';
        return `
          <div class="cat-manage-item ${depthCls}">
            <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
              <span class="tag-dot" style="background:${escapeHtml(c.color)}"></span>
              <div style="min-width:0;">
                <div style="font-weight:${c.depth === 0 ? '700' : '600'}; font-size:${c.depth === 0 ? '13.5px' : '13px'};">
                  ${escapeHtml(c.name)}
                  <span style="font-size:11.5px; color:var(--text-muted); font-weight:500;">(${c.material_count ?? 0})</span>
                </div>
                <div class="cell-sub">${escapeHtml(parentHint)}${escapeHtml(MATERIAL_KIND_LABELS[c.kind] || c.kind)}</div>
              </div>
            </div>
            <div class="cat-manage-actions">
              ${
                canAddSub
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-add-sub-cat="${c.id}" title="Bu kategoriye alt kategori ekle">+ Alt</button>`
                  : ''
              }
              <button type="button" class="btn btn-ghost btn-sm" data-edit-mat-cat="${c.id}">Düzenle</button>
              <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-del-mat-cat="${c.id}">Sil</button>
            </div>
          </div>
        `;
      })
      .join('');

    wrap.querySelectorAll('[data-add-sub-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const parentId = Number(btn.dataset.addSubCat);
        resetMatCatForm(parentId);
        $('mat-cat-name-input').focus();
      });
    });

    wrap.querySelectorAll('[data-edit-mat-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = getCatById(btn.dataset.editMatCat);
        if (!cat) return;
        $('mat-cat-edit-id').value = String(cat.id);
        populateMatCatParentSelect(cat.id, cat.parent_id || '');
        $('mat-cat-name-input').value = cat.name;
        $('mat-cat-kind-select').value = cat.kind;
        $('mat-cat-color-input').value = cat.color || '#0f766e';
        $('save-mat-cat-btn').textContent = 'Güncelle';
        $('cancel-mat-cat-edit-btn').classList.remove('hidden');
        $('mat-cat-name-input').focus();
      });
    });

    wrap.querySelectorAll('[data-del-mat-cat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cat = getCatById(btn.dataset.delMatCat);
        const childCount = cat ? getCatChildren(cat.id).length : 0;
        const msg = childCount
          ? `"${cat.name}" kategorisini ve altındaki ${childCount} alt kategoriyi silmek istiyor musunuz? (Mevcut ham madde kayıtları silinmez.)`
          : `"${cat ? cat.name : 'Bu'}" kategorisini silmek istiyor musunuz? (Mevcut ham madde kayıtları silinmez.)`;
        if (!confirm(msg)) return;
        try {
          await api(`/api/material-categories/${btn.dataset.delMatCat}`, { method: 'DELETE' });
          toast('Kategori silindi.');
          state.materialCategories = await api('/api/material-categories');
          if (state.invCategoryId && !getCatById(state.invCategoryId)) state.invCategoryId = null;
          resetMatCatForm();
          renderMatCategoryManageList();
          renderSidebarInvCategories();
          renderInvCategoryExplorer();
          populateInvCategoryFilterSelect();
          populateMaterialCategoryPicker();
          if (state.module === 'inventory') await loadMaterials();
          if (state.module === 'soap') await initSoapModule();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  $('mat-cat-parent-select').addEventListener('change', (e) => {
    if ($('mat-cat-edit-id').value) return;
    const parent = getCatById(e.target.value);
    if (parent) {
      $('mat-cat-kind-select').value = parent.kind;
      $('mat-cat-color-input').value = parent.color || '#0f766e';
    }
  });

  $('open-mat-cat-modal-btn').addEventListener('click', openMatCategoryModal);
  $('soap-open-mat-cat-btn').addEventListener('click', openMatCategoryModal);
  $('mf-open-cat-btn').addEventListener('click', openMatCategoryModal);
  $('close-mat-cat-modal-btn').addEventListener('click', () => $('mat-category-modal').classList.add('hidden'));
  $('cancel-mat-cat-edit-btn').addEventListener('click', () => resetMatCatForm());

  $('mat-cat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = $('mat-cat-edit-id').value;
    const rawParent = $('mat-cat-parent-select').value;
    const payload = {
      name: $('mat-cat-name-input').value.trim(),
      parent_id: rawParent ? Number(rawParent) : null,
      kind: $('mat-cat-kind-select').value,
      color: $('mat-cat-color-input').value,
    };
    if (!payload.name) return;

    try {
      let savedCat;
      if (editId) {
        savedCat = await api(`/api/material-categories/${editId}`, { method: 'PATCH', body: payload });
        toast('Kategori güncellendi.');
      } else {
        savedCat = await api('/api/material-categories', { method: 'POST', body: payload });
        toast('Yeni kategori eklendi.');
      }
      state.materialCategories = await api('/api/material-categories');
      if (savedCat && savedCat.parent_id) {
        state.invExpandedCatIds.add(savedCat.parent_id);
      }
      resetMatCatForm();
      renderMatCategoryManageList();
      renderSidebarInvCategories();
      renderInvCategoryExplorer();
      populateInvCategoryFilterSelect();
      populateMaterialCategoryPicker(savedCat ? savedCat.id : null);
      if (state.module === 'inventory') await loadMaterials();
      if (state.module === 'soap') await initSoapModule();
    } catch (err) {
      toast(err.message, true);
    }
  });

  const soapState = {
    initialized: false,
    materialsCache: [],
    batches: [],
    batchCategoryFilter: '',
    oils: [],
    additives: [],
  };

  function unitCostToPerKg(material) {
    if (!material) return 0;
    const cost = Number(material.unit_cost || 0);
    const u = String(material.unit || '').toLowerCase();
    if (u === 'gr') return round2(cost * 1000);
    if (u === 'ton') return round2(cost / 1000);
    return round2(cost);
  }

  function round2(n) {
    return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
  }

  function loadDefaultSoapRecipe() {
    $('soap-batch-name').value = 'Zeytinyağlı Doğal Sabun';
    $('soap-category').value = 'Zeytinyağlı / Doğal';
    $('soap-lye-type').value = 'NaOH';
    $('soap-superfat').value = '5';
    $('soap-water-pct').value = '33';
    $('soap-cure-loss').value = '12';
    $('soap-bar-weight').value = '100';
    $('soap-lye-material').value = '';
    $('soap-lye-cost').value = '0';
    $('soap-notes').value = '';
    $('soap-deduct-stock').checked = false;

    soapState.oils = [
      { name: 'Zeytinyağı', category: 'Sıvı Yağlar', grams: 700, sap_naoh: 0.135, material_id: null, unit_cost_per_kg: 0 },
      { name: 'Hindistan Cevizi Yağı', category: 'Katı Yağlar', grams: 200, sap_naoh: 0.183, material_id: null, unit_cost_per_kg: 0 },
      { name: 'Hint Yağı', category: 'Sıvı Yağlar', grams: 100, sap_naoh: 0.128, material_id: null, unit_cost_per_kg: 0 },
    ];
    soapState.additives = [
      { name: 'Lavanta Uçucu Yağı', category: 'Uçucu (Aromatik) Yağlar', grams: 30, material_id: null, unit_cost_per_kg: 0 },
    ];
    renderSoapInputs();
    recalcSoap();
  }

  async function initSoapModule() {
    try {
      const catQuery = soapState.batchCategoryFilter
        ? `?category=${encodeURIComponent(soapState.batchCategoryFilter)}`
        : '';
      const [matRes, batchRes] = await Promise.all([
        api('/api/materials'),
        api(`/api/soap/batches${catQuery}`),
      ]);
      soapState.materialsCache = matRes.items || [];
      state.materialCategories = matRes.category_objects || [];
      ensureDefaultExpandedCategories();
      soapState.batches = batchRes.items || [];
      $('mod-count-soap').textContent = soapState.batches.length;

      populateLyeMaterialSelect();
      syncSoapSidebarActive();

      if (!soapState.initialized) {
        soapState.initialized = true;
        loadDefaultSoapRecipe();
      } else {
        renderSoapInputs();
        recalcSoap();
      }
      renderSoapBatches();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function syncSoapSidebarActive() {
    document.querySelectorAll('#sidebar-soap-categories [data-soap-cat]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.soapCat === soapState.batchCategoryFilter);
    });
    if ($('soap-batches-cat-filter')) {
      $('soap-batches-cat-filter').value = soapState.batchCategoryFilter;
    }
  }

  function buildCategorizedStockOptionsHtml(selectedId, preferredKinds = [], emptyLabel = 'Stok bağlantısı yok') {
    const preferred = [];
    const otherRaw = [];
    const packaging = [];
    const wantsLye = preferredKinds.includes('lye');
    const sorted = [...soapState.materialsCache].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'tr')
    );
    sorted.forEach((m) => {
      const kind = m.category_kind || 'general';
      const isLyeByName = wantsLye && /\b(naoh|koh)\b|hidroksit|kostik/i.test(m.name || '');
      if (preferredKinds.includes(kind) || isLyeByName) preferred.push(m);
      else if (kind === 'packaging') packaging.push(m);
      else otherRaw.push(m);
    });

    const optHtml = (m) => {
      const sel = selectedId && Number(selectedId) === m.id ? 'selected' : '';
      const shortCat = m.category_name || m.category || '';
      const catTag = shortCat ? ` [${escapeHtml(shortCat)}]` : '';
      return `<option value="${m.id}" ${sel}>${escapeHtml(m.name)}${catTag} (${formatNumber(m.quantity, 3)} ${escapeHtml(m.unit)})</option>`;
    };

    const parts = [`<option value="">${escapeHtml(emptyLabel)}</option>`];
    if (preferred.length) {
      const groupTitle = preferredKinds.includes('oil')
        ? 'Önerilen: Yağlar & Mumlar'
        : preferredKinds.includes('lye')
          ? 'Önerilen: Kostik / Alkali'
          : 'Önerilen: Esans, Renklendirici & Aktifler';
      parts.push(`<optgroup label="${groupTitle}">${preferred.map(optHtml).join('')}</optgroup>`);
    }
    if (otherRaw.length) {
      parts.push(
        `<optgroup label="${preferred.length ? 'Diğer Hammaddeler' : 'Tüm Hammaddeler'}">${otherRaw.map(optHtml).join('')}</optgroup>`
      );
    }
    if (packaging.length) {
      parts.push(`<optgroup label="Ambalajlar">${packaging.map(optHtml).join('')}</optgroup>`);
    }
    return parts.join('');
  }

  function buildAdditiveCategoryOptionsHtml(selectedVal) {
    const cats = state.materialCategories || [];
    const groups = new Map();

    // Sadece Esans, Uçucu Yağ, Renklendirici, Aktif ve Mineral yapraklarını grupla
    cats
      .filter((c) => ['fragrance', 'additive'].includes(c.kind))
      .forEach((c) => {
        const hasKids = getCatChildren(c.id).length > 0;
        if (hasKids) return; // Yaprak kategorileri göster
        const groupLabel = c.parent_name || c.root_name || 'Esans & Katkılar';
        const optionValue =
          c.depth >= 2 && (c.name === 'Diğer' || c.name === 'Mineraller')
            ? `${c.parent_name} - ${c.name}`
            : c.name;
        if (!groups.has(groupLabel)) groups.set(groupLabel, []);
        groups.get(groupLabel).push({ value: optionValue, label: c.name });
      });

    if (!groups.size) {
      return ADDITIVE_CATEGORY_OPTIONS.map(
        (cat) => `<option value="${escapeHtml(cat)}" ${selectedVal === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`
      ).join('');
    }

    const parts = [];
    let matched = false;
    groups.forEach((items, groupLabel) => {
      const opts = items
        .map((it) => {
          const isSel = selectedVal === it.value || selectedVal === it.label;
          if (isSel) matched = true;
          return `<option value="${escapeHtml(it.value)}" ${isSel ? 'selected' : ''}>${escapeHtml(it.label)}</option>`;
        })
        .join('');
      parts.push(`<optgroup label="${escapeHtml(groupLabel)}">${opts}</optgroup>`);
    });

    if (selectedVal && !matched) {
      parts.unshift(`<option value="${escapeHtml(selectedVal)}" selected>${escapeHtml(selectedVal)}</option>`);
    }
    return parts.join('');
  }

  function populateLyeMaterialSelect() {
    const sel = $('soap-lye-material');
    const prev = sel.value;
    sel.innerHTML = buildCategorizedStockOptionsHtml(prev, ['lye'], 'Stoktan eşleştirme yok');
    if (prev && soapState.materialsCache.some((m) => String(m.id) === prev)) {
      sel.value = prev;
    }
  }

  function renderSoapInputs() {
    const oilsWrap = $('soap-oils-list');
    const totalOil = soapState.oils.reduce((s, o) => s + (Number(o.grams) || 0), 0);

    oilsWrap.innerHTML = soapState.oils
      .map((o, idx) => {
        const pct = totalOil > 0 ? Math.round(((Number(o.grams) || 0) / totalOil) * 100) : 0;
        const presetMatch = OIL_PRESETS.find((p) => p.name === o.name);
        const selectVal = presetMatch ? presetMatch.name : 'Özel Yağ';
        return `
          <div class="soap-ing-row" data-oil-idx="${idx}">
            <div class="field-group">
              <label class="field-label">Yağ (${pct}%)</label>
              <select class="select soap-oil-preset">
                ${OIL_PRESETS.map(
                  (p) => `<option value="${escapeHtml(p.name)}" ${p.name === selectVal ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
                ).join('')}
              </select>
            </div>
            <div class="field-group">
              <label class="field-label">Miktar (g)</label>
              <input type="number" step="any" min="0" class="input soap-oil-grams" value="${o.grams}" />
            </div>
            <div class="field-group">
              <label class="field-label">SAP</label>
              <input type="number" step="0.001" min="0" max="0.5" class="input soap-oil-sap" value="${o.sap_naoh}" />
            </div>
            <div class="field-group">
              <label class="field-label">Stok Eşleştir (Yağlar)</label>
              <select class="select soap-oil-stock">${buildCategorizedStockOptionsHtml(o.material_id, ['oil'])}</select>
            </div>
            <div class="field-group">
              <label class="field-label">₺ / kg</label>
              <input type="number" step="0.01" min="0" class="input soap-oil-cost" value="${o.unit_cost_per_kg}" />
            </div>
            <button type="button" class="btn btn-ghost btn-icon soap-oil-del" title="Yağı kaldır" aria-label="Yağı kaldır">
              <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>
        `;
      })
      .join('');

    oilsWrap.querySelectorAll('.soap-ing-row').forEach((row) => {
      const idx = Number(row.dataset.oilIdx);
      row.querySelector('.soap-oil-preset').addEventListener('change', (e) => {
        const chosen = OIL_PRESETS.find((p) => p.name === e.target.value);
        soapState.oils[idx].name = e.target.value;
        if (chosen) {
          soapState.oils[idx].sap_naoh = chosen.sap;
          row.querySelector('.soap-oil-sap').value = chosen.sap;
        }
        recalcSoap();
      });
      row.querySelector('.soap-oil-grams').addEventListener('input', (e) => {
        soapState.oils[idx].grams = Number(e.target.value || 0);
        recalcSoap();
        updateOilRowPercentages();
      });
      row.querySelector('.soap-oil-sap').addEventListener('input', (e) => {
        soapState.oils[idx].sap_naoh = Number(e.target.value || 0);
        recalcSoap();
      });
      row.querySelector('.soap-oil-stock').addEventListener('change', (e) => {
        const mid = e.target.value ? Number(e.target.value) : null;
        soapState.oils[idx].material_id = mid;
        if (mid) {
          const mat = soapState.materialsCache.find((m) => m.id === mid);
          if (mat && mat.unit_cost > 0) {
            const perKg = unitCostToPerKg(mat);
            soapState.oils[idx].unit_cost_per_kg = perKg;
            row.querySelector('.soap-oil-cost').value = perKg;
          }
        }
        recalcSoap();
      });
      row.querySelector('.soap-oil-cost').addEventListener('input', (e) => {
        soapState.oils[idx].unit_cost_per_kg = Number(e.target.value || 0);
        recalcSoap();
      });
      row.querySelector('.soap-oil-del').addEventListener('click', () => {
        soapState.oils.splice(idx, 1);
        renderSoapInputs();
        recalcSoap();
      });
    });

    const addWrap = $('soap-additives-list');

    if (!soapState.additives.length) {
      addWrap.innerHTML =
        '<div style="font-size:13px; color:var(--text-muted); padding: 4px 0;">İsteğe bağlı olarak esans, uçucu yağ, renklendirici, aktif veya mineral ekleyebilirsiniz.</div>';
    } else {
      addWrap.innerHTML = soapState.additives
        .map(
          (a, idx) => `
          <div class="soap-add-row" data-add-idx="${idx}">
            <div class="field-group">
              <label class="field-label">Esans / Katkı Adı</label>
              <input type="text" class="input soap-add-name" placeholder="Örn. Lavanta Esansı, Yeşil Mika" value="${escapeHtml(a.name)}" />
            </div>
            <div class="field-group">
              <label class="field-label">Kategori</label>
              <select class="select soap-add-cat">
                ${buildAdditiveCategoryOptionsHtml(a.category || 'Uçucu (Aromatik) Yağlar')}
              </select>
            </div>
            <div class="field-group">
              <label class="field-label">Miktar (g)</label>
              <input type="number" step="any" min="0" class="input soap-add-grams" value="${a.grams}" />
            </div>
            <div class="field-group">
              <label class="field-label">Stok Eşleştir (Esans &amp; Katkı)</label>
              <select class="select soap-add-stock">${buildCategorizedStockOptionsHtml(a.material_id, ['fragrance', 'additive'])}</select>
            </div>
            <div class="field-group">
              <label class="field-label">₺ / kg</label>
              <input type="number" step="0.01" min="0" class="input soap-add-cost" value="${a.unit_cost_per_kg}" />
            </div>
            <button type="button" class="btn btn-ghost btn-icon soap-add-del" title="Katkıyı kaldır" aria-label="Katkıyı kaldır">
              <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>
        `
        )
        .join('');

      addWrap.querySelectorAll('[data-add-idx]').forEach((row) => {
        const idx = Number(row.dataset.addIdx);
        row.querySelector('.soap-add-name').addEventListener('input', (e) => {
          soapState.additives[idx].name = e.target.value;
        });
        row.querySelector('.soap-add-cat').addEventListener('change', (e) => {
          soapState.additives[idx].category = e.target.value;
        });
        row.querySelector('.soap-add-grams').addEventListener('input', (e) => {
          soapState.additives[idx].grams = Number(e.target.value || 0);
          recalcSoap();
        });
        row.querySelector('.soap-add-stock').addEventListener('change', (e) => {
          const mid = e.target.value ? Number(e.target.value) : null;
          soapState.additives[idx].material_id = mid;
          if (mid) {
            const mat = soapState.materialsCache.find((m) => m.id === mid);
            if (mat) {
              if (!soapState.additives[idx].name) {
                soapState.additives[idx].name = mat.name;
                row.querySelector('.soap-add-name').value = mat.name;
              }
              const catVal =
                mat.category_depth >= 2 && (mat.category_name === 'Diğer' || mat.category_name === 'Mineraller')
                  ? `${mat.category_parent_name} - ${mat.category_name}`
                  : mat.category_name || mat.category;
              const catSel = row.querySelector('.soap-add-cat');
              if (catVal && Array.from(catSel.options).some((opt) => opt.value === catVal)) {
                soapState.additives[idx].category = catVal;
                catSel.value = catVal;
              }
              if (mat.unit_cost > 0) {
                const perKg = unitCostToPerKg(mat);
                soapState.additives[idx].unit_cost_per_kg = perKg;
                row.querySelector('.soap-add-cost').value = perKg;
              }
            }
          }
          recalcSoap();
        });
        row.querySelector('.soap-add-cost').addEventListener('input', (e) => {
          soapState.additives[idx].unit_cost_per_kg = Number(e.target.value || 0);
          recalcSoap();
        });
        row.querySelector('.soap-add-del').addEventListener('click', () => {
          soapState.additives.splice(idx, 1);
          renderSoapInputs();
          recalcSoap();
        });
      });
    }
  }

  function updateOilRowPercentages() {
    const totalOil = soapState.oils.reduce((s, o) => s + (Number(o.grams) || 0), 0);
    $('soap-oils-list')
      .querySelectorAll('.soap-ing-row')
      .forEach((row) => {
        const idx = Number(row.dataset.oilIdx);
        const pct = totalOil > 0 ? Math.round(((Number(soapState.oils[idx].grams) || 0) / totalOil) * 100) : 0;
        const lbl = row.querySelector('.field-label');
        if (lbl) lbl.textContent = `Yağ (${pct}%)`;
      });
  }

  function computeSoapNumbers() {
    const lyeType = $('soap-lye-type').value;
    const superfatPct = Math.max(0, Number($('soap-superfat').value || 0));
    const waterPct = Math.max(0, Number($('soap-water-pct').value || 0));
    const cureLossPct = Math.max(0, Math.min(80, Number($('soap-cure-loss').value || 0)));
    const barWeight = Math.max(1, Number($('soap-bar-weight').value || 100));
    const lyeCostPerKg = Math.max(0, Number($('soap-lye-cost').value || 0));

    const totalOilG = round2(soapState.oils.reduce((s, o) => s + Math.max(0, Number(o.grams) || 0), 0));
    const additivesG = round2(soapState.additives.reduce((s, a) => s + Math.max(0, Number(a.grams) || 0), 0));

    const factor = lyeType === 'KOH' ? KOH_FACTOR : 1.0;
    const rawLye = soapState.oils.reduce(
      (s, o) => s + Math.max(0, Number(o.grams) || 0) * Math.max(0, Number(o.sap_naoh) || 0) * factor,
      0
    );
    const lyeG = round2(rawLye * (1 - superfatPct / 100));
    const waterG = round2(totalOilG * (waterPct / 100));
    const wetWeightG = round2(totalOilG + lyeG + waterG + additivesG);
    const curedWeightG = round2(wetWeightG * (1 - cureLossPct / 100));
    const barCount = Math.floor(curedWeightG / barWeight);
    const remainderG = round2(curedWeightG - barCount * barWeight);

    const oilCost = soapState.oils.reduce(
      (s, o) => s + (Math.max(0, Number(o.grams) || 0) / 1000) * Math.max(0, Number(o.unit_cost_per_kg) || 0),
      0
    );
    const addCost = soapState.additives.reduce(
      (s, a) => s + (Math.max(0, Number(a.grams) || 0) / 1000) * Math.max(0, Number(a.unit_cost_per_kg) || 0),
      0
    );
    const lyeCost = (lyeG / 1000) * lyeCostPerKg;
    const totalCost = round2(oilCost + addCost + lyeCost);
    const costPerBar = barCount > 0 ? round2(totalCost / barCount) : 0;

    return {
      lyeType,
      superfatPct,
      waterPct,
      cureLossPct,
      barWeight,
      lyeCostPerKg,
      totalOilG,
      additivesG,
      lyeG,
      waterG,
      wetWeightG,
      curedWeightG,
      barCount,
      remainderG,
      totalCost,
      costPerBar,
    };
  }

  function recalcSoap() {
    const r = computeSoapNumbers();
    $('soap-oils-subtitle').textContent = `Toplam ${formatNumber(r.totalOilG, 1)} g (${formatNumber(r.totalOilG / 1000, 2)} kg)`;
    $('soap-additives-subtitle').textContent = `Toplam ${formatNumber(r.additivesG, 1)} g`;

    $('soap-out-bars').textContent = `${formatNumber(r.barCount, 0)} kalıp`;
    $('soap-out-bars-sub').textContent =
      `${formatNumber(r.barWeight, 0)} g / kalıp` + (r.remainderG > 0 ? ` (+${formatNumber(r.remainderG, 0)} g artan)` : '');

    $('soap-out-cured').textContent =
      r.curedWeightG >= 1000 ? `${formatNumber(r.curedWeightG / 1000, 2)} kg` : `${formatNumber(r.curedWeightG, 1)} g`;
    $('soap-out-wet').textContent =
      `Yaş (Döküm): ${formatNumber(r.wetWeightG, 1)} g (${formatNumber(r.wetWeightG / 1000, 2)} kg)`;

    $('soap-sum-oils').textContent = `${formatNumber(r.totalOilG, 1)} g`;
    $('soap-sum-lye-label').textContent = `Gerekli Kostik (${r.lyeType})`;
    $('soap-sum-lye').textContent = `${formatNumber(r.lyeG, 2)} g`;
    $('soap-sum-water').textContent = `${formatNumber(r.waterG, 1)} g`;
    $('soap-sum-additives').textContent = `${formatNumber(r.additivesG, 1)} g`;
    $('soap-sum-cost').textContent = formatCurrency(r.totalCost);
    $('soap-sum-cost-bar').textContent = `${formatCurrency(r.costPerBar)} / kalıp`;
  }

  function scaleRecipeToTargetBars() {
    const targetBars = Number($('soap-scale-bars').value || 0);
    if (!targetBars || targetBars <= 0) {
      toast('Lütfen hedef kalıp adedi girin (ör. 50).', true);
      return;
    }
    const current = computeSoapNumbers();
    if (current.curedWeightG <= 0) {
      toast('Ölçeklemek için önce en az bir yağ miktarı girin.', true);
      return;
    }
    const targetCuredG = targetBars * current.barWeight;
    const multiplier = targetCuredG / current.curedWeightG;

    soapState.oils.forEach((o) => {
      o.grams = round2((Number(o.grams) || 0) * multiplier);
    });
    soapState.additives.forEach((a) => {
      a.grams = round2((Number(a.grams) || 0) * multiplier);
    });
    renderSoapInputs();
    recalcSoap();
    toast(`Reçete ${targetBars} kalıp (${formatNumber(targetCuredG / 1000, 2)} kg net sabun) için ölçeklendi.`);
  }

  function renderSoapBatches() {
    const container = $('soap-batches-container');
    $('soap-batches-count').textContent = `${soapState.batches.length} kayıt`;
    if (!soapState.batchCategoryFilter) {
      $('mod-count-soap').textContent = soapState.batches.length;
    }

    if (!soapState.batches.length) {
      container.innerHTML = soapState.batchCategoryFilter
        ? '<div class="feed-empty">Bu sabun kategorisinde kayıtlı üretim bulunamadı.</div>'
        : '<div class="feed-empty">Henüz kayıtlı sabun üretimi yok. Yukarıdaki hesaplayıcıdan ilk reçetenizi kaydedin.</div>';
      return;
    }

    container.innerHTML = `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Parti / Reçete</th>
              <th>Hammaddeler</th>
              <th>Çıkan Sabun</th>
              <th>Maliyet</th>
              <th>İşlem</th>
            </tr>
          </thead>
          <tbody>
            ${soapState.batches
              .map(
                (b) => `
                <tr>
                  <td>
                    <div style="font-weight:600;">${escapeHtml(b.name)}</div>
                    <div style="display:flex; gap:5px; flex-wrap:wrap; margin-top:4px;">
                      ${b.category ? `<span class="tag-chip">${escapeHtml(b.category)}</span>` : ''}
                      ${b.deducted_from_stock ? '<span class="tag-chip movement-pill-in">Stoktan düşüldü</span>' : ''}
                    </div>
                    <div class="cell-sub tabular" style="margin-top:3px;">${formatDateTime(b.created_at)} • ${escapeHtml(b.lye_type)} • SF %${b.superfat_pct}</div>
                  </td>
                  <td class="tabular">
                    <div>Yağ: <strong>${formatNumber(b.total_oil_g, 1)} g</strong></div>
                    <div class="cell-sub">${escapeHtml(b.lye_type)}: ${formatNumber(b.lye_g, 2)} g • Su: ${formatNumber(b.water_g, 1)} g</div>
                  </td>
                  <td class="tabular">
                    <div><strong>${formatNumber(b.bar_count, 0)} kalıp</strong> (${formatNumber(b.bar_weight_g, 0)} g)</div>
                    <div class="cell-sub">Net: ${formatNumber(b.cured_weight_g, 1)} g • Yaş: ${formatNumber(b.wet_weight_g, 1)} g</div>
                  </td>
                  <td class="tabular">
                    <div><strong>${formatCurrency(b.total_cost)}</strong></div>
                    <div class="cell-sub">${formatCurrency(b.cost_per_bar)} / kalıp</div>
                  </td>
                  <td>
                    <div class="stock-qty-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-load-batch="${b.id}">Yükle</button>
                      <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-delete-batch="${b.id}">Sil</button>
                    </div>
                  </td>
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('[data-load-batch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const batch = soapState.batches.find((x) => x.id === Number(btn.dataset.loadBatch));
        if (!batch) return;
        $('soap-batch-name').value = batch.name;
        if (batch.category) $('soap-category').value = batch.category;
        $('soap-lye-type').value = batch.lye_type;
        $('soap-superfat').value = batch.superfat_pct;
        $('soap-water-pct').value = batch.water_pct;
        $('soap-cure-loss').value = batch.cure_loss_pct;
        $('soap-bar-weight').value = batch.bar_weight_g;
        $('soap-notes').value = batch.notes || '';
        $('soap-deduct-stock').checked = false;

        const ings = Array.isArray(batch.ingredients) ? batch.ingredients : [];
        soapState.oils = ings
          .filter((i) => i.role === 'oil')
          .map((i) => ({
            name: i.name,
            category: i.category || 'Yağlar',
            grams: Number(i.grams || 0),
            sap_naoh: Number(i.sap_naoh || 0.135),
            material_id: i.material_id || null,
            unit_cost_per_kg: Number(i.unit_cost_per_kg || 0),
          }));
        soapState.additives = ings
          .filter((i) => i.role === 'additive')
          .map((i) => ({
            name: i.name,
            category: i.category || 'Doğal Sabun Esansları',
            grams: Number(i.grams || 0),
            material_id: i.material_id || null,
            unit_cost_per_kg: Number(i.unit_cost_per_kg || 0),
          }));
        renderSoapInputs();
        recalcSoap();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        toast(`"${batch.name}" hesaplayıcıya yüklendi.`);
      });
    });

    container.querySelectorAll('[data-delete-batch]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Bu sabun üretim kaydını silmek istiyor musunuz?')) return;
        try {
          await api(`/api/soap/batches/${btn.dataset.deleteBatch}`, { method: 'DELETE' });
          toast('Üretim kaydı silindi.');
          await initSoapModule();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  // Sabun kategorisi filtreleri (hem sol menü hem kart başlığı)
  document.querySelectorAll('#sidebar-soap-categories [data-soap-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      soapState.batchCategoryFilter = btn.dataset.soapCat;
      closeMobileSidebar();
      initSoapModule();
    });
  });

  $('soap-batches-cat-filter').addEventListener('change', (e) => {
    soapState.batchCategoryFilter = e.target.value;
    initSoapModule();
  });

  // Sabun hesaplayıcı olayları
  ['soap-lye-type', 'soap-superfat', 'soap-water-pct', 'soap-cure-loss', 'soap-bar-weight', 'soap-lye-cost'].forEach(
    (id) => {
      $(id).addEventListener('input', recalcSoap);
      $(id).addEventListener('change', recalcSoap);
    }
  );

  $('soap-lye-material').addEventListener('change', (e) => {
    const mid = e.target.value ? Number(e.target.value) : null;
    if (mid) {
      const mat = soapState.materialsCache.find((m) => m.id === mid);
      if (mat && mat.unit_cost > 0) {
        $('soap-lye-cost').value = unitCostToPerKg(mat);
      }
    }
    recalcSoap();
  });

  $('soap-add-oil-btn').addEventListener('click', () => {
    soapState.oils.push({ name: 'Zeytinyağı', category: 'Yağlar', grams: 100, sap_naoh: 0.135, material_id: null, unit_cost_per_kg: 0 });
    renderSoapInputs();
    recalcSoap();
  });

  $('soap-add-additive-btn').addEventListener('click', () => {
    soapState.additives.push({ name: '', category: 'Doğal Sabun Esansları', grams: 15, material_id: null, unit_cost_per_kg: 0 });
    renderSoapInputs();
    recalcSoap();
  });

  $('soap-reset-btn').addEventListener('click', () => {
    loadDefaultSoapRecipe();
    toast('Varsayılan reçete yüklendi.');
  });

  $('soap-scale-btn').addEventListener('click', scaleRecipeToTargetBars);

  $('soap-save-batch-btn').addEventListener('click', async () => {
    const name = $('soap-batch-name').value.trim();
    if (!name) {
      toast('Parti / Reçete adı zorunludur.', true);
      return;
    }
    const validOils = soapState.oils
      .filter((o) => Number(o.grams) > 0)
      .map((o) => ({
        role: 'oil',
        category: 'Yağlar',
        name: o.name || 'Yağ',
        grams: Number(o.grams),
        sap_naoh: Number(o.sap_naoh || 0),
        material_id: o.material_id || null,
        unit_cost_per_kg: Number(o.unit_cost_per_kg || 0),
      }));
    if (!validOils.length) {
      toast('En az bir adet yağ miktarı girmelisiniz.', true);
      return;
    }
    const validAdds = soapState.additives
      .filter((a) => Number(a.grams) > 0 && (a.name || '').trim())
      .map((a) => ({
        role: 'additive',
        category: a.category || 'Doğal Sabun Esansları',
        name: a.name.trim(),
        grams: Number(a.grams),
        sap_naoh: 0,
        material_id: a.material_id || null,
        unit_cost_per_kg: Number(a.unit_cost_per_kg || 0),
      }));

    const payload = {
      name,
      category: $('soap-category').value,
      lye_type: $('soap-lye-type').value,
      superfat_pct: Number($('soap-superfat').value || 5),
      water_pct: Number($('soap-water-pct').value || 33),
      cure_loss_pct: Number($('soap-cure-loss').value || 12),
      bar_weight_g: Number($('soap-bar-weight').value || 100),
      lye_material_id: $('soap-lye-material').value ? Number($('soap-lye-material').value) : null,
      lye_cost_per_kg: Number($('soap-lye-cost').value || 0),
      ingredients: [...validOils, ...validAdds],
      deduct_from_stock: $('soap-deduct-stock').checked,
      notes: $('soap-notes').value.trim(),
    };

    const btn = $('soap-save-batch-btn');
    btn.disabled = true;
    try {
      const saved = await api('/api/soap/batches', { method: 'POST', body: payload });
      toast(
        saved.deducted_from_stock
          ? `"${saved.name}" kaydedildi ve eşleşen hammaddeler stoktan düşüldü!`
          : `"${saved.name}" üretim kaydı oluşturuldu.`
      );
      $('soap-deduct-stock').checked = false;
      await initSoapModule();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  // =========================================================================
  // SATIŞ ÜRÜNLERİ MODÜLÜ (4 Seviyeli Kategori + Reçete/BOM + Ham Madde Stok Senkronizasyonu)
  // =========================================================================
  const PROD_ACTION_LABELS = {
    produce: 'Üretim (+)',
    sale: 'Satış (-)',
    return_materials: 'İptal / İade',
    adjust: 'Sayım Düzeltme',
  };

  function getProdCatById(id) {
    if (id === null || id === undefined || id === '') return null;
    const num = Number(id);
    return (state.productCategories || []).find((c) => c.id === num) || null;
  }

  function getProdCatChildren(parentId = null) {
    const pid = parentId === null || parentId === undefined || parentId === '' ? null : Number(parentId);
    return (state.productCategories || []).filter((c) => (c.parent_id ?? null) === pid);
  }

  function getProdCatAncestors(catId) {
    const chain = [];
    let curr = getProdCatById(catId);
    let guard = 0;
    while (curr && guard < 12) {
      chain.unshift(curr);
      curr = curr.parent_id ? getProdCatById(curr.parent_id) : null;
      guard += 1;
    }
    return chain;
  }

  function getProdCatDescendantIds(catId) {
    const ids = new Set();
    const queue = [Number(catId)];
    while (queue.length) {
      const curId = queue.shift();
      if (ids.has(curId)) continue;
      ids.add(curId);
      getProdCatChildren(curId).forEach((ch) => queue.push(ch.id));
    }
    return ids;
  }

  function ensureDefaultExpandedProdCategories() {
    if (state.prodExpandedInitialized) return;
    const roots = getProdCatChildren(null);
    if (!roots.length) return;
    roots.forEach((r) => state.prodExpandedCatIds.add(r.id));
    state.prodExpandedInitialized = true;
  }

  function selectProdCategory(catId, { fromSidebar = false } = {}) {
    const nextId = catId ? Number(catId) : null;
    state.prodCategoryId = nextId;
    if (nextId) {
      getProdCatAncestors(nextId).forEach((anc) => state.prodExpandedCatIds.add(anc.id));
      if (getProdCatChildren(nextId).length) state.prodExpandedCatIds.add(nextId);
    }
    if (fromSidebar) closeMobileSidebar();
    loadProducts();
  }

  function buildProductParams() {
    const params = new URLSearchParams();
    if (state.prodQ.trim()) params.set('q', state.prodQ.trim());
    if (state.prodCategoryId) params.set('category_id', String(state.prodCategoryId));
    if (state.prodStockState) params.set('stock_state', state.prodStockState);
    params.set('sort', state.prodSort);
    return params;
  }

  function convertIngQtyJs(qty, ingUnit, matUnit) {
    const uIn = String(ingUnit || '').trim().toLowerCase();
    const uMat = String(matUnit || '').trim().toLowerCase();
    if (uIn === uMat) return Number(qty || 0);
    const toGrams = {
      gr: 1,
      g: 1,
      kg: 1000,
      ton: 1000000,
      ml: 1,
      litre: 1000,
      lt: 1000,
      l: 1000,
    };
    if (uIn in toGrams && uMat in toGrams) {
      return (Number(qty || 0) * toGrams[uIn]) / toGrams[uMat];
    }
    return null;
  }

  async function ensureMaterialsCacheForBom() {
    const data = await api('/api/materials');
    state.allMaterialsCache = data.items || [];
    if (data.summary) {
      $('mod-count-inventory').textContent = data.summary.total_materials;
    }
    return state.allMaterialsCache;
  }

  function buildBomMaterialOptionsHtml(selectedId) {
    const groups = {
      oil: { label: 'Yağlar & Mumlar', items: [] },
      fragrance: { label: 'Esanslar & Uçucu Yağlar', items: [] },
      additive: { label: 'Renklendirici, Aktif & Mineraller', items: [] },
      general: { label: 'Diğer Hammaddeler', items: [] },
      packaging: { label: 'Ambalajlar', items: [] },
    };
    const sorted = [...(state.allMaterialsCache || [])].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'tr')
    );
    sorted.forEach((m) => {
      const k = m.category_kind === 'lye' ? 'general' : m.category_kind || 'general';
      (groups[k] || groups.general).items.push(m);
    });

    const optHtml = (m) => {
      const sel = selectedId && Number(selectedId) === m.id ? 'selected' : '';
      const shortCat = m.category_name || m.category || '';
      const catTag = shortCat ? ` [${escapeHtml(shortCat)}]` : '';
      return `<option value="${m.id}" ${sel}>${escapeHtml(m.name)}${catTag} (${formatNumber(m.quantity, 3)} ${escapeHtml(m.unit)} • ${formatCurrency(m.unit_cost)}/${escapeHtml(m.unit)})</option>`;
    };

    const parts = ['<option value="">Ham madde veya ambalaj seçin...</option>'];
    ['oil', 'fragrance', 'additive', 'general', 'packaging'].forEach((key) => {
      const grp = groups[key];
      if (grp.items.length) {
        parts.push(`<optgroup label="${grp.label}">${grp.items.map(optHtml).join('')}</optgroup>`);
      }
    });
    return parts.join('');
  }

  async function loadProducts() {
    try {
      const params = buildProductParams();
      const data = await api(`/api/products?${params.toString()}`);
      state.products = data.items || [];
      state.prodSummary = data.summary;
      state.productCategories = data.category_objects || [];
      ensureDefaultExpandedProdCategories();

      if (state.prodCategoryId && !getProdCatById(state.prodCategoryId)) {
        state.prodCategoryId = null;
      }

      const s = data.summary;
      $('mod-count-products').textContent = s.total_products;
      $('prod-count-all').textContent = s.total_products;
      $('prod-count-low').textContent = s.critical_total;
      $('prod-count-out').textContent = s.out_of_stock_count;

      $('prod-stat-total').textContent = s.total_products;
      $('prod-stat-units').textContent = formatNumber(s.total_stock_units, 0);
      $('prod-stat-cost-value').textContent = formatCurrency(s.total_cost_value);
      $('prod-stat-sale-value').textContent = formatCurrency(s.total_sale_value);

      populateProdCategoryFilterSelect();
      renderSidebarProdCategories();
      renderProdCategoryExplorer();
      syncProductsNavActive();

      if (state.module === 'products') {
        const titles = {
          '': 'Satış Ürünleri',
          ok: 'Stokta Olan Ürünler',
          low: 'Kritik / Azalan Ürünler',
          out: 'Stokta Olmayan Ürünler',
        };
        const activeCat = getProdCatById(state.prodCategoryId);
        const baseTitle = titles[state.prodStockState] || 'Satış Ürünleri';
        $('page-title').textContent = activeCat ? activeCat.name : baseTitle;
        const pathLabel = activeCat ? `${activeCat.full_path.replace(/ > /g, ' › ')} • ` : '';
        const filteredSaleVal = state.products.reduce((acc, p) => acc + Number(p.stock_sale_value || 0), 0);
        $('page-subtitle').textContent = `${pathLabel}${data.total} ürün • Satış değeri ${formatCurrency(filteredSaleVal)}`;
      }

      renderProducts();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function populateProdCategoryFilterSelect() {
    const sel = $('prod-category-filter');
    if (!sel) return;
    sel.innerHTML = '<option value="">Tüm Ürün Kategorileri</option>';
    (state.productCategories || []).forEach((c) => {
      const opt = document.createElement('option');
      opt.value = String(c.id);
      const prefix =
        c.depth === 0 ? '' : c.depth === 1 ? '  ↳ ' : c.depth === 2 ? '      ↳ ' : '          • ';
      opt.textContent = `${prefix}${c.name} (${c.product_count ?? 0})`;
      sel.appendChild(opt);
    });
    sel.value = state.prodCategoryId ? String(state.prodCategoryId) : '';
  }

  function renderSidebarProdCategories() {
    const wrap = $('sidebar-prod-categories');
    if (!wrap) return;
    const roots = getProdCatChildren(null);
    if (!roots.length) {
      wrap.innerHTML =
        '<div style="padding: 6px 10px; font-size: 12.5px; color: var(--text-muted);">Kategori yok</div>';
      return;
    }

    function renderNode(cat) {
      const children = getProdCatChildren(cat.id);
      const hasKids = children.length > 0;
      const expanded = state.prodExpandedCatIds.has(cat.id);
      const isActive = state.prodCategoryId === cat.id;
      const dotSize = cat.depth >= 2 ? 'width:6px; height:6px;' : '';

      return `
        <div class="cat-tree-node">
          <div class="cat-tree-row">
            ${
              hasKids
                ? `<button type="button" class="cat-tree-toggle ${expanded ? 'is-expanded' : ''}" data-pcat-toggle="${cat.id}" aria-label="${escapeHtml(cat.name)} alt kategorilerini aç/kapat" aria-expanded="${expanded}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                  </button>`
                : '<span class="cat-tree-toggle-spacer" aria-hidden="true"></span>'
            }
            <button type="button" class="cat-tree-btn depth-${Math.min(cat.depth, 3)} ${isActive ? 'active' : ''}" data-prod-cat-id="${cat.id}" title="${escapeHtml(cat.full_path)}">
              <span class="cat-tree-btn-left">
                <span class="tag-dot" style="background:${escapeHtml(cat.color || '#0f766e')}; ${dotSize}"></span>
                <span class="cat-tree-label">${escapeHtml(cat.name)}</span>
              </span>
              <span class="nav-count">${cat.product_count ?? 0}</span>
            </button>
          </div>
          ${
            hasKids && expanded
              ? `<div class="cat-tree-children">${children.map(renderNode).join('')}</div>`
              : ''
          }
        </div>
      `;
    }

    wrap.innerHTML = `<div class="cat-tree-list">${roots.map(renderNode).join('')}</div>`;

    wrap.querySelectorAll('[data-pcat-toggle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.pcatToggle);
        if (state.prodExpandedCatIds.has(id)) state.prodExpandedCatIds.delete(id);
        else state.prodExpandedCatIds.add(id);
        renderSidebarProdCategories();
      });
    });

    wrap.querySelectorAll('[data-prod-cat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.prodCatId);
        if (state.prodCategoryId === id) {
          selectProdCategory(null, { fromSidebar: true });
        } else {
          selectProdCategory(id, { fromSidebar: true });
        }
      });
    });
  }

  function renderProdCategoryExplorer() {
    const rootWrap = $('prod-root-tabs');
    const crumbWrap = $('prod-cat-breadcrumb');
    const pillsWrap = $('prod-subcat-pills');
    if (!rootWrap || !crumbWrap || !pillsWrap) return;

    const roots = getProdCatChildren(null);
    const activeCat = getProdCatById(state.prodCategoryId);
    const activeAncestors = activeCat ? getProdCatAncestors(activeCat.id) : [];
    const activeRootId = activeAncestors.length ? activeAncestors[0].id : null;
    const totalAll = state.prodSummary?.total_products ?? 0;

    rootWrap.innerHTML = `
      <button type="button" class="cat-root-tab ${!state.prodCategoryId ? 'active' : ''}" data-pexplorer-cat="">
        <span>Tümü</span>
        <span class="cat-root-count">${totalAll}</span>
      </button>
      ${roots
        .map(
          (r) => `
          <button type="button" class="cat-root-tab ${activeRootId === r.id ? 'active' : ''}" data-pexplorer-cat="${r.id}">
            <span class="tag-dot" style="background:${escapeHtml(r.color || '#0f766e')};"></span>
            <span>${escapeHtml(r.name)}</span>
            <span class="cat-root-count">${r.product_count ?? 0}</span>
          </button>
        `
        )
        .join('')}
    `;

    if (activeCat) {
      crumbWrap.classList.remove('hidden');
      crumbWrap.innerHTML = `
        <button type="button" class="cat-crumb-btn" data-pexplorer-cat="">Tümü</button>
        ${activeAncestors
          .map((anc, idx) => {
            const isLast = idx === activeAncestors.length - 1;
            return `
              <span class="cat-crumb-sep">›</span>
              <button type="button" class="cat-crumb-btn ${isLast ? 'is-current' : ''}" ${isLast ? 'disabled' : `data-pexplorer-cat="${anc.id}"`}>${escapeHtml(anc.name)}</button>
            `;
          })
          .join('')}
      `;

      const children = getProdCatChildren(activeCat.id);
      let pillNodes = [];
      let parentBackNode = null;
      if (children.length) {
        pillNodes = children;
      } else if (activeCat.parent_id) {
        parentBackNode = getProdCatById(activeCat.parent_id);
        pillNodes = getProdCatChildren(activeCat.parent_id);
      }

      if (pillNodes.length) {
        pillsWrap.classList.remove('hidden');
        pillsWrap.innerHTML = `
          ${
            parentBackNode
              ? `<button type="button" class="cat-subpill" data-pexplorer-cat="${parentBackNode.id}">
                  <span>Tümü (${escapeHtml(parentBackNode.name)})</span>
                </button>`
              : ''
          }
          ${pillNodes
            .map(
              (n) => `
              <button type="button" class="cat-subpill ${state.prodCategoryId === n.id ? 'active' : ''}" data-pexplorer-cat="${n.id}">
                <span class="tag-dot" style="background:${escapeHtml(n.color || '#0f766e')};"></span>
                <span>${escapeHtml(n.name)}</span>
                <span style="font-size:11px; opacity:0.75;" class="tabular">(${n.product_count ?? 0})</span>
              </button>
            `
            )
            .join('')}
        `;
      } else {
        pillsWrap.classList.add('hidden');
        pillsWrap.innerHTML = '';
      }
    } else {
      crumbWrap.classList.add('hidden');
      crumbWrap.innerHTML = '';
      pillsWrap.classList.add('hidden');
      pillsWrap.innerHTML = '';
    }

    $('prod-category-explorer')
      .querySelectorAll('[data-pexplorer-cat]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.pexplorerCat;
          selectProdCategory(val ? Number(val) : null);
        });
      });
  }

  function syncProductsNavActive() {
    document.querySelectorAll('#products-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('active', !state.prodCategoryId && btn.dataset.prodFilter === state.prodStockState);
    });
    document.querySelectorAll('#products-summary-strip [data-prod-summary]').forEach((tile) => {
      tile.classList.toggle('active', tile.dataset.prodSummary === state.prodStockState);
    });
  }

  function updateProdDisplayToggleUI() {
    if (!$('prod-view-table-btn')) return;
    $('prod-view-table-btn').classList.toggle('active', state.prodDisplayMode === 'table');
    $('prod-view-cards-btn').classList.toggle('active', state.prodDisplayMode === 'cards');
  }

  function renderProductCategoryDisplay(p) {
    if (!p.category && !p.category_name) return '<span style="color:var(--text-muted)">—</span>';
    const leafName = p.category_name || p.category;
    const parts = p.category ? p.category.split(' > ') : [];
    const parentTrail = parts.length > 1 ? parts.slice(0, -1).join(' › ') : '';
    return `
      <div title="${escapeHtml(p.category || leafName)}">
        ${parentTrail ? `<div class="cat-cell-parent">${escapeHtml(parentTrail)}</div>` : ''}
        <span class="tag-chip"><span class="tag-dot" style="background:${escapeHtml(p.category_color || '#0f766e')}"></span>${escapeHtml(leafName)}</span>
      </div>
    `;
  }

  function renderProducts() {
    const container = $('products-container');
    if (!container) return;

    if (!state.products.length) {
      const isFiltered = state.prodQ || state.prodCategoryId || state.prodStockState;
      container.innerHTML = `
        <div class="empty-state">
          <h2>${isFiltered ? 'Eşleşen satış ürünü bulunamadı' : 'Henüz satış ürünü eklenmedi'}</h2>
          <p>${
            isFiltered
              ? 'Arama veya kategori filtresini temizleyerek diğer ürünleri görebilirsiniz.'
              : 'Sabun, şampuan, yağ/balm, renkli kozmetik veya mist ürünlerinizi ekleyin; kullandığı ham maddeleri bağlayarak maliyetini ve ham madde stok düşümlerini otomatik yönetin.'
          }</p>
          <button id="empty-new-product-btn" class="btn btn-primary">+ Yeni Satış Ürünü Ekle</button>
        </div>
      `;
      $('empty-new-product-btn').addEventListener('click', () => openProductModal());
      return;
    }

    if (state.prodDisplayMode === 'cards') {
      container.innerHTML = `
        <div class="cards-grid">
          ${state.products
            .map((p) => {
              const profitCls = p.profit_per_unit >= 0 ? 'prod-profit-pos' : 'prod-profit-neg';
              const ingSummary = p.ingredients.length
                ? `${p.ingredients.length} malzeme (${p.ingredients
                    .slice(0, 2)
                    .map((i) => escapeHtml(i.material_name))
                    .join(', ')}${p.ingredients.length > 2 ? '…' : ''})`
                : 'Reçete eklenmedi';
              return `
                <article class="customer-card" data-product-id="${p.id}">
                  <div class="card-head">
                    <div style="min-width:0;">
                      <div style="font-weight:700; font-size:15px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(p.name)}</div>
                      <div style="display:flex; align-items:flex-end; gap:6px; flex-wrap:wrap; margin-top:4px;">
                        ${renderProductCategoryDisplay(p)}
                        ${p.sku ? `<span class="cell-sub tabular">${escapeHtml(p.sku)}</span>` : ''}
                      </div>
                    </div>
                    <span class="status-badge stock-badge-${p.stock_status}">${STOCK_STATUS_LABELS[p.stock_status]}</span>
                  </div>

                  <div style="display:grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap:8px; padding:10px; background:var(--bg-canvas); border:1px solid var(--border-hairline); border-radius:8px;">
                    <div>
                      <div class="cell-sub">Maliyet</div>
                      <strong class="tabular">${formatCurrency(p.unit_cost)}</strong>
                    </div>
                    <div>
                      <div class="cell-sub">Satış Fiyatı</div>
                      <strong class="tabular">${formatCurrency(p.sale_price)}</strong>
                    </div>
                    <div>
                      <div class="cell-sub">Kâr</div>
                      <strong class="tabular ${profitCls}">${formatCurrency(p.profit_per_unit)}</strong>
                    </div>
                  </div>

                  <div class="card-contact">
                    <div class="tabular">Hazır Stok: <strong>${formatNumber(p.stock_qty, 3)} ${escapeHtml(p.unit)}</strong>${p.max_producible_qty !== null ? ` • Üretilebilir: <strong>${p.max_producible_qty}</strong>` : ''}</div>
                    <div class="cell-sub">${ingSummary}</div>
                  </div>

                  <div class="card-footer">
                    <div class="stock-qty-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-quick-prod-act="${p.id}" data-prod-act="produce">+ Üret</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-quick-prod-act="${p.id}" data-prod-act="sale">Satış</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-quick-prod-act="${p.id}" data-prod-act="return_materials">İade</button>
                    </div>
                    <span class="tabular ${profitCls}" style="font-weight:600;">%${formatNumber(p.profit_margin_pct, 1)}</span>
                  </div>
                </article>
              `;
            })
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
                  <th>Satış Ürünü</th>
                  <th>Kategori</th>
                  <th>Kullanılan Malzemeler</th>
                  <th>Hazır Stok</th>
                  <th>Maliyet / Fiyat</th>
                  <th>Stok &amp; Üretim</th>
                </tr>
              </thead>
              <tbody>
                ${state.products
                  .map((p) => {
                    const profitCls = p.profit_per_unit >= 0 ? 'prod-profit-pos' : 'prod-profit-neg';
                    const ingPreview = p.ingredients.length
                      ? `<strong>${p.ingredients.length} malzeme</strong><div class="cell-sub">${p.ingredients
                          .slice(0, 2)
                          .map((i) => `${escapeHtml(i.material_name)} (${formatNumber(i.quantity, 2)} ${escapeHtml(i.unit)})`)
                          .join(', ')}${p.ingredients.length > 2 ? ` +${p.ingredients.length - 2}` : ''}</div>`
                      : '<span class="cell-sub">Reçete yok</span>';
                    return `
                      <tr data-product-id="${p.id}">
                        <td>
                          <div style="font-weight:600;">${escapeHtml(p.name)}</div>
                          <div class="cell-sub">${escapeHtml(p.sku || '—')}</div>
                        </td>
                        <td>${renderProductCategoryDisplay(p)}</td>
                        <td>${ingPreview}</td>
                        <td class="tabular">
                          <div><strong>${formatNumber(p.stock_qty, 3)}</strong> ${escapeHtml(p.unit)}</div>
                          ${
                            p.max_producible_qty !== null
                              ? `<div class="cell-sub">Ham maddeden maks: ${p.max_producible_qty}</div>`
                              : ''
                          }
                        </td>
                        <td class="tabular">
                          <div><strong>${formatCurrency(p.sale_price)}</strong> <span class="cell-sub">satış</span></div>
                          <div class="cell-sub">Maliyet: ${formatCurrency(p.unit_cost)} • <span class="${profitCls}" style="font-weight:600;">${formatCurrency(p.profit_per_unit)} (%${formatNumber(p.profit_margin_pct, 0)})</span></div>
                        </td>
                        <td>
                          <div class="stock-qty-actions">
                            <button type="button" class="btn btn-primary btn-sm" data-quick-prod-act="${p.id}" data-prod-act="produce" title="Üretim yap ve ham maddeleri stoktan düş">+ Üret</button>
                            <button type="button" class="btn btn-secondary btn-sm" data-quick-prod-act="${p.id}" data-prod-act="sale" title="Satış kaydet">Satış</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-quick-prod-act="${p.id}" data-prod-act="return_materials" title="Üretimi iptal et / ham maddeleri stoğa geri ekle">İade</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }

    container.querySelectorAll('[data-product-id]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        openProductDrawer(Number(el.dataset.productId));
      });
    });

    container.querySelectorAll('[data-quick-prod-act]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const prod = state.products.find((x) => x.id === Number(btn.dataset.quickProdAct));
        if (prod) openProductStockModal(prod, btn.dataset.prodAct);
      });
    });

    syncSelectedHighlights();
  }

  // Satış Ürünü Sağ Split-Pane Detay Paneli
  async function openProductDrawer(productId) {
    try {
      const p = await api(`/api/products/${productId}`);
      $('customer-drawer').classList.add('hidden');
      $('material-drawer').classList.add('hidden');
      state.activeCustomer = null;
      state.activeMaterial = null;
      state.activeProduct = p;
      renderProductDrawer(p);
      $('product-drawer').classList.remove('hidden');
      syncDrawerState();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderProductDrawer(p) {
    $('drawer-product-name').textContent = p.name;
    const catPretty = p.category ? p.category.replace(/ > /g, ' › ') : '';
    $('drawer-product-sub').textContent = [p.sku, catPretty].filter(Boolean).join(' • ') || 'Satış Ürünü';

    const profitCls = p.profit_per_unit >= 0 ? 'prod-profit-pos' : 'prod-profit-neg';
    const body = $('product-drawer-body');
    body.innerHTML = `
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px;">
        <div>
          <div style="font-family:var(--font-display); font-size:26px; font-weight:700; line-height:1.1;" class="tabular">
            ${formatNumber(p.stock_qty, 3)} <span style="font-size:15px; font-weight:600; color:var(--text-secondary);">${escapeHtml(p.unit)}</span>
          </div>
          <div class="cell-sub tabular">
            Satış Fiyatı: <strong>${formatCurrency(p.sale_price)}</strong> • Maliyet: <strong>${formatCurrency(p.unit_cost)}</strong> • Kâr: <strong class="${profitCls}">${formatCurrency(p.profit_per_unit)} (%${formatNumber(p.profit_margin_pct, 1)})</strong>
          </div>
        </div>
        <span class="status-badge stock-badge-${p.stock_status}">${STOCK_STATUS_LABELS[p.stock_status]}</span>
      </div>

      <div class="quick-actions-row">
        <button id="drawer-prod-produce-btn" class="btn btn-primary btn-sm">+ Üretim Yap</button>
        <button id="drawer-prod-sale-btn" class="btn btn-secondary btn-sm">₺ Satış Yap</button>
        <button id="drawer-prod-return-btn" class="btn btn-secondary btn-sm">↩ İptal / Ham Madde İade</button>
        <button id="drawer-prod-adjust-btn" class="btn btn-ghost btn-sm">Sayım</button>
        <button id="drawer-prod-delete-btn" class="btn btn-danger-soft btn-sm">Sil</button>
      </div>

      <div>
        <h3 class="drawer-section-title">Fiyat &amp; Maliyet Özeti</h3>
        <div class="info-grid">
          <div>
            <div class="info-item-label">Kategori</div>
            <div class="info-item-value">${escapeHtml(catPretty || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">SKU</div>
            <div class="info-item-value tabular">${escapeHtml(p.sku || '—')}</div>
          </div>
          <div>
            <div class="info-item-label">Malzeme + Ek Maliyet</div>
            <div class="info-item-value tabular">${formatCurrency(p.materials_cost)} + ${formatCurrency(p.extra_cost)} = <strong>${formatCurrency(p.unit_cost)}</strong></div>
          </div>
          <div>
            <div class="info-item-label">Ham Maddeden Üretilebilir</div>
            <div class="info-item-value tabular">${p.max_producible_qty !== null ? `${p.max_producible_qty} ${escapeHtml(p.unit)}` : 'Reçete eklenmedi'}</div>
          </div>
          <div>
            <div class="info-item-label">Hazır Stok Maliyeti</div>
            <div class="info-item-value tabular">${formatCurrency(p.stock_cost_value)}</div>
          </div>
          <div>
            <div class="info-item-label">Hazır Stok Satış Değeri</div>
            <div class="info-item-value tabular"><strong>${formatCurrency(p.stock_sale_value)}</strong></div>
          </div>
          ${
            p.notes
              ? `<div class="info-item-full"><div class="info-item-label">Açıklama</div><div class="info-item-value">${escapeHtml(p.notes)}</div></div>`
              : ''
          }
        </div>
      </div>

      <div>
        <h3 class="drawer-section-title">Kullanılan Malzemeler / Reçete (${p.ingredients.length})</h3>
        ${
          p.ingredients.length
            ? `
          <div style="overflow-x:auto;">
            <table class="prod-bom-table">
              <thead>
                <tr>
                  <th>Ham Madde / Ambalaj</th>
                  <th>1 Birim İçin</th>
                  <th>Depo Stoku</th>
                  <th style="text-align:right;">Maliyet</th>
                </tr>
              </thead>
              <tbody>
                ${p.ingredients
                  .map(
                    (i) => `
                    <tr>
                      <td>
                        <div style="font-weight:600;">${escapeHtml(i.material_name)}</div>
                        ${i.material_sku ? `<div class="cell-sub tabular">Kod: ${escapeHtml(i.material_sku)}</div>` : ''}
                      </td>
                      <td class="tabular">${formatNumber(i.quantity, 3)} ${escapeHtml(i.unit)}</td>
                      <td class="tabular">${formatNumber(i.material_stock_qty, 3)} ${escapeHtml(i.material_unit)}</td>
                      <td class="tabular" style="text-align:right; font-weight:600;">${formatCurrency(i.ingredient_cost)}</td>
                    </tr>
                  `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `
            : '<div style="font-size:13px; color:var(--text-muted);">Bu ürüne henüz ham madde/ambalaj reçetesi bağlanmadı. Düzenle butonundan malzeme ekleyebilirsiniz.</div>'
        }
      </div>

      <div>
        <h3 class="drawer-section-title">Üretim &amp; Satış Hareketleri (${(p.movements || []).length})</h3>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${
            p.movements && p.movements.length
              ? p.movements
                  .map((mv) => {
                    const pillCls =
                      mv.action_type === 'produce'
                        ? 'movement-pill-in'
                        : mv.action_type === 'sale' || mv.action_type === 'return_materials'
                          ? 'movement-pill-out'
                          : 'movement-pill-adjust';
                    const sign = mv.action_type === 'produce' ? '+' : mv.action_type === 'adjust' ? '=' : '-';
                    return `
                      <div class="note-card">
                        <div class="note-meta">
                          <span class="tag-chip ${pillCls}">${PROD_ACTION_LABELS[mv.action_type] || mv.action_type}</span>
                          <span class="tabular">${escapeHtml(mv.author_name)} • ${formatDateTime(mv.created_at)}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                          <strong class="tabular">${sign}${formatNumber(mv.quantity, 3)} ${escapeHtml(p.unit)}</strong>
                          <span class="cell-sub tabular">${formatNumber(mv.previous_qty, 3)} → <strong>${formatNumber(mv.new_qty, 3)} ${escapeHtml(p.unit)}</strong></span>
                        </div>
                        ${
                          mv.affected_raw_materials
                            ? `<div class="cell-sub" style="color:var(--accent-text); margin-top:2px;">${
                                mv.action_type === 'return_materials'
                                  ? 'Ham madde stoklarına geri eklendi'
                                  : 'Ham madde stoklarından otomatik düşüldü'
                              }</div>`
                            : ''
                        }
                        ${mv.note ? `<div class="note-content" style="color:var(--text-secondary);">${escapeHtml(mv.note)}</div>` : ''}
                      </div>
                    `;
                  })
                  .join('')
              : '<div style="font-size:13px; color:var(--text-muted);">Henüz üretim veya satış hareketi yok.</div>'
          }
        </div>
      </div>
    `;

    $('drawer-prod-produce-btn').addEventListener('click', () => openProductStockModal(p, 'produce'));
    $('drawer-prod-sale-btn').addEventListener('click', () => openProductStockModal(p, 'sale'));
    $('drawer-prod-return-btn').addEventListener('click', () => openProductStockModal(p, 'return_materials'));
    $('drawer-prod-adjust-btn').addEventListener('click', () => openProductStockModal(p, 'adjust'));
    $('drawer-prod-delete-btn').addEventListener('click', async () => {
      if (!confirm(`"${p.name}" satış ürününü kalıcı olarak silmek istiyor musunuz?`)) return;
      try {
        await api(`/api/products/${p.id}`, { method: 'DELETE' });
        toast('Satış ürünü silindi.');
        closeProductDrawer();
        await refreshCurrentContext();
      } catch (err) {
        toast(err.message, true);
      }
    });
  }

  function closeProductDrawer() {
    $('product-drawer').classList.add('hidden');
    state.activeProduct = null;
    syncDrawerState();
  }

  // 4 Seviyeli Ürün Kategori Seçici (#product-modal içi)
  function syncProdCatPreview() {
    const l1 = $('pf-cat-l1')?.value || '';
    const l2 = $('pf-cat-l2')?.value || '';
    const l3 = !$('pf-cat-l3-group')?.classList.contains('hidden') ? $('pf-cat-l3')?.value || '' : '';
    const l4 = !$('pf-cat-l4-group')?.classList.contains('hidden') ? $('pf-cat-l4')?.value || '' : '';
    const finalId = l4 || l3 || l2 || l1 || '';
    if ($('pf-category-id')) $('pf-category-id').value = finalId;

    const preview = $('pf-cat-preview');
    if (!preview) return;
    const cat = getProdCatById(finalId);
    if (!cat) {
      preview.classList.add('hidden');
      preview.innerHTML = '';
      return;
    }
    preview.classList.remove('hidden');
    preview.innerHTML = `
      <span class="tag-dot" style="background:${escapeHtml(cat.color || '#0f766e')}"></span>
      <span>Seçili kategori: <strong>${escapeHtml(cat.full_path.replace(/ > /g, ' › '))}</strong></span>
    `;
  }

  function populateProdCatLevel(level, parentId, selectedVal = '') {
    const sel = $(`pf-cat-l${level}`);
    const grp = $(`pf-cat-l${level}-group`);
    if (!sel) return;

    const children = parentId ? getProdCatChildren(parentId) : [];
    if (!parentId || !children.length) {
      if (level === 2) {
        sel.innerHTML = `<option value="">${parentId ? 'Alt kategori yok' : 'Önce ana kategori seçin...'}</option>`;
        sel.disabled = true;
        sel.value = '';
      } else if (grp) {
        grp.classList.add('hidden');
        sel.innerHTML = '<option value="">Seçiniz...</option>';
        sel.value = '';
      }
      if (level < 4) populateProdCatLevel(level + 1, '', '');
      syncProdCatPreview();
      return;
    }

    if (level === 2) sel.disabled = false;
    else if (grp) grp.classList.remove('hidden');

    const placeholder =
      level === 2 ? 'Alt kategori seçin...' : level === 3 ? 'Grup seçin (opsiyonel)...' : 'Seri seçin (opsiyonel)...';
    sel.innerHTML =
      `<option value="">${placeholder}</option>` +
      children.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
    sel.value = selectedVal && children.some((c) => String(c.id) === String(selectedVal)) ? String(selectedVal) : '';

    if (level < 4) populateProdCatLevel(level + 1, sel.value, '');
    syncProdCatPreview();
  }

  function populateProductCategoryPicker(selectedCatId = null) {
    const l1Sel = $('pf-cat-l1');
    if (!l1Sel) return;
    const roots = getProdCatChildren(null);
    l1Sel.innerHTML =
      '<option value="">Ana kategori seçin...</option>' +
      roots.map((r) => `<option value="${r.id}">${escapeHtml(r.name)}</option>`).join('');

    const targetId = selectedCatId !== null && selectedCatId !== undefined ? selectedCatId : $('pf-category-id')?.value;
    const chain = targetId ? getProdCatAncestors(targetId) : [];
    const l1Val = chain[0] ? String(chain[0].id) : '';
    const l2Val = chain[1] ? String(chain[1].id) : '';
    const l3Val = chain[2] ? String(chain[2].id) : '';
    const l4Val = chain[3] ? String(chain[3].id) : '';

    l1Sel.value = l1Val;
    populateProdCatLevel(2, l1Val, l2Val);
    if (l2Val) populateProdCatLevel(3, l2Val, l3Val);
    if (l3Val) populateProdCatLevel(4, l3Val, l4Val);
    syncProdCatPreview();
  }

  // Ürün Modalı BOM Reçete Satırları & Canlı Maliyet Hesabı
  function addProductIngredientRow(ing = null) {
    const list = $('pf-ingredients-list');
    const row = document.createElement('div');
    row.className = 'prod-bom-row';
    const selMatId = ing ? ing.material_id : '';
    const qtyVal = ing ? ing.quantity : '';
    const unitVal = ing ? ing.unit : 'gr';

    row.innerHTML = `
      <select class="select pf-ing-mat" aria-label="Ham madde seçin">${buildBomMaterialOptionsHtml(selMatId)}</select>
      <input type="number" step="any" min="0" class="input pf-ing-qty" placeholder="Miktar" value="${qtyVal}" aria-label="Miktar" />
      <select class="select pf-ing-unit" aria-label="Birim">
        <option value="gr" ${unitVal === 'gr' ? 'selected' : ''}>gr</option>
        <option value="kg" ${unitVal === 'kg' ? 'selected' : ''}>kg</option>
        <option value="ml" ${unitVal === 'ml' ? 'selected' : ''}>ml</option>
        <option value="litre" ${unitVal === 'litre' ? 'selected' : ''}>litre</option>
        <option value="adet" ${unitVal === 'adet' ? 'selected' : ''}>adet</option>
        <option value="kutu" ${unitVal === 'kutu' ? 'selected' : ''}>kutu</option>
        <option value="metre" ${unitVal === 'metre' ? 'selected' : ''}>metre</option>
      </select>
      <div class="prod-bom-cost pf-ing-cost">₺0,00</div>
      <button type="button" class="btn btn-ghost btn-icon pf-ing-del" title="Malzemeyi kaldır" aria-label="Malzemeyi kaldır">
        <svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    `;

    const matSel = row.querySelector('.pf-ing-mat');
    const qtyInput = row.querySelector('.pf-ing-qty');
    const unitSel = row.querySelector('.pf-ing-unit');

    matSel.addEventListener('change', () => {
      const mat = (state.allMaterialsCache || []).find((m) => m.id === Number(matSel.value));
      if (mat) {
        const u = String(mat.unit || 'kg').toLowerCase();
        if (u === 'kg') unitSel.value = 'gr';
        else if (u === 'litre') unitSel.value = 'ml';
        else if (Array.from(unitSel.options).some((o) => o.value === u)) unitSel.value = u;
        if (!qtyInput.value) {
          qtyInput.value = u === 'adet' || u === 'kutu' ? '1' : '50';
        }
      }
      recalcProductModalCosts();
    });
    qtyInput.addEventListener('input', recalcProductModalCosts);
    unitSel.addEventListener('change', recalcProductModalCosts);
    row.querySelector('.pf-ing-del').addEventListener('click', () => {
      row.remove();
      recalcProductModalCosts();
    });

    list.appendChild(row);
    recalcProductModalCosts();
  }

  function recalcProductModalCosts() {
    let matCostTotal = 0;
    document.querySelectorAll('#pf-ingredients-list .prod-bom-row').forEach((row) => {
      const matId = Number(row.querySelector('.pf-ing-mat').value || 0);
      const qty = Number(row.querySelector('.pf-ing-qty').value || 0);
      const unit = row.querySelector('.pf-ing-unit').value;
      const costEl = row.querySelector('.pf-ing-cost');

      const mat = (state.allMaterialsCache || []).find((m) => m.id === matId);
      if (!mat || qty <= 0) {
        costEl.textContent = '₺0,00';
        costEl.style.color = '';
        return;
      }
      const inMatUnit = convertIngQtyJs(qty, unit, mat.unit);
      if (inMatUnit === null) {
        costEl.textContent = 'Birim uyumsuz';
        costEl.style.color = 'var(--danger)';
        return;
      }
      const rowCost = inMatUnit * Number(mat.unit_cost || 0);
      matCostTotal += rowCost;
      costEl.textContent = formatCurrency(rowCost);
      costEl.style.color = '';
    });

    const extraCost = Number($('pf-extra-cost').value || 0);
    const salePrice = Number($('pf-sale-price').value || 0);
    const totalUnitCost = matCostTotal + extraCost;
    const profit = salePrice - totalUnitCost;
    const margin = salePrice > 0 ? (profit / salePrice) * 100 : 0;

    $('pf-live-mat-cost').textContent = formatCurrency(matCostTotal);
    $('pf-live-unit-cost').textContent = formatCurrency(totalUnitCost);
    $('pf-live-profit').textContent = formatCurrency(profit);
    $('pf-live-profit').className = `prod-cost-val tabular ${profit >= 0 ? 'prod-profit-pos' : 'prod-profit-neg'}`;
    $('pf-live-margin').textContent = `%${formatNumber(margin, 1)}`;
    $('pf-live-margin').className = `prod-cost-val tabular ${profit >= 0 ? 'prod-profit-pos' : 'prod-profit-neg'}`;
  }

  function collectProductIngredients() {
    const out = [];
    document.querySelectorAll('#pf-ingredients-list .prod-bom-row').forEach((row) => {
      const mid = Number(row.querySelector('.pf-ing-mat').value || 0);
      const qty = Number(row.querySelector('.pf-ing-qty').value || 0);
      const unit = row.querySelector('.pf-ing-unit').value;
      if (mid > 0 && qty > 0) {
        out.push({ material_id: mid, quantity: qty, unit });
      }
    });
    return out;
  }

  async function openProductModal(product = null) {
    closeMobileSidebar();
    try {
      const tasks = [ensureMaterialsCacheForBom()];
      if (!state.productCategories || !state.productCategories.length) {
        tasks.push(
          api('/api/product-categories').then((cats) => {
            state.productCategories = cats;
            ensureDefaultExpandedProdCategories();
          })
        );
      }
      await Promise.all(tasks);
    } catch (err) {
      toast(err.message, true);
      return;
    }

    $('product-modal-title').textContent = product ? 'Satış Ürününü Düzenle' : 'Yeni Satış Ürünü';
    $('pf-id').value = product ? product.id : '';
    $('pf-name').value = product ? product.name : '';
    $('pf-sku').value = product ? product.sku : '';
    populateProductCategoryPicker(product ? product.category_id : state.prodCategoryId || '');
    $('pf-sale-price').value = product ? product.sale_price : '0';
    $('pf-extra-cost').value = product ? product.extra_cost : '0';
    $('pf-unit').value = product ? product.unit : 'adet';
    $('pf-min-stock').value = product ? product.min_stock : '0';
    $('pf-stock-qty').value = product ? product.stock_qty : '0';
    $('pf-deduct-rm').checked = false;
    $('pf-qty-section').classList.toggle('hidden', Boolean(product));
    $('pf-notes').value = product ? product.notes : '';

    const list = $('pf-ingredients-list');
    list.innerHTML = '';
    if (product && product.ingredients && product.ingredients.length) {
      product.ingredients.forEach((ing) => addProductIngredientRow(ing));
    } else {
      addProductIngredientRow();
    }
    recalcProductModalCosts();

    $('product-modal').classList.remove('hidden');
    setTimeout(() => $('pf-name').focus(), 40);
  }

  // Üretim / Satış / İade & Canlı Ham Madde Stok Etkisi Modalı
  let activeStockActionProduct = null;

  async function openProductStockModal(product, defaultAction = 'produce') {
    try {
      const fresh = await api(`/api/products/${product.id}`);
      activeStockActionProduct = fresh;
    } catch {
      activeStockActionProduct = product;
    }
    const p = activeStockActionProduct;
    $('ps-product-id').value = String(p.id);
    $('ps-product-banner').innerHTML = `
      <strong>${escapeHtml(p.name)}</strong>
      <div class="cell-sub tabular" style="margin-top:2px;">
        Mevcut Ürün Stoğu: <strong>${formatNumber(p.stock_qty, 3)} ${escapeHtml(p.unit)}</strong> • Birim Maliyet: ${formatCurrency(p.unit_cost)} • Satış: ${formatCurrency(p.sale_price)}
      </div>
    `;
    $('ps-action-type').value = defaultAction;
    $('ps-quantity').value = defaultAction === 'adjust' ? String(p.stock_qty) : '1';
    $('ps-note').value = '';
    syncProductStockActionUI();
    $('product-stock-modal').classList.remove('hidden');
    setTimeout(() => $('ps-quantity').focus(), 40);
  }

  function syncProductStockActionUI() {
    const action = $('ps-action-type').value;
    const p = activeStockActionProduct;
    const affectWrap = $('ps-affect-rm-wrap');
    const affectChk = $('ps-affect-rm');
    const affectLbl = $('ps-affect-rm-label');
    const qtyLbl = $('ps-qty-label');
    const hasBom = Boolean(p && p.ingredients && p.ingredients.length);

    if (action === 'produce') {
      qtyLbl.textContent = `Üretilen Miktar (${p ? p.unit : 'adet'})`;
      affectWrap.classList.toggle('hidden', !hasBom);
      affectChk.checked = hasBom;
      affectLbl.textContent = 'Reçetedeki ham maddeleri ve ambalajları Ham Madde Stoktan otomatik düş';
    } else if (action === 'return_materials') {
      qtyLbl.textContent = `İptal / İade Miktarı (${p ? p.unit : 'adet'})`;
      affectWrap.classList.toggle('hidden', !hasBom);
      affectChk.checked = hasBom;
      affectLbl.textContent = 'Reçetedeki ham maddeleri ve ambalajları Ham Madde Stoğuna geri ekle (+)';
    } else if (action === 'sale') {
      qtyLbl.textContent = `Satılan Miktar (${p ? p.unit : 'adet'})`;
      affectWrap.classList.toggle('hidden', !hasBom);
      affectChk.checked = false;
      affectLbl.textContent = 'Ham maddelerden direkt düş (sipariş üzerine üretim/satış)';
    } else {
      qtyLbl.textContent = `Yeni Toplam Ürün Stoğu (${p ? p.unit : 'adet'})`;
      affectWrap.classList.add('hidden');
      affectChk.checked = false;
    }
    renderProductStockImpactPreview();
  }

  function renderProductStockImpactPreview() {
    const box = $('ps-impact-preview');
    const p = activeStockActionProduct;
    const action = $('ps-action-type').value;
    const qty = Number($('ps-quantity').value || 0);
    const affect = $('ps-affect-rm').checked;

    if (!p || !p.ingredients || !p.ingredients.length || !affect || action === 'adjust' || qty <= 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const isRestore = action === 'return_materials';
    // Aynı ham madde birden fazla satırda varsa topla
    const agg = new Map();
    p.ingredients.forEach((ing) => {
      const needMat = Number(ing.qty_in_material_unit || 0) * qty;
      const key = ing.material_id || ing.material_name;
      if (!agg.has(key)) {
        agg.set(key, {
          name: ing.material_name,
          unit: ing.material_unit,
          stock: Number(ing.material_stock_qty || 0),
          delta: 0,
        });
      }
      agg.get(key).delta += needMat;
    });

    const rowsHtml = Array.from(agg.values())
      .map((item) => {
        const deltaR = Math.round(item.delta * 1000) / 1000;
        const after = isRestore
          ? Math.round((item.stock + deltaR) * 1000) / 1000
          : Math.round((item.stock - deltaR) * 1000) / 1000;
        const isShort = !isRestore && item.stock + 1e-6 < deltaR;
        return `
          <div class="prod-impact-row ${isShort ? 'is-short' : ''}">
            <span style="font-weight:600;">${escapeHtml(item.name)}</span>
            <span class="tabular">
              ${formatNumber(item.stock, 3)} → <strong>${formatNumber(Math.max(0, after), 3)} ${escapeHtml(item.unit)}</strong>
              <span class="${isRestore ? 'prod-impact-delta-in' : 'prod-impact-delta-out'}">
                (${isRestore ? '+' : '-'}${formatNumber(deltaR, 3)} ${escapeHtml(item.unit)})
              </span>
              ${isShort ? '<span style="color:var(--danger); font-weight:700;"> • Yetersiz!</span>' : ''}
            </span>
          </div>
        `;
      })
      .join('');

    box.classList.remove('hidden');
    box.innerHTML = `
      <div class="prod-impact-title">
        ${isRestore ? 'Ham Madde Stoğuna Geri Eklenecek Malzemeler (+)' : 'Ham Madde Stoktan Düşülecek Malzemeler (-)'}
      </div>
      ${rowsHtml}
    `;
  }

  // Satış Ürünleri Kategori Yönetimi Modalı (4 Seviye Destekli)
  function populateProdCatParentSelect(excludeCatId = null, selectedParentId = '') {
    const sel = $('prod-cat-parent-select');
    if (!sel) return;
    const excluded = excludeCatId ? getProdCatDescendantIds(excludeCatId) : new Set();
    sel.innerHTML = '<option value="">— Ana Kategori (En Üst Seviye) —</option>';
    (state.productCategories || []).forEach((c) => {
      if (excluded.has(c.id)) return;
      if (c.depth >= 3) return; // En fazla 4 seviye
      const opt = document.createElement('option');
      opt.value = String(c.id);
      const indent = c.depth === 0 ? '' : c.depth === 1 ? '  ↳ ' : '      ↳ ';
      opt.textContent = `${indent}${c.full_path.replace(/ > /g, ' › ')}`;
      sel.appendChild(opt);
    });
    sel.value = selectedParentId ? String(selectedParentId) : '';
  }

  function resetProdCatForm(presetParentId = '') {
    $('prod-cat-edit-id').value = '';
    $('prod-cat-name-input').value = '';
    populateProdCatParentSelect(null, presetParentId);
    const parent = presetParentId ? getProdCatById(presetParentId) : null;
    $('prod-cat-color-input').value = parent ? parent.color || '#0f766e' : '#0f766e';
    $('save-prod-cat-btn').textContent = '+ Ekle';
    $('cancel-prod-cat-edit-btn').classList.add('hidden');
  }

  async function openProdCategoryModal() {
    closeMobileSidebar();
    try {
      state.productCategories = await api('/api/product-categories');
      ensureDefaultExpandedProdCategories();
      resetProdCatForm();
      renderProdCategoryManageList();
      $('prod-category-modal').classList.remove('hidden');
      setTimeout(() => $('prod-cat-name-input').focus(), 40);
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderProdCategoryManageList() {
    const wrap = $('prod-cat-manage-list');
    const cats = state.productCategories || [];
    if (!cats.length) {
      wrap.innerHTML = '<div style="font-size:13px; color:var(--text-muted);">Henüz ürün kategorisi yok.</div>';
      return;
    }

    wrap.innerHTML = cats
      .map((c) => {
        const depthCls = `depth-${Math.min(c.depth || 0, 3)}`;
        const canAddSub = (c.depth || 0) < 3;
        return `
          <div class="cat-manage-item ${depthCls}">
            <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
              <span class="tag-dot" style="background:${escapeHtml(c.color)}"></span>
              <div style="min-width:0;">
                <div style="font-weight:${c.depth === 0 ? '700' : '600'}; font-size:${c.depth === 0 ? '13.5px' : '12.5px'};">
                  ${escapeHtml(c.name)}
                  <span style="font-size:11.5px; color:var(--text-muted); font-weight:500;">(${c.product_count ?? 0})</span>
                </div>
                ${c.depth >= 2 && c.parent_name ? `<div class="cell-sub">${escapeHtml(c.parent_name)}</div>` : ''}
              </div>
            </div>
            <div class="cat-manage-actions">
              ${
                canAddSub
                  ? `<button type="button" class="btn btn-ghost btn-sm" data-add-sub-pcat="${c.id}" title="Alt kategori ekle">+ Alt</button>`
                  : ''
              }
              <button type="button" class="btn btn-ghost btn-sm" data-edit-prod-cat="${c.id}">Düzenle</button>
              <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-del-prod-cat="${c.id}">Sil</button>
            </div>
          </div>
        `;
      })
      .join('');

    wrap.querySelectorAll('[data-add-sub-pcat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        resetProdCatForm(Number(btn.dataset.addSubPcat));
        $('prod-cat-name-input').focus();
      });
    });

    wrap.querySelectorAll('[data-edit-prod-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = getProdCatById(btn.dataset.editProdCat);
        if (!cat) return;
        $('prod-cat-edit-id').value = String(cat.id);
        populateProdCatParentSelect(cat.id, cat.parent_id || '');
        $('prod-cat-name-input').value = cat.name;
        $('prod-cat-color-input').value = cat.color || '#0f766e';
        $('save-prod-cat-btn').textContent = 'Güncelle';
        $('cancel-prod-cat-edit-btn').classList.remove('hidden');
        $('prod-cat-name-input').focus();
      });
    });

    wrap.querySelectorAll('[data-del-prod-cat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cat = getProdCatById(btn.dataset.delProdCat);
        const childCount = cat ? getProdCatChildren(cat.id).length : 0;
        const msg = childCount
          ? `"${cat.name}" kategorisini ve altındaki ${childCount} alt kategoriyi silmek istiyor musunuz? (Mevcut satış ürünleri silinmez.)`
          : `"${cat ? cat.name : 'Bu'}" ürün kategorisini silmek istiyor musunuz?`;
        if (!confirm(msg)) return;
        try {
          await api(`/api/product-categories/${btn.dataset.delProdCat}`, { method: 'DELETE' });
          toast('Ürün kategorisi silindi.');
          state.productCategories = await api('/api/product-categories');
          if (state.prodCategoryId && !getProdCatById(state.prodCategoryId)) state.prodCategoryId = null;
          resetProdCatForm();
          renderProdCategoryManageList();
          renderSidebarProdCategories();
          renderProdCategoryExplorer();
          populateProdCategoryFilterSelect();
          populateProductCategoryPicker();
          if (state.module === 'products') await loadProducts();
        } catch (err) {
          toast(err.message, true);
        }
      });
    });
  }

  // Satış Ürünleri Olay Dinleyicileri
  document.querySelectorAll('#products-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.prodStockState = btn.dataset.prodFilter;
      state.prodCategoryId = null;
      closeMobileSidebar();
      loadProducts();
    });
  });

  document.querySelectorAll('#products-summary-strip [data-prod-summary]').forEach((tile) => {
    tile.addEventListener('click', () => {
      state.prodStockState = tile.dataset.prodSummary;
      loadProducts();
    });
  });

  let prodSearchTimer = null;
  $('prod-search-input').addEventListener('input', (e) => {
    state.prodQ = e.target.value;
    clearTimeout(prodSearchTimer);
    prodSearchTimer = setTimeout(() => loadProducts(), 220);
  });
  $('prod-category-filter').addEventListener('change', (e) => {
    selectProdCategory(e.target.value ? Number(e.target.value) : null);
  });
  $('prod-sort-select').addEventListener('change', (e) => {
    state.prodSort = e.target.value;
    loadProducts();
  });

  function setProdDisplayMode(mode) {
    state.prodDisplayMode = mode;
    try {
      localStorage.setItem('harbor_prod_mode', mode);
    } catch {}
    updateProdDisplayToggleUI();
    renderProducts();
  }
  $('prod-view-table-btn').addEventListener('click', () => setProdDisplayMode('table'));
  $('prod-view-cards-btn').addEventListener('click', () => setProdDisplayMode('cards'));

  function triggerProductsCsvExport() {
    const params = buildProductParams();
    window.location.href = `/api/products/export/csv?${params.toString()}`;
  }
  $('prod-export-btn').addEventListener('click', triggerProductsCsvExport);
  $('mobile-prod-export-btn').addEventListener('click', () => {
    closeMobileSidebar();
    triggerProductsCsvExport();
  });

  $('new-product-btn').addEventListener('click', () => openProductModal());
  $('drawer-product-edit-btn').addEventListener('click', () => {
    if (state.activeProduct) openProductModal(state.activeProduct);
  });
  $('drawer-product-close-btn').addEventListener('click', closeProductDrawer);
  $('product-drawer').addEventListener('click', (e) => {
    if (e.target === $('product-drawer')) closeProductDrawer();
  });

  $('close-product-modal-btn').addEventListener('click', () => $('product-modal').classList.add('hidden'));
  $('cancel-product-modal-btn').addEventListener('click', () => $('product-modal').classList.add('hidden'));
  $('pf-add-ing-btn').addEventListener('click', () => addProductIngredientRow());
  $('pf-sale-price').addEventListener('input', recalcProductModalCosts);
  $('pf-extra-cost').addEventListener('input', recalcProductModalCosts);

  $('pf-cat-l1').addEventListener('change', (e) => populateProdCatLevel(2, e.target.value, ''));
  $('pf-cat-l2').addEventListener('change', (e) => populateProdCatLevel(3, e.target.value, ''));
  $('pf-cat-l3').addEventListener('change', (e) => populateProdCatLevel(4, e.target.value, ''));
  $('pf-cat-l4').addEventListener('change', syncProdCatPreview);

  $('product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('pf-id').value;
    const rawCatId = $('pf-category-id').value;
    const chosenCat = rawCatId ? getProdCatById(rawCatId) : null;
    const payload = {
      name: $('pf-name').value.trim(),
      sku: $('pf-sku').value.trim(),
      category_id: chosenCat ? chosenCat.id : null,
      category: chosenCat ? chosenCat.full_path : '',
      unit: $('pf-unit').value,
      min_stock: Number($('pf-min-stock').value || 0),
      extra_cost: Number($('pf-extra-cost').value || 0),
      sale_price: Number($('pf-sale-price').value || 0),
      notes: $('pf-notes').value.trim(),
      ingredients: collectProductIngredients(),
    };
    if (!id) {
      payload.stock_qty = Number($('pf-stock-qty').value || 0);
      payload.deduct_raw_materials = $('pf-deduct-rm').checked;
    }
    if (!payload.name) {
      toast('Ürün adı zorunludur.', true);
      return;
    }

    const btn = $('save-product-btn');
    btn.disabled = true;
    try {
      let saved;
      if (id) {
        saved = await api(`/api/products/${id}`, { method: 'PUT', body: payload });
        toast('Satış ürünü güncellendi.');
      } else {
        saved = await api('/api/products', { method: 'POST', body: payload });
        toast(
          payload.deduct_raw_materials && payload.stock_qty > 0
            ? 'Satış ürünü eklendi ve açılış stoğu ham maddelerden düşüldü!'
            : 'Yeni satış ürünü kaydedildi.'
        );
      }
      $('product-modal').classList.add('hidden');
      if (state.activeProduct && saved && state.activeProduct.id === saved.id) {
        state.activeProduct = saved;
        renderProductDrawer(saved);
      }
      await refreshCurrentContext();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $('close-prod-stock-modal-btn').addEventListener('click', () => $('product-stock-modal').classList.add('hidden'));
  $('cancel-prod-stock-modal-btn').addEventListener('click', () => $('product-stock-modal').classList.add('hidden'));
  $('ps-action-type').addEventListener('change', syncProductStockActionUI);
  $('ps-quantity').addEventListener('input', renderProductStockImpactPreview);
  $('ps-affect-rm').addEventListener('change', renderProductStockImpactPreview);

  $('product-stock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pid = $('ps-product-id').value;
    const actionType = $('ps-action-type').value;
    const payload = {
      action_type: actionType,
      quantity: Number($('ps-quantity').value || 0),
      affect_raw_materials: $('ps-affect-rm').checked,
      note: $('ps-note').value.trim(),
    };
    const btn = $('save-prod-stock-btn');
    btn.disabled = true;
    try {
      const updated = await api(`/api/products/${pid}/stock-action`, { method: 'POST', body: payload });
      const msg =
        actionType === 'produce' && payload.affect_raw_materials
          ? 'Üretim kaydedildi ve ham maddeler stoktan düşüldü!'
          : actionType === 'return_materials' && payload.affect_raw_materials
            ? 'İptal/iade işlendi ve ham maddeler stoğa geri eklendi!'
            : actionType === 'sale' && payload.affect_raw_materials
              ? 'Satış kaydedildi ve ham maddeler stoktan düşüldü!'
              : 'Ürün stoğu güncellendi.';
      toast(msg);
      $('product-stock-modal').classList.add('hidden');
      if (state.activeProduct && state.activeProduct.id === updated.id) {
        state.activeProduct = updated;
        renderProductDrawer(updated);
      }
      await refreshCurrentContext();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $('open-prod-cat-modal-btn').addEventListener('click', openProdCategoryModal);
  $('pf-open-cat-btn').addEventListener('click', openProdCategoryModal);
  $('close-prod-cat-modal-btn').addEventListener('click', () => $('prod-category-modal').classList.add('hidden'));
  $('cancel-prod-cat-edit-btn').addEventListener('click', () => resetProdCatForm());

  $('prod-cat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = $('prod-cat-edit-id').value;
    const rawParent = $('prod-cat-parent-select').value;
    const payload = {
      name: $('prod-cat-name-input').value.trim(),
      parent_id: rawParent ? Number(rawParent) : null,
      color: $('prod-cat-color-input').value,
    };
    if (!payload.name) return;

    try {
      let savedCat;
      if (editId) {
        savedCat = await api(`/api/product-categories/${editId}`, { method: 'PATCH', body: payload });
        toast('Ürün kategorisi güncellendi.');
      } else {
        savedCat = await api('/api/product-categories', { method: 'POST', body: payload });
        toast('Yeni ürün kategorisi eklendi.');
      }
      state.productCategories = await api('/api/product-categories');
      if (savedCat && savedCat.parent_id) state.prodExpandedCatIds.add(savedCat.parent_id);
      resetProdCatForm();
      renderProdCategoryManageList();
      renderSidebarProdCategories();
      renderProdCategoryExplorer();
      populateProdCategoryFilterSelect();
      populateProductCategoryPicker(savedCat ? savedCat.id : null);
      if (state.module === 'products') await loadProducts();
    } catch (err) {
      toast(err.message, true);
    }
  });

  bootstrap();
})();
