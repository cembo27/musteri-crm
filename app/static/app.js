/* ==========================================================================
   Müşteri CRM — İstemci Uygulaması (Vanilla JavaScript)
   ========================================================================== */

(() => {
  'use strict';

  const STATUS_LABELS = {
    active: 'Aktif',
    lead: 'Potansiyel',
    vip: 'VIP',
    inactive: 'Pasif',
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

  const state = {
    user: null,
    view: 'all', // all | active | vip | lead | inactive | reminders | archived
    selectedTagId: null,
    q: '',
    city: '',
    sort: 'updated_desc',
    displayMode: window.innerWidth < 768 ? 'cards' : 'table',
    limit: 30,
    offset: 0,
    total: 0,
    customers: [],
    tags: [],
    stats: null,
    activeCustomer: null,
    selectedFormTagIds: new Set(),
  };

  // DOM yardımcıları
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
    setTimeout(() => {
      el.remove();
    }, 3400);
  }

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

    if (state.view === 'archived') {
      params.set('archived', 'true');
    } else if (['active', 'vip', 'lead', 'inactive'].includes(state.view)) {
      params.set('status', state.view);
    }

    if (includePaging) {
      params.set('sort', state.sort);
      params.set('limit', String(state.limit));
      params.set('offset', String(state.offset));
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
  // Arayüz Çizimi
  // =========================================================================
  function updatePageHeader() {
    let title = VIEW_TITLES[state.view] || 'Müşteriler';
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
      wrap.innerHTML = '<div style="padding: 6px 10px; font-size: 12.5px; color: var(--text-muted);">Henüz etiket yok</div>';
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

  function switchMainSection(section) {
    const isReminders = section === 'reminders';
    $('customers-toolbar').classList.toggle('hidden', isReminders);
    $('customers-section').classList.toggle('hidden', isReminders);
    $('reminders-section').classList.toggle('hidden', !isReminders);
  }

  function updateDisplayToggleUI() {
    $('view-table-btn').classList.toggle('active', state.displayMode === 'table');
    $('view-cards-btn').classList.toggle('active', state.displayMode === 'cards');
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
                    <span class="avatar-sm">${escapeHtml(initials(c.full_name))}</span>
                    <div style="min-width:0;">
                      <div class="cell-primary" style="display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(c.full_name)}</div>
                      <div class="cell-sub">${escapeHtml(c.company || 'Bireysel')}</div>
                    </div>
                  </div>
                  ${renderStatusBadge(c.status)}
                </div>

                <div class="card-contact">
                  ${c.phone ? `<div class="tabular">Tel: ${escapeHtml(c.phone)}</div>` : ''}
                  ${c.email ? `<div>E-posta: ${escapeHtml(c.email)}</div>` : ''}
                  ${c.city ? `<div>Şehir: ${escapeHtml(c.city)}</div>` : ''}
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
                          <span class="avatar-sm">${escapeHtml(initials(c.full_name))}</span>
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

  function renderPagination() {
    const bar = $('pagination-bar');
    if (state.total <= state.limit) {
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
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${renderStatusBadge(c.status)}
          ${c.deleted_at ? '<span class="status-badge status-inactive">Arşivde</span>' : ''}
        </div>
        ${renderTagChips(c.tags)}
      </div>

      <div class="quick-actions-row">
        ${c.phone ? `<a class="btn btn-secondary btn-sm" href="tel:${escapeHtml(c.phone)}">Ara</a>` : ''}
        ${waNumber ? `<a class="btn btn-secondary btn-sm" href="https://wa.me/${escapeHtml(waNumber)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        ${c.email ? `<a class="btn btn-secondary btn-sm" href="mailto:${escapeHtml(c.email)}">E-posta Gönder</a>` : ''}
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

    // Çekmece içi aksiyonlar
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
  function openCustomerModal(customer = null) {
    $('customer-modal-title').textContent = customer ? 'Müşteriyi Düzenle' : 'Yeni Müşteri';
    $('cf-id').value = customer ? customer.id : '';
    $('cf-full-name').value = customer ? customer.full_name : '';
    $('cf-company').value = customer ? customer.company : '';
    $('cf-phone').value = customer ? customer.phone : '';
    $('cf-email').value = customer ? customer.email : '';
    $('cf-city').value = customer ? customer.city : '';
    $('cf-status').value = customer ? customer.status : 'active';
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
      wrap.innerHTML = '<span style="font-size:12.5px; color:var(--text-muted);">Önce sol menüden etiket oluşturabilirsiniz.</span>';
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
      <button type="button" class="btn btn-ghost btn-icon" title="Alanı kaldır" aria-label="Alanı kaldır">✕</button>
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

  // Sol menü görünümleri
  document.querySelectorAll('#main-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.view = btn.dataset.view;
      state.selectedTagId = null;
      state.offset = 0;
      syncNavActiveState();
      closeMobileSidebar();

      if (state.view === 'reminders') {
        switchMainSection('reminders');
        await loadStats();
        renderReminders();
      } else {
        switchMainSection('customers');
        await loadCustomers();
      }
    });
  });

  // Mobil menü
  $('open-sidebar-btn').addEventListener('click', () => {
    $('sidebar').classList.add('open');
    $('sidebar-backdrop').classList.add('open');
  });
  $('close-sidebar-btn').addEventListener('click', closeMobileSidebar);
  $('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  // Arama, şehir, sıralama
  let searchTimer = null;
  $('search-input').addEventListener('input', (e) => {
    state.q = e.target.value;
    state.offset = 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadCustomers(), 240);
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

  $('view-table-btn').addEventListener('click', () => {
    state.displayMode = 'table';
    updateDisplayToggleUI();
    renderCustomers();
  });

  $('view-cards-btn').addEventListener('click', () => {
    state.displayMode = 'cards';
    updateDisplayToggleUI();
    renderCustomers();
  });

  // Sayfalama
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

  // Müşteri modalı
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

  // Çekmece kapatma
  $('drawer-close-btn').addEventListener('click', closeDrawer);
  $('customer-drawer').addEventListener('click', (e) => {
    if (e.target === $('customer-drawer')) closeDrawer();
  });

  // Etiket modalı
  $('open-tag-modal-btn').addEventListener('click', openTagModal);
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

  // Ayarlar modalı
  $('open-settings-btn').addEventListener('click', openSettingsModal);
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

  // CSV İçe / Dışa Aktarma
  $('csv-export-btn').addEventListener('click', () => {
    const params = buildCustomerQueryParams(false);
    window.location.href = `/api/customers/export/csv?${params.toString()}`;
  });

  $('csv-import-btn').addEventListener('click', () => $('csv-import-input').click());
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

  // ESC tuşu ile açık pencereleri kapatma
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllOverlays();
  });

  bootstrap();
})();
