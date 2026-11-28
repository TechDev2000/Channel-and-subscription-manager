if (typeof window !== 'undefined' && window.tailwind) {
  window.tailwind.config = {
    darkMode: 'class',
    theme: {
      extend: {
        fontFamily: {
          display: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
          sans: ['"DM Sans"', 'system-ui', 'sans-serif'],
          mono: ['"JetBrains Mono"', 'monospace'],
        },
      },
    },
  };
}

const initApp = () => {
  const PASTEFY_BASE = 'https://pastefy.app/api/v2';
  const TOKEN_PREFIX = 'ZMWK1';
  const PEPPER = 'streamvault-hub-pastefy-codec-v1';

  const KEYS = {
    THEME: 'zmw_hub_theme',
    ENCODED_KEY: 'zmw_encoded_pastefy_key',
    CHANNELS: 'channelManagerData_v2',
    UPNEXT: 'comingUpNextItems_v1',
    UPNEXT_PASTE: 'upnext_pastefy_paste_id',
    CH_PASTE: 'channel_pastefy_paste_id',
    SUBS: 'subscription_local_cache_v2',
    SUB_MASTER: 'subscription_master_paste_id',
    SUB_FOLDER: 'subscription_folder_id',
  };

  const CATEGORIES = [
    ['news', 'News'], ['sports', 'Sports'], ['kids', 'Kids'], ['entertainment', 'Entertainment'],
    ['lifestyle', 'Lifestyle'], ['lifestyle_travel', 'Lifestyle & Travel'], ['documentary', 'Documentary'],
    ['music', 'Music'], ['movies', 'Movies'], ['movies_series', 'Movies & Series'],
    ['religious', 'Religious'], ['mature', 'Mature']
  ];
  const TIERS = [
    ['standard', 'Standard', 1], ['basic', 'Basic', 2], ['premium', 'Premium', 3],
    ['gold', 'Gold', 4], ['platinum', 'Platinum', 5], ['enterprise', 'Enterprise', 6]
  ];

  // --- Utilities ---
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => { try { const p = new URL(String(u || '').trim()); return (p.protocol === 'http:' || p.protocol === 'https:') ? p.href : ''; } catch { return ''; } };
  const genId = (p = 'id') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const fmtZmw = (n) => `K ${(Number.isFinite(Number(n)) ? Number(n) : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isChannelEnabled = (c) => c && c.enabled !== false && c.enabled !== 'false' && c.disabled !== true && c.disabled !== 'true';

  function toast(type, title, msg = '') {
    const colors = {
      success: 'border-emerald-300 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400',
      error: 'border-red-300 dark:border-red-900 text-red-700 dark:text-red-400',
      warning: 'border-amber-300 dark:border-amber-900 text-amber-700 dark:text-amber-400',
      info: 'border-blue-300 dark:border-blue-900 text-blue-700 dark:text-blue-400',
    };
    const el = document.createElement('div');
    el.className = `rounded-lg border bg-white p-3.5 shadow-lg dark:bg-slate-900 ${colors[type] || colors.info}`;
    el.innerHTML = `<p class="text-sm font-semibold">${esc(title)}</p>${msg ? `<p class="mt-1 text-xs text-slate-600 dark:text-slate-400">${esc(msg)}</p>` : ''}`;
    $('toastContainer').appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function openModal(id) { const m = $(id); m.classList.remove('hidden'); m.classList.add('flex'); }
  function closeModal(id) { const m = $(id); m.classList.add('hidden'); m.classList.remove('flex'); }
  document.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => closeModal(btn.dataset.close)));

  let confirmCb = null;
  function askConfirm(title, desc, cb) {
    $('confirmTitle').textContent = title;
    $('confirmDesc').textContent = desc;
    confirmCb = cb;
    openModal('confirmModal');
  }
  $('confirmCancelBtn').onclick = () => { confirmCb = null; closeModal('confirmModal'); };
  $('confirmOkBtn').onclick = () => { const fn = confirmCb; confirmCb = null; closeModal('confirmModal'); if (fn) fn(); };

  // --- ZMWK1 Salted Key Codec ---
  function fnv1a(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  function streamByte(salt, idx) {
    const p = PEPPER.charCodeAt(idx % PEPPER.length);
    const s = salt[idx % salt.length];
    return ((s * 31 + p * 17 + idx * 13 + 73) ^ (s >> 2)) & 0xff;
  }
  function isEncodedToken(v) { const t = (v || '').trim(); return t.startsWith(`${TOKEN_PREFIX}.`) && t.split('.').length === 4; }
  function encodeKey(raw) {
    const cleaned = raw.trim();
    if (!cleaned) throw new Error('API key is empty.');
    if (isEncodedToken(cleaned)) return cleaned;
    const salt = new Uint8Array(8);
    crypto.getRandomValues(salt);
    const plain = new TextEncoder().encode(cleaned);
    const cipher = new Uint8Array(plain.length);
    for (let i = 0; i < plain.length; i++) cipher[i] = plain[i] ^ streamByte(salt, i);
    const saltHex = Array.from(salt).map((b) => b.toString(16).padStart(2, '0')).join('');
    const b64 = btoa(String.fromCharCode(...cipher)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const chk = fnv1a(new TextEncoder().encode(`${TOKEN_PREFIX}.${saltHex}.${b64}.${PEPPER}`));
    return `${TOKEN_PREFIX}.${saltHex}.${b64}.${chk}`;
  }
  function decodeKey(token) {
    const t = (token || '').trim();
    if (!isEncodedToken(t)) throw new Error('Invalid encoded token format.');
    const [, saltHex, b64, chk] = t.split('.');
    const exp = fnv1a(new TextEncoder().encode(`${TOKEN_PREFIX}.${saltHex}.${b64}.${PEPPER}`));
    if (chk !== exp) throw new Error('Token checksum failed.');
    const salt = new Uint8Array(saltHex.length / 2);
    for (let i = 0; i < salt.length; i++) salt[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16);
    const pad = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
    const bin = atob(pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) ^ streamByte(salt, i);
    return new TextDecoder().decode(out);
  }
  function maskKey(k) { return k.length <= 8 ? '••••••••' : `${k.slice(0, 4)}••••${k.slice(-4)}`; }

  function getActiveKey() {
    const tok = localStorage.getItem(KEYS.ENCODED_KEY) || '';
    if (!tok) return null;
    try { return decodeKey(tok); } catch { return null; }
  }

  function refreshVaultUI() {
    const tok = localStorage.getItem(KEYS.ENCODED_KEY) || '';
    const key = getActiveKey();
    if (key) {
      const masked = maskKey(key);
      $('sidebarVaultLabel').textContent = 'Key Vault Active';
      $('headerVaultBtn').textContent = `Vault: ${masked}`;
      $('chVaultText').textContent = `Encoded (${masked})`;
      $('vaultModalStatus').textContent = `Encoded Token Active (${masked})`;
      $('vaultModalStatus').className = 'font-semibold text-emerald-600 dark:text-emerald-400';
      $('vaultTokenBox').classList.remove('hidden');
      $('vaultTokenDisplay').textContent = tok;
    } else {
      $('sidebarVaultLabel').textContent = 'Unlock Key Vault';
      $('headerVaultBtn').textContent = 'Key Vault';
      $('chVaultText').textContent = 'Configure Encoded Key';
      $('vaultModalStatus').textContent = 'Not Configured';
      $('vaultModalStatus').className = 'font-semibold text-amber-600 dark:text-amber-400';
      $('vaultTokenBox').classList.add('hidden');
    }
  }

  async function pastefyReq(path, method = 'GET', body = null, requireAuth = false) {
    const key = getActiveKey();
    if (requireAuth && !key) {
      openModal('vaultModal');
      throw new Error('Unlock Key Vault with your encoded API key first.');
    }
    const headers = { Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (key) {
      headers['x-pastefy-api-key'] = key;
      headers['Authorization'] = `Bearer ${key}`;
    }
    const res = await fetch(`${PASTEFY_BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok || (data && (data.error === true || data.success === false))) {
      if (data && (data.exception === 'PastePrivateException' || res.status === 403)) {
        openModal('vaultModal');
        throw new Error('This Pastefy paste is private. Unlock Key Vault to access it.');
      }
      throw new Error((data && (data.message || data.exception)) || `HTTP ${res.status}`);
    }
    return data;
  }

  // --- State ---
  let state = {
    tab: 'channels',
    channels: [],
    comingUpNext: [],
    chStatus: 'live', // 'live' | 'disabled' | 'all'
    chCat: 'all',
    chSearch: '',
    chReorder: false,
    chLastSync: null,
    chUnsynced: false,
    chSelected: [],
    chBulkMenuOpen: false,
    editingChannelId: null,
    editingUpnextId: null,
    draggedChId: null,

    subs: [],
    subFilter: 'all',
    subSearch: '',
    subSort: 'expiry-asc',
    subLastSync: null,
    editingSubId: null,
    deviceSubId: null,

    zed: {
      masterPasteId: localStorage.getItem('zed_master_paste_id') || localStorage.getItem(KEYS.SUB_MASTER) || 'ePhfxmdW',
      pollInterval: Number(localStorage.getItem('zed_poll_interval')) || 30,
      defaultDeviceLimit: Number(localStorage.getItem('zed_default_devices')) || 3,
      enforceExpiry: localStorage.getItem('zed_enforce_expiry') !== 'false',
      enforceDevices: localStorage.getItem('zed_enforce_devices') !== 'false',
      enforceTier: localStorage.getItem('zed_enforce_tier') !== 'false',
      autoSync: localStorage.getItem('zed_auto_sync') === 'true',
    },
  };

  function normChannels(raw) {
    const chArr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.channels) ? raw.channels : []);
    const unArr = raw && Array.isArray(raw.comingUpNext) ? raw.comingUpNext : [];
    return {
      channels: chArr.map((c) => {
        const l1 = c.link1 || c.link || c.url || '';
        const l2 = c.link2 || '';
        const drm = c.drm || {};
        return {
          id: c.id || genId('ch'),
          name: c.name || 'Untitled Channel',
          category: c.category || 'entertainment',
          badge: c.badge,
          logo: c.logo || c.img || '',
          link1: l1,
          link1Enabled: c.link1Enabled !== false,
          link2: l2,
          link2Enabled: Boolean(c.link2Enabled || (!l1 && l2)),
          enabled: isChannelEnabled(c),
          drm: { type: drm.type === 'clearkey' ? 'clearkey' : 'none', keyId: drm.keyId || '', key: drm.key || '', licenseUrl: drm.licenseUrl || '' },
        };
      }),
      comingUpNext: unArr.map((u) => ({
        id: u.id || genId('next'), title: u.title || 'Broadcast', time: u.time || '', channel: u.channel || '', note: u.note || '', img: u.img || '', link: u.link || ''
      }))
    };
  }

  function normSubs(raw, zedHint = false) {
    const arr = Array.isArray(raw) ? raw : (raw && (raw.subscriptions || raw.items || raw.data) ? (raw.subscriptions || raw.items || raw.data) : []);
    const hint = zedHint || Boolean(raw && raw._zedStreamCompatible);
    return arr.map((s) => {
      const tierVal = String(s.tier || s.subTier || s.planType || 'standard').toLowerCase();
      const tier = TIERS.some((t) => t[0] === tierVal) ? tierVal : 'standard';
      const email = s.subEmail || s.userEmail || '';
      const rawDevs = Array.isArray(s.devices) ? s.devices : (Array.isArray(s.connectedDevices) ? s.connectedDevices : []);
      const devices = rawDevs.map((d) => typeof d === 'string'
        ? { id: d, name: d, type: 'mobile', identifier: d, addedAt: s.createdAt || new Date().toISOString() }
        : { id: d.id || genId('dev'), name: d.name || d.id || 'Device', type: d.type || 'mobile', identifier: d.identifier || d.id || '', addedAt: d.addedAt || new Date().toISOString() });
      return {
        id: s.id || genId('sub'),
        serviceName: s.serviceName || email || 'Subscriber',
        subEmail: email,
        userEmail: s.userEmail || email,
        planName: s.planName || `${tier[0].toUpperCase() + tier.slice(1)} Plan`,
        planType: s.planType || 'individual',
        tier,
        subTier: tier,
        deviceLimit: Math.max(1, Number(s.deviceLimit) || 3),
        devices,
        connectedDevices: devices.map((d) => d.identifier || d.id),
        price: Number(s.price) || 0,
        billingCycle: ['monthly', 'quarterly', 'yearly', 'lifetime'].includes(String(s.billingCycle).toLowerCase()) ? String(s.billingCycle).toLowerCase() : 'monthly',
        expiryDate: s.expiryDate || new Date().toISOString().split('T')[0],
        autoRenew: Boolean(s.autoRenew),
        renewalBehavior: s.renewalBehavior === 'reset_today' ? 'reset_today' : 'extend_cycle',
        notes: s.notes || '',
        createdAt: s.createdAt || new Date().toISOString(),
        updatedAt: s.updatedAt || s.renewedAt || s.createdAt || new Date().toISOString(),
        pastefyId: s.pastefyId,
        _zedStreamCompatible: s._zedStreamCompatible === true || hint,
        _version: s._version || '2.0',
      };
    });
  }

  // Load local cache
  try { const sc = JSON.parse(localStorage.getItem(KEYS.CHANNELS) || '[]'); state.channels = normChannels(sc).channels; } catch {}
  try { const su = JSON.parse(localStorage.getItem(KEYS.UPNEXT) || '[]'); if (Array.isArray(su)) state.comingUpNext = su; } catch {}
  try { const ss = JSON.parse(localStorage.getItem(KEYS.SUBS) || '[]'); state.subs = normSubs(ss); } catch {}
  $('chPasteId').value = localStorage.getItem(KEYS.CH_PASTE) || 'sh92Ia4P';
  $('subMasterId').value = localStorage.getItem(KEYS.SUB_MASTER) || 'ePhfxmdW';
  $('subFolderId').value = localStorage.getItem(KEYS.SUB_FOLDER) || 'clSYQESf';

  function saveLocalChannels() { localStorage.setItem(KEYS.CHANNELS, JSON.stringify(state.channels)); }
  function saveLocalUpnext() { localStorage.setItem(KEYS.UPNEXT, JSON.stringify(state.comingUpNext)); }
  function saveLocalSubs() { localStorage.setItem(KEYS.SUBS, JSON.stringify(state.subs)); }

  // Populate selects & presets
  CATEGORIES.forEach(([v, l]) => { const o = document.createElement('option'); o.value = v; o.textContent = l; $('chFormCategory').appendChild(o); });
  [1, 3, 5, 10, 15].forEach((n) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = n;
    b.className = 'rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800';
    b.onclick = () => { $('sfDevLimit').value = n; $('sfDevLimitLabel').textContent = `Device Limit (${n})`; };
    $('sfDevPresets').appendChild(b);
  });
  $('sfDevLimit').oninput = (e) => { $('sfDevLimitLabel').textContent = `Device Limit (${e.target.value})`; };

  // Theme & Navigation
  function applyTheme(t) {
    document.documentElement.classList.toggle('dark', t === 'dark');
    localStorage.setItem(KEYS.THEME, t);
    $('themeToggleLabel').textContent = t === 'dark' ? 'Light Mode' : 'Dark Mode';
    $('themeToggleBadge').textContent = t;
  }
  applyTheme(localStorage.getItem(KEYS.THEME) === 'light' ? 'light' : 'dark');
  $('themeToggleBtn').onclick = () => applyTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark');

  function switchTab(tab) {
    state.tab = tab;
    window.location.hash = tab;
    ['channels', 'subscriptions', 'zedstream'].forEach((t) => $(`view-${t}`).classList.toggle('hidden', t !== tab));
    const titles = { channels: 'Channel Manager', subscriptions: 'Sub Manager', zedstream: 'Zed Stream' };
    $('headerTitle').textContent = titles[tab];
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.className = `nav-btn flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
        active ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
      }`;
    });
    $('sidebar').classList.add('-translate-x-full');
    $('mobileOverlay').classList.add('hidden');
  }
  document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); switchTab(b.dataset.tab); }));
  document.querySelectorAll('[data-tab-jump]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tabJump)));
  $('openSidebarBtn').onclick = () => { $('sidebar').classList.remove('-translate-x-full'); $('mobileOverlay').classList.remove('hidden'); };
  $('closeSidebarBtn').onclick = $('mobileOverlay').onclick = () => { $('sidebar').classList.add('-translate-x-full'); $('mobileOverlay').classList.add('hidden'); };

  // Vault events
  [$('sidebarVaultBtn'), $('headerVaultBtn'), $('chVaultShortcut'), $('chUnsyncedVaultBtn')].forEach((el) => el.addEventListener('click', () => openModal('vaultModal')));
  $('vaultForm').onsubmit = (e) => {
    e.preventDefault();
    try {
      const token = encodeKey($('vaultInput').value);
      decodeKey(token);
      localStorage.setItem(KEYS.ENCODED_KEY, token);
      $('vaultInput').value = '';
      refreshVaultUI();
      renderChannels();
      toast('success', 'Encoded token activated');
      if (state.subs.length === 0) fetchSubs();
    } catch (err) { toast('error', 'Encoding failed', err.message); }
  };
  $('copyEncodedBtn').onclick = () => navigator.clipboard.writeText(localStorage.getItem(KEYS.ENCODED_KEY) || '').then(() => toast('success', 'Encoded token copied'));
  $('clearEncodedBtn').onclick = () => { localStorage.removeItem(KEYS.ENCODED_KEY); refreshVaultUI(); renderChannels(); toast('info', 'Stored token cleared'); };

  // --- Render Coming Up Next & Channels ---
  function countdown(t) {
    if (!t) return { label: 'Unscheduled', cls: 'text-slate-400' };
    const d = new Date(t);
    if (isNaN(d)) return { label: t, cls: 'text-slate-400' };
    const diff = d - Date.now(), mins = Math.floor(Math.abs(diff) / 60000);
    if (diff <= 0 && mins <= 90) return { label: 'LIVE NOW', cls: 'text-emerald-600 dark:text-emerald-400' };
    if (diff < 0) return { label: `Ended ${mins > 60 ? Math.floor(mins / 60) + 'h ' : ''}${mins % 60}m ago`, cls: 'text-slate-400' };
    const hrs = Math.floor(mins / 60);
    return { label: hrs > 24 ? `Starts in ${Math.floor(hrs / 24)}d ${hrs % 24}h` : hrs > 0 ? `Starts in ${hrs}h ${mins % 60}m` : `Starts in ${Math.max(1, mins)}m`, cls: 'text-amber-600 dark:text-amber-400' };
  }

  function renderUpnext() {
    const grid = $('upnextGrid');
    if (!state.comingUpNext.length) {
      grid.innerHTML = `<div class="col-span-full py-6 text-center text-xs text-slate-500">No upcoming broadcasts scheduled.</div>`;
      return;
    }
    grid.innerHTML = state.comingUpNext.map((u) => {
      const cd = countdown(u.time);
      const img = safeUrl(u.img);
      const lnk = safeUrl(u.link);
      return `<div class="flex gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
        <div class="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-200/70 dark:border-slate-800 dark:bg-slate-800 flex items-center justify-center text-xs text-slate-400">
          ${img ? `<img src="${esc(img)}" referrerpolicy="no-referrer" class="h-full w-full object-cover" onerror="this.remove()" />` : 'TV'}
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-start justify-between gap-2">
            <p class="truncate text-sm font-semibold">${esc(u.title)}</p>
            <div class="flex shrink-0 gap-1 text-xs">
              <button type="button" data-un-edit="${esc(u.id)}" class="rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800">Edit</button>
              <button type="button" data-un-del="${esc(u.id)}" class="rounded px-1.5 py-0.5 text-red-600 hover:bg-red-100 dark:hover:bg-red-950">Del</button>
            </div>
          </div>
          <p class="mt-0.5 text-xs text-slate-500">${esc(u.channel)} · <span class="font-mono font-medium ${cd.cls}">${esc(cd.label)}</span></p>
          ${u.note ? `<p class="mt-0.5 truncate text-xs text-slate-500">${esc(u.note)}</p>` : ''}
          ${lnk ? `<a href="${esc(lnk)}" target="_blank" rel="noopener noreferrer" class="mt-1 inline-block text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400">Open Stream</a>` : ''}
        </div>
      </div>`;
    }).join('');
    grid.querySelectorAll('[data-un-edit]').forEach((b) => b.onclick = () => {
      const item = state.comingUpNext.find((x) => x.id === b.dataset.unEdit);
      if (!item) return;
      state.editingUpnextId = item.id;
      $('upnextModalTitle').textContent = 'Edit Scheduled Event';
      $('unTitle').value = item.title; $('unChannel').value = item.channel;
      $('unTime').value = (item.time || '').slice(0, 16); $('unNote').value = item.note || '';
      $('unImg').value = item.img || ''; $('unLink').value = item.link || '';
      openModal('upnextModal');
    });
    grid.querySelectorAll('[data-un-del]').forEach((b) => b.onclick = () => {
      const item = state.comingUpNext.find((x) => x.id === b.dataset.unDel);
      askConfirm('Remove scheduled event?', `Remove "${item?.title}"?`, () => {
        state.comingUpNext = state.comingUpNext.filter((x) => x.id !== b.dataset.unDel);
        saveLocalUpnext(); renderUpnext();
      });
    });
  }

  function renderZedLiveList() {
    const liveChannels = state.channels.filter(isChannelEnabled);
    const hiddenDisabled = state.channels.length - liveChannels.length;
    $('zedLiveTitle').textContent = `Published Live Stream List (${liveChannels.length})`;
    $('zedLiveDesc').textContent = `Only active channels are included in the live stream broadcast feed${hiddenDisabled > 0 ? ` · ${hiddenDisabled} disabled excluded` : ''}.`;
    $('zedLiveBody').innerHTML = liveChannels.length ? liveChannels.map((c) => {
      const logo = safeUrl(c.logo);
      const catL = (CATEGORIES.find((x) => x[0] === c.category) || [c.category, c.category])[1];
      const activeUrl = (c.link1Enabled && c.link1) ? c.link1 : (c.link2Enabled ? c.link2 : '');
      return `<tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-2.5 pr-4"><div class="flex items-center gap-2.5"><div class="h-7 w-7 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 flex items-center justify-center text-[10px] font-bold">${logo ? `<img src="${esc(logo)}" referrerpolicy="no-referrer" class="h-full w-full object-cover" onerror="this.remove()" />` : esc(c.name.slice(0, 2).toUpperCase())}</div><span class="font-medium">${esc(c.name)}</span></div></td>
        <td class="py-2.5 pr-4 text-xs text-slate-500">${esc(catL)}</td>
        <td class="py-2.5 pr-4 font-mono text-xs text-slate-500"><span class="block max-w-xs truncate">${esc(activeUrl || 'No stream URL')}</span></td>
        <td class="py-2.5 text-right text-xs text-slate-500">${c.drm?.type === 'clearkey' ? 'ClearKey DRM' : 'Open Stream'}</td>
      </tr>`;
    }).join('') : `<tr><td colspan="4" class="py-8 text-center text-xs text-slate-500">No active channels published to the live stream list.</td></tr>`;
  }

  function renderChannels() {
    const activeChannels = state.channels.filter(isChannelEnabled);
    const disabledChannels = state.channels.filter((c) => !isChannelEnabled(c));
    const activeCount = activeChannels.length;
    const disabledCount = disabledChannels.length;

    $('chStatTotal').textContent = activeCount;
    $('chStatSplit').textContent = `${disabledCount} disabled · ${state.channels.length} total`;
    $('chStatCats').textContent = new Set(activeChannels.map((c) => c.category)).size;
    $('chStatFileId').textContent = $('chPasteId').value.trim() || '—';
    $('chStatLastSync').textContent = state.chLastSync || 'Pending';
    $('chStatSyncDesc').textContent = state.chUnsynced ? 'Unsynced changes pending' : 'Local & cloud status';

    // Unsynced banner
    const hasKey = Boolean(getActiveKey());
    $('chUnsyncedBanner').classList.toggle('hidden', !state.chUnsynced);
    $('chUnsyncedBanner').classList.toggle('flex', state.chUnsynced);
    $('chUnsyncedVaultBtn').classList.toggle('hidden', hasKey);
    $('chUnsyncedText').textContent = hasKey
      ? 'Local channel changes have not been synced to Pastefy yet.'
      : 'Local changes saved. Unlock Key Vault and click Sync Now to update the remote live stream feed.';

    // Status segmented tabs
    $('chStatusBar').innerHTML = [
      ['live', `Live Stream (${activeCount})`],
      ['disabled', `Disabled (${disabledCount})`],
      ['all', `All (${state.channels.length})`]
    ].map(([id, label]) =>
      `<button type="button" data-ch-status="${id}" class="whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${state.chStatus === id ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100' : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'}">${label}</button>`
    ).join('');
    $('chStatusBar').querySelectorAll('[data-ch-status]').forEach((b) => b.onclick = () => {
      state.chStatus = b.dataset.chStatus;
      renderChannels();
    });

    const statusScoped = state.chStatus === 'live' ? activeChannels : state.chStatus === 'disabled' ? disabledChannels : state.channels;

    // Category bar scoped to status
    $('chCatBar').innerHTML = `<button type="button" data-cat="all" class="whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium ${state.chCat === 'all' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'}">All (${statusScoped.length})</button>` +
      CATEGORIES.map(([v, l]) => {
        const cnt = statusScoped.filter((c) => c.category === v).length;
        return `<button type="button" data-cat="${v}" class="whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium ${state.chCat === v ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'}">${l}${cnt ? ` (${cnt})` : ''}</button>`;
      }).join('');
    $('chCatBar').querySelectorAll('[data-cat]').forEach((b) => b.onclick = () => { state.chCat = b.dataset.cat; renderChannels(); });

    $('chOrderHead').classList.toggle('hidden', !state.chReorder);
    $('chReorderBtn').className = `whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium ${state.chReorder ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800'}`;

    const q = state.chSearch.trim().toLowerCase();
    const filtered = statusScoped.filter((c) => (state.chCat === 'all' || c.category === state.chCat) && (!q || c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || c.id.toLowerCase().includes(q)));

    // Bulk selection sync
    state.chSelected = state.chSelected.filter((id) => state.channels.some((c) => c.id === id));
    const selectedSet = new Set(state.chSelected);
    const selCount = state.chSelected.length;
    const visibleSelCount = filtered.filter((c) => selectedSet.has(c.id)).length;
    const allVis = filtered.length > 0 && visibleSelCount === filtered.length;
    const someVis = visibleSelCount > 0 && !allVis;

    $('chSelectAll').checked = allVis;
    $('chSelectAll').indeterminate = someVis;
    $('chSelectAll').onclick = () => {
      if (allVis) {
        const visIds = new Set(filtered.map((c) => c.id));
        state.chSelected = state.chSelected.filter((id) => !visIds.has(id));
      } else {
        const merged = new Set(state.chSelected);
        filtered.forEach((c) => merged.add(c.id));
        state.chSelected = Array.from(merged);
      }
      renderChannels();
    };

    $('chBulkBtn').disabled = selCount === 0;
    $('chBulkBtn').textContent = `Bulk Actions${selCount > 0 ? ` (${selCount})` : ''} ▾`;
    $('chBulkBtn').className = `whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${selCount > 0 ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700' : 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-600'}`;
    if (selCount === 0) state.chBulkMenuOpen = false;
    $('chBulkMenu').classList.toggle('hidden', !state.chBulkMenuOpen || selCount === 0);
    $('chBulkBtn').setAttribute('aria-expanded', String(state.chBulkMenuOpen && selCount > 0));

    $('chBulkBanner').classList.toggle('hidden', selCount === 0);
    $('chBulkBanner').classList.toggle('flex', selCount > 0);
    $('chBulkCount').textContent = `${selCount} channel${selCount === 1 ? '' : 's'} selected`;

    if (!filtered.length) {
      const emptyMsg = state.chStatus === 'disabled'
        ? 'No disabled channels.'
        : state.chStatus === 'live' && state.channels.length > 0
          ? 'No active live channels match your filters.'
          : 'No channels match your filters.';
      $('chTableBody').innerHTML = `<tr><td colspan="${state.chReorder ? 7 : 6}" class="py-10 text-center text-xs text-slate-500">${emptyMsg}</td></tr>`;
      renderZedLiveList();
      return;
    }

    $('chTableBody').innerHTML = filtered.map((c) => {
      const logo = safeUrl(c.logo);
      const catL = (CATEGORIES.find((x) => x[0] === c.category) || [c.category, c.category])[1];
      const enabled = isChannelEnabled(c);
      const isSel = selectedSet.has(c.id);
      return `<tr draggable="${state.chReorder}" data-ch-row="${esc(c.id)}" class="hover:bg-slate-50 dark:hover:bg-slate-800/40 ${isSel ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''} ${!enabled ? 'opacity-70' : ''}">
        <td class="py-3 pr-2"><input type="checkbox" data-ch-sel="${esc(c.id)}" ${isSel ? 'checked' : ''} aria-label="Select ${esc(c.name)}" class="h-4 w-4 rounded border-slate-300 accent-blue-600 dark:border-slate-700" /></td>
        ${state.chReorder ? `<td class="py-3 pr-3"><div class="flex items-center gap-1"><button type="button" data-nudge="-1" data-id="${esc(c.id)}" class="rounded px-1.5 py-0.5 text-xs hover:bg-slate-200 dark:hover:bg-slate-700">↑</button><button type="button" data-nudge="1" data-id="${esc(c.id)}" class="rounded px-1.5 py-0.5 text-xs hover:bg-slate-200 dark:hover:bg-slate-700">↓</button></div></td>` : ''}
        <td class="py-3 pr-4"><div class="flex items-center gap-3"><div class="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 flex items-center justify-center text-xs font-bold">${logo ? `<img src="${esc(logo)}" referrerpolicy="no-referrer" class="h-full w-full object-cover" onerror="this.remove()" />` : esc(c.name.slice(0, 2).toUpperCase())}</div><div class="min-w-0"><p class="truncate font-semibold">${esc(c.name)}</p><p class="truncate font-mono text-[11px] text-slate-500">${esc(c.id)}</p></div></div></td>
        <td class="py-3 pr-4 text-xs text-slate-500 whitespace-nowrap">${esc(catL)} · ${c.drm?.type === 'clearkey' ? '<span class="font-medium text-amber-600 dark:text-amber-400">ClearKey DRM</span>' : 'Open Stream'}</td>
        <td class="py-3 pr-4"><div class="flex gap-1.5"><button type="button" data-link="1" data-id="${esc(c.id)}" class="whitespace-nowrap rounded border px-2 py-1 font-mono text-[11px] ${c.link1Enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-400' : 'border-slate-200 text-slate-400 dark:border-slate-700'}">Code 1 ${c.link1Enabled ? 'ON' : 'OFF'}</button><button type="button" data-link="2" data-id="${esc(c.id)}" class="whitespace-nowrap rounded border px-2 py-1 font-mono text-[11px] ${c.link2Enabled ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-400' : 'border-slate-200 text-slate-400 dark:border-slate-700'}">Code 2 ${c.link2Enabled ? 'ON' : 'OFF'}</button></div></td>
        <td class="py-3 pr-4"><button type="button" data-toggle-en="${esc(c.id)}" class="whitespace-nowrap rounded border px-2.5 py-1 text-xs font-medium ${enabled ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-400' : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'}">${enabled ? 'Live Active' : 'Disabled'}</button></td>
        <td class="py-3 text-right whitespace-nowrap text-xs"><button type="button" data-ch-dup="${esc(c.id)}" class="rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">Copy</button> <button type="button" data-ch-edit="${esc(c.id)}" class="rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">Edit</button> <button type="button" data-ch-del="${esc(c.id)}" class="rounded px-2 py-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">Del</button></td>
      </tr>`;
    }).join('');

    const tbody = $('chTableBody');
    tbody.querySelectorAll('[data-ch-sel]').forEach((cb) => cb.onchange = () => {
      const id = cb.dataset.chSel;
      if (state.chSelected.includes(id)) state.chSelected = state.chSelected.filter((x) => x !== id);
      else state.chSelected.push(id);
      renderChannels();
    });
    tbody.querySelectorAll('[data-link]').forEach((b) => b.onclick = () => {
      const ch = state.channels.find((x) => x.id === b.dataset.id); if (!ch) return;
      const n1 = b.dataset.link === '1' ? !ch.link1Enabled : ch.link1Enabled;
      const n2 = b.dataset.link === '2' ? !ch.link2Enabled : ch.link2Enabled;
      if (!n1 && !n2) return toast('warning', 'At least one link code must stay enabled');
      ch.link1Enabled = n1; ch.link2Enabled = n2; mutateChannels();
    });
    tbody.querySelectorAll('[data-toggle-en]').forEach((b) => b.onclick = () => {
      const ch = state.channels.find((x) => x.id === b.dataset.toggleEn); if (!ch) return;
      const nowEnabled = !isChannelEnabled(ch);
      ch.enabled = nowEnabled;
      mutateChannels(nowEnabled ? `"${ch.name}" restored to Live Stream` : `"${ch.name}" disabled and removed from Live Stream`);
    });
    tbody.querySelectorAll('[data-ch-dup]').forEach((b) => b.onclick = () => {
      const ch = state.channels.find((x) => x.id === b.dataset.chDup); if (!ch) return;
      state.channels.push({ ...JSON.parse(JSON.stringify(ch)), id: genId('ch'), name: `${ch.name} (Copy)` });
      mutateChannels('Channel duplicated');
    });
    tbody.querySelectorAll('[data-ch-edit]').forEach((b) => b.onclick = () => {
      const ch = state.channels.find((x) => x.id === b.dataset.chEdit); if (!ch) return;
      state.editingChannelId = ch.id;
      $('channelModalTitle').textContent = `Edit Channel — ${ch.name}`;
      $('chFormName').value = ch.name; $('chFormCategory').value = ch.category; $('chFormLogo').value = ch.logo || '';
      $('chFormL1').value = ch.link1 || ''; $('chFormL1En').checked = ch.link1Enabled !== false;
      $('chFormL2').value = ch.link2 || ''; $('chFormL2En').checked = Boolean(ch.link2Enabled);
      $('chFormEnabled').checked = isChannelEnabled(ch);
      $('chFormDrmType').value = ch.drm?.type === 'clearkey' ? 'clearkey' : 'none';
      $('chFormKid').value = ch.drm?.keyId || ''; $('chFormKey').value = ch.drm?.key || ''; $('chFormLic').value = ch.drm?.licenseUrl || '';
      $('chDrmFields').classList.toggle('hidden', $('chFormDrmType').value !== 'clearkey');
      $('chDrmFields').classList.toggle('grid', $('chFormDrmType').value === 'clearkey');
      openModal('channelModal');
    });
    tbody.querySelectorAll('[data-ch-del]').forEach((b) => b.onclick = () => {
      const ch = state.channels.find((x) => x.id === b.dataset.chDel);
      askConfirm('Delete channel?', `Delete "${ch?.name}"?`, () => {
        state.channels = state.channels.filter((x) => x.id !== b.dataset.chDel);
        mutateChannels('Channel deleted');
      });
    });
    tbody.querySelectorAll('[data-nudge]').forEach((b) => b.onclick = () => {
      const i = state.channels.findIndex((x) => x.id === b.dataset.id), t = i + Number(b.dataset.nudge);
      if (i < 0 || t < 0 || t >= state.channels.length) return;
      const [m] = state.channels.splice(i, 1); state.channels.splice(t, 0, m); mutateChannels();
    });
    tbody.querySelectorAll('[data-ch-row]').forEach((row) => {
      row.ondragstart = () => { state.draggedChId = row.dataset.chRow; };
      row.ondragover = (e) => { if (state.chReorder) e.preventDefault(); };
      row.ondrop = () => {
        if (!state.chReorder || !state.draggedChId || state.draggedChId === row.dataset.chRow) return;
        const fi = state.channels.findIndex((c) => c.id === state.draggedChId);
        const ti = state.channels.findIndex((c) => c.id === row.dataset.chRow);
        if (fi > -1 && ti > -1) { const [m] = state.channels.splice(fi, 1); state.channels.splice(ti, 0, m); mutateChannels(); }
        state.draggedChId = null;
      };
    });

    renderZedLiveList();
  }

  // Bulk Actions
  function runBulkChannelAction(mode) {
    if (!state.chSelected.length) return;
    const targetSet = new Set(state.chSelected);
    const count = state.chSelected.length;
    state.channels = state.channels.map((c) => {
      if (!targetSet.has(c.id)) return c;
      const cur = isChannelEnabled(c);
      return { ...c, enabled: mode === 'enable' ? true : mode === 'disable' ? false : !cur };
    });
    state.chSelected = [];
    state.chBulkMenuOpen = false;
    const msg = mode === 'enable' ? `Enabled ${count} channel(s)` : mode === 'disable' ? `Disabled ${count} channel(s)` : `Toggled ${count} channel(s)`;
    mutateChannels(msg);
  }

  $('chBulkBtn').onclick = (e) => {
    e.stopPropagation();
    if (!state.chSelected.length) return;
    state.chBulkMenuOpen = !state.chBulkMenuOpen;
    $('chBulkMenu').classList.toggle('hidden', !state.chBulkMenuOpen);
    $('chBulkBtn').setAttribute('aria-expanded', String(state.chBulkMenuOpen));
  };
  document.addEventListener('click', (e) => {
    if (state.chBulkMenuOpen && !$('chBulkWrap').contains(e.target)) {
      state.chBulkMenuOpen = false;
      $('chBulkMenu').classList.add('hidden');
      $('chBulkBtn').setAttribute('aria-expanded', 'false');
    }
  });
  document.querySelectorAll('[data-bulk-mode]').forEach((b) => b.onclick = () => runBulkChannelAction(b.dataset.bulkMode));
  $('chBulkMenuClear').onclick = $('chBulkClrBtn').onclick = () => { state.chSelected = []; state.chBulkMenuOpen = false; renderChannels(); };
  $('chBulkEnBtn').onclick = () => runBulkChannelAction('enable');
  $('chBulkDisBtn').onclick = () => runBulkChannelAction('disable');
  $('chBulkTogBtn').onclick = () => runBulkChannelAction('toggle');

  // Channel Sync & Fetch
  function buildChannelPayload() {
    return {
      comingUpNext: state.comingUpNext,
      channels: state.channels.filter(isChannelEnabled).map((c) => ({ ...c, enabled: true, img: c.logo || '', link: c.link1 || '', badge: c.badge || c.category })),
      updatedAt: new Date().toISOString()
    };
  }

  async function syncChannels(silent = false) {
    const id = $('chPasteId').value.trim();
    if (!id) { if (!silent) toast('warning', 'Enter Paste ID'); return; }
    try {
      await pastefyReq(`/paste/${encodeURIComponent(id)}`, 'PUT', { title: `Channels_Lineup_${id}`, content: JSON.stringify(buildChannelPayload(), null, 2) }, true);
      state.chLastSync = new Date().toLocaleTimeString();
      state.chUnsynced = false;
      renderChannels();
      if (!silent) toast('success', 'Synced to Pastefy');
    } catch (err) {
      state.chUnsynced = true;
      renderChannels();
      if (!silent) toast('error', 'Sync failed', err.message);
    }
  }

  function mutateChannels(toastTitle = '') {
    saveLocalChannels();
    if (getActiveKey() && $('chPasteId').value.trim()) {
      renderChannels();
      syncChannels(true).then(() => {
        if (toastTitle) toast('success', toastTitle, 'Updated live stream list & cloud.');
      });
    } else {
      state.chUnsynced = true;
      renderChannels();
      if (toastTitle) toast('info', toastTitle, 'Sync to Cloud when ready to update remote feeds.');
    }
  }

  async function fetchChannels() {
    const id = $('chPasteId').value.trim();
    if (!id) return toast('warning', 'Enter a Paste ID');
    localStorage.setItem(KEYS.CH_PASTE, id);
    try {
      const p = await pastefyReq(`/paste/${encodeURIComponent(id)}`);
      const norm = normChannels(JSON.parse(p.content));
      const localDisabled = state.channels.filter((c) => !isChannelEnabled(c));
      const localDisabledIds = new Set(localDisabled.map((c) => c.id));
      const merged = norm.channels.map((remoteCh) => localDisabledIds.has(remoteCh.id) ? { ...remoteCh, enabled: false } : remoteCh);
      localDisabled.forEach((d) => { if (!merged.some((m) => m.id === d.id)) merged.push(d); });
      state.channels = merged;
      if (norm.comingUpNext.length) { state.comingUpNext = norm.comingUpNext; saveLocalUpnext(); renderUpnext(); }
      state.chLastSync = new Date().toLocaleTimeString();
      state.chUnsynced = false;
      saveLocalChannels(); renderChannels();
      toast('success', 'Cloud channels loaded', `${norm.channels.length} channel(s)`);
    } catch (err) { toast('error', 'Fetch failed', err.message); }
  }

  $('chFetchBtn').onclick = fetchChannels;
  $('chSyncBtn').onclick = $('chUnsyncedSyncBtn').onclick = () => syncChannels(false);
  $('chNewPasteBtn').onclick = async () => {
    try {
      const r = await pastefyReq('/paste', 'POST', { title: 'Channel_Manager_Lineup', type: 'PASTE', visibility: 'UNLISTED', content: JSON.stringify(buildChannelPayload(), null, 2) }, true);
      if (r.paste?.id) {
        $('chPasteId').value = r.paste.id;
        localStorage.setItem(KEYS.CH_PASTE, r.paste.id);
        state.chLastSync = new Date().toLocaleTimeString();
        state.chUnsynced = false;
        renderChannels();
        toast('success', 'Created paste', r.paste.id);
      }
    } catch (err) { toast('error', 'Create failed', err.message); }
  };
  $('upnextSyncBtn').onclick = async () => {
    try {
      const pid = localStorage.getItem(KEYS.UPNEXT_PASTE) || '';
      const content = JSON.stringify({ comingUpNext: state.comingUpNext, updatedAt: new Date().toISOString() }, null, 2);
      if (pid) await pastefyReq(`/paste/${encodeURIComponent(pid)}`, 'PUT', { title: 'ComingUpNext_Data', content }, true);
      else { const r = await pastefyReq('/paste', 'POST', { title: 'ComingUpNext_Data', type: 'PASTE', visibility: 'UNLISTED', content }, true); if (r.paste?.id) localStorage.setItem(KEYS.UPNEXT_PASTE, r.paste.id); }
      toast('success', 'Schedule synced');
    } catch (err) { toast('error', 'Schedule sync failed', err.message); }
  };

  $('chAddBtn').onclick = () => {
    state.editingChannelId = null; $('channelModalTitle').textContent = 'Add Channel';
    $('channelForm').reset(); $('chFormL1En').checked = true; $('chFormEnabled').checked = true;
    $('chDrmFields').classList.add('hidden'); $('chDrmFields').classList.remove('grid');
    openModal('channelModal');
  };
  $('chFormDrmType').onchange = () => {
    const ck = $('chFormDrmType').value === 'clearkey';
    $('chDrmFields').classList.toggle('hidden', !ck); $('chDrmFields').classList.toggle('grid', ck);
  };
  $('channelForm').onsubmit = (e) => {
    e.preventDefault();
    if (!$('chFormL1En').checked && !$('chFormL2En').checked) return toast('warning', 'Enable at least Link Code 1 or 2');
    const next = {
      id: state.editingChannelId || genId('ch'), name: $('chFormName').value.trim(), category: $('chFormCategory').value,
      logo: $('chFormLogo').value.trim(), link1: $('chFormL1').value.trim(), link1Enabled: $('chFormL1En').checked,
      link2: $('chFormL2').value.trim(), link2Enabled: $('chFormL2En').checked, enabled: $('chFormEnabled').checked,
      drm: $('chFormDrmType').value === 'clearkey' ? { type: 'clearkey', keyId: $('chFormKid').value.trim(), key: $('chFormKey').value.trim(), licenseUrl: $('chFormLic').value.trim() } : { type: 'none' }
    };
    if (state.editingChannelId) state.channels = state.channels.map((c) => c.id === state.editingChannelId ? next : c);
    else state.channels.push(next);
    closeModal('channelModal');
    mutateChannels(next.enabled ? 'Channel saved' : `"${next.name}" saved as disabled`);
  };
  $('upnextAddBtn').onclick = () => { state.editingUpnextId = null; $('upnextModalTitle').textContent = 'Add Scheduled Event'; $('upnextForm').reset(); openModal('upnextModal'); };
  $('upnextForm').onsubmit = (e) => {
    e.preventDefault();
    const next = { id: state.editingUpnextId || genId('next'), title: $('unTitle').value.trim(), channel: $('unChannel').value.trim(), time: $('unTime').value, note: $('unNote').value.trim(), img: $('unImg').value.trim(), link: $('unLink').value.trim() };
    if (state.editingUpnextId) state.comingUpNext = state.comingUpNext.map((u) => u.id === state.editingUpnextId ? next : u);
    else state.comingUpNext.push(next);
    saveLocalUpnext(); renderUpnext(); closeModal('upnextModal');
  };

  $('chSearchInput').oninput = (e) => { state.chSearch = e.target.value; renderChannels(); };
  $('chReorderBtn').onclick = () => { state.chReorder = !state.chReorder; renderChannels(); };
  document.querySelectorAll('[data-ch-sort]').forEach((b) => b.onclick = () => {
    const m = b.dataset.chSort;
    if (m === 'az') state.channels.sort((a, b) => a.name.localeCompare(b.name));
    if (m === 'za') state.channels.sort((a, b) => b.name.localeCompare(a.name));
    if (m === 'category') state.channels.sort((a, b) => a.category.localeCompare(b.category));
    mutateChannels();
  });
  $('chExportBtn').onclick = () => { $('exportJsonPre').textContent = JSON.stringify(buildChannelPayload(), null, 2); openModal('exportModal'); };
  $('copyExportBtn').onclick = () => navigator.clipboard.writeText($('exportJsonPre').textContent).then(() => toast('success', 'Export JSON copied'));
  $('dlExportBtn').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([$('exportJsonPre').textContent], { type: 'application/json' })); a.download = 'channels.json'; a.click(); };
  $('chImportBtn').onclick = () => $('chImportFile').click();
  $('chImportFile').onchange = async (e) => {
    const f = e.target.files?.[0]; if (!f) return;
    try { const norm = normChannels(JSON.parse(await f.text())); state.channels = norm.channels; if (norm.comingUpNext.length) { state.comingUpNext = norm.comingUpNext; saveLocalUpnext(); renderUpnext(); } mutateChannels('JSON imported'); }
    catch { toast('error', 'Invalid JSON file'); } finally { e.target.value = ''; }
  };
  $('chClearBtn').onclick = () => askConfirm('Clear all channels?', 'Removes all channels from local workspace.', () => { state.channels = []; state.chSelected = []; state.chUnsynced = true; saveLocalChannels(); renderChannels(); });

  // --- Subscriptions & Zed Stream ---
  function daysRemaining(dStr) { if (!dStr) return 0; const d = new Date(dStr); if (isNaN(d)) return 0; d.setHours(23, 59, 59, 999); return Math.ceil((d - Date.now()) / 86400000); }
  function subStatus(s) { if (s.billingCycle === 'lifetime') return 'active'; const d = daysRemaining(s.expiryDate); return d < 0 ? 'expired' : d <= 3 ? 'expiring' : 'active'; }
  function monthlyZmw(p, c) { return c === 'monthly' ? p : c === 'quarterly' ? p / 3 : c === 'yearly' ? p / 12 : 0; }
  function nextExpiry(cur, cyc, beh) {
    const b = (beh === 'extend_cycle' && cur && !isNaN(new Date(cur))) ? new Date(cur) : new Date();
    if (beh === 'extend_cycle' && b < Date.now()) b.setTime(Date.now());
    if (cyc === 'monthly') b.setMonth(b.getMonth() + 1);
    else if (cyc === 'quarterly') b.setMonth(b.getMonth() + 3);
    else if (cyc === 'yearly') b.setFullYear(b.getFullYear() + 1);
    else b.setFullYear(b.getFullYear() + 50);
    return b.toISOString().split('T')[0];
  }

  function validateZed(s) {
    const reasons = [];
    const dl = s.billingCycle === 'lifetime' ? 9999 : daysRemaining(s.expiryDate);
    const dc = (s.devices || []).length, lim = s.deviceLimit || state.zed.defaultDeviceLimit || 3;
    if (!s._zedStreamCompatible) reasons.push('Missing Zed v2.0 flag');
    if (state.zed.enforceExpiry && s.billingCycle !== 'lifetime' && dl < 0) reasons.push(`Expired ${Math.abs(dl)}d ago`);
    if (state.zed.enforceDevices && dc > lim) reasons.push(`Devices (${dc}) > limit (${lim})`);
    if (state.zed.enforceTier && !TIERS.some((t) => t[0] === s.tier)) reasons.push('Invalid tier');
    if (!s.subEmail || !s.subEmail.includes('@')) reasons.push('Invalid email');
    return { s, granted: reasons.length === 0, reasons, dc, lim };
  }

  function renderSubsAndZed() {
    let active = 0, exp = 0, expd = 0, rev = 0, usedD = 0, totD = 0, prem = 0;
    state.subs.forEach((s) => {
      const st = subStatus(s);
      if (st === 'active') active++;
      if (st === 'expiring') { active++; exp++; }
      if (st === 'expired') expd++;
      if (st !== 'expired') rev += monthlyZmw(s.price, s.billingCycle);
      usedD += (s.devices || []).length; totD += s.deviceLimit || 1;
      if ((TIERS.find((t) => t[0] === s.tier) || [0, 0, 1])[2] >= 3) prem++;
    });
    $('subStatTotal').textContent = state.subs.length;
    $('subStatExpiredSub').textContent = `${expd} expired`;
    $('subStatActive').textContent = active;
    $('subStatExpiring').textContent = exp;
    $('subStatRev').textContent = fmtZmw(rev);
    $('subStatDevices').textContent = `${usedD}/${totD}`;
    $('subStatPremium').textContent = prem;
    $('subCloudStatus').textContent = state.subLastSync ? `Synced ${state.subLastSync}` : 'Not synced yet';
    $('expiringBanner').classList.toggle('hidden', exp === 0);
    $('expiringBanner').classList.toggle('flex', exp > 0);
    $('expiringBannerTitle').textContent = `${exp} subscription(s) expiring within 3 days`;

    $('tierDistGrid').innerHTML = TIERS.map(([v, l]) => {
      const m = state.subs.filter((s) => s.tier === v);
      const r = m.reduce((a, s) => a + monthlyZmw(s.price, s.billingCycle), 0);
      return `<div class="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60"><div class="flex justify-between text-xs"><span class="font-semibold">${l}</span><span class="font-mono font-bold">${m.length}</span></div><p class="mt-1 font-mono text-[11px] text-slate-500">${fmtZmw(r)}/mo</p></div>`;
    }).join('');

    $('subFilterTabs').innerHTML = [['all', 'All'], ['active', 'Active'], ['expiring', 'Expiring'], ['expired', 'Expired'], ['premium', 'Premium+']].map(([id, l]) =>
      `<button type="button" data-sf="${id}" class="rounded-md px-3 py-1.5 text-xs font-medium ${state.subFilter === id ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}">${l}</button>`
    ).join('');
    $('subFilterTabs').querySelectorAll('[data-sf]').forEach((b) => b.onclick = () => { state.subFilter = b.dataset.sf; renderSubsAndZed(); });

    const q = state.subSearch.trim().toLowerCase();
    const filtered = state.subs.filter((s) => {
      const st = subStatus(s);
      if (state.subFilter === 'active' && st === 'expired') return false;
      if (state.subFilter === 'expiring' && st !== 'expiring') return false;
      if (state.subFilter === 'expired' && st !== 'expired') return false;
      if (state.subFilter === 'premium' && (TIERS.find((t) => t[0] === s.tier) || [0, 0, 1])[2] < 3) return false;
      if (!q) return true;
      return (s.serviceName || '').toLowerCase().includes(q) || (s.subEmail || '').toLowerCase().includes(q) || (s.planName || '').toLowerCase().includes(q) || (s.tier || '').toLowerCase().includes(q);
    });
    filtered.sort((a, b) => {
      if (state.subSort === 'expiry-asc') return daysRemaining(a.expiryDate) - daysRemaining(b.expiryDate);
      if (state.subSort === 'expiry-desc') return daysRemaining(b.expiryDate) - daysRemaining(a.expiryDate);
      if (state.subSort === 'price-asc') return a.price - b.price;
      if (state.subSort === 'price-desc') return b.price - a.price;
      if (state.subSort === 'name-asc') return (a.serviceName || '').localeCompare(b.serviceName || '');
      if (state.subSort === 'name-desc') return (b.serviceName || '').localeCompare(a.serviceName || '');
      return ((TIERS.find((t) => t[0] === b.tier)?.[2] || 1) - (TIERS.find((t) => t[0] === a.tier)?.[2] || 1));
    });

    $('subTableBody').innerHTML = filtered.length ? filtered.map((s) => {
      const st = subStatus(s), d = daysRemaining(s.expiryDate);
      const stHtml = st === 'expired' ? `<span class="text-red-600 dark:text-red-400">Expired (${Math.abs(d)}d ago)</span>` : st === 'expiring' ? `<span class="text-amber-600 dark:text-amber-400">Expiring (${d}d left)</span>` : `<span class="text-emerald-600 dark:text-emerald-400">Active (${s.billingCycle === 'lifetime' ? '∞' : d + 'd left'})</span>`;
      return `<tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-3 pr-4"><p class="font-semibold">${esc(s.serviceName)}</p><p class="text-xs text-slate-500">${esc(s.subEmail)}</p></td>
        <td class="py-3 pr-4 text-xs"><p class="font-medium">${esc(s.planName)}</p><p class="capitalize text-slate-500">${esc(s.tier)} · ${esc(s.planType)}</p></td>
        <td class="py-3 pr-4"><p class="font-mono text-xs font-semibold">${fmtZmw(s.price)}</p><p class="text-[11px] capitalize text-slate-500">${esc(s.billingCycle)} · ${s.autoRenew ? 'Auto-renew' : 'Manual'}</p></td>
        <td class="py-3 pr-4 text-xs"><p class="font-mono">${s.billingCycle === 'lifetime' ? 'Lifetime' : esc(s.expiryDate)}</p><p class="font-medium">${stHtml}</p></td>
        <td class="py-3 pr-4"><button type="button" data-sub-dev="${esc(s.id)}" class="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-800">${(s.devices || []).length}/${s.deviceLimit}</button></td>
        <td class="py-3 text-right whitespace-nowrap text-xs">${s.billingCycle !== 'lifetime' ? `<button type="button" data-sub-ren="${esc(s.id)}" class="rounded px-2 py-1 text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400">Renew</button> ` : ''}<button type="button" data-sub-edit="${esc(s.id)}" class="rounded px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">Edit</button> <button type="button" data-sub-del="${esc(s.id)}" class="rounded px-2 py-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40">Del</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="6" class="py-10 text-center text-xs text-slate-500">No subscriptions found.</td></tr>`;

    const sb = $('subTableBody');
    sb.querySelectorAll('[data-sub-dev]').forEach((b) => b.onclick = () => { state.deviceSubId = b.dataset.subDev; renderDeviceModal(); openModal('deviceModal'); });
    sb.querySelectorAll('[data-sub-ren]').forEach((b) => b.onclick = () => {
      const s = state.subs.find((x) => x.id === b.dataset.subRen); if (!s) return;
      s.expiryDate = nextExpiry(s.expiryDate, s.billingCycle, s.renewalBehavior); s.updatedAt = new Date().toISOString();
      saveLocalSubs(); renderSubsAndZed(); if (getActiveKey()) syncSubs(true); toast('success', 'Renewed', `${s.serviceName} → ${s.expiryDate}`);
    });
    sb.querySelectorAll('[data-sub-edit]').forEach((b) => b.onclick = () => {
      const s = state.subs.find((x) => x.id === b.dataset.subEdit); if (!s) return;
      state.editingSubId = s.id; $('subModalTitle').textContent = `Edit — ${s.serviceName}`;
      $('sfName').value = s.serviceName; $('sfEmail').value = s.subEmail; $('sfPlanName').value = s.planName;
      $('sfPlanType').value = s.planType; $('sfTier').value = s.tier; $('sfDevLimit').value = s.deviceLimit;
      $('sfDevLimitLabel').textContent = `Device Limit (${s.deviceLimit})`;
      $('sfPrice').value = s.price; $('sfCycle').value = s.billingCycle; $('sfExpiry').value = (s.expiryDate || '').split('T')[0];
      $('sfAutoRenew').checked = s.autoRenew; $('sfRenewBehavior').value = s.renewalBehavior; $('sfNotes').value = s.notes || '';
      openModal('subModal');
    });
    sb.querySelectorAll('[data-sub-del]').forEach((b) => b.onclick = () => {
      const s = state.subs.find((x) => x.id === b.dataset.subDel);
      askConfirm('Delete subscription?', `Delete "${s?.serviceName}"?`, () => {
        state.subs = state.subs.filter((x) => x.id !== b.dataset.subDel); saveLocalSubs(); renderSubsAndZed(); if (getActiveKey()) syncSubs(true);
      });
    });

    const evals = state.subs.map(validateZed);
    $('zedHeaderMeta').textContent = `Master Index: ${state.zed.masterPasteId} · Folder: ${$('subFolderId').value || 'clSYQESf'} · Poll: ${state.zed.pollInterval}s`;
    $('zedAutoSyncCheck').checked = state.zed.autoSync;
    $('zedAutoSyncLabel').textContent = `Auto-Sync (${state.zed.pollInterval}s)`;
    $('zedStatReady').textContent = `${evals.filter((e) => e.s._zedStreamCompatible).length} / ${evals.length}`;
    $('zedStatGranted').textContent = evals.filter((e) => e.granted).length;
    $('zedStatBlocked').textContent = evals.filter((e) => !e.granted).length;
    $('zedStatDevices').textContent = evals.reduce((a, e) => a + e.dc, 0);
    $('zedTableBody').innerHTML = evals.length ? evals.map((e) => `<tr>
      <td class="py-3 pr-4"><p class="font-semibold">${esc(e.s.serviceName)}</p><p class="text-xs text-slate-500">${esc(e.s.subEmail)}</p></td>
      <td class="py-3 pr-4 text-xs capitalize">${esc(e.s.tier)} · <span class="font-mono">${e.s._zedStreamCompatible ? 'Zed v2.0' : 'Legacy'}</span></td>
      <td class="py-3 pr-4 font-mono text-xs">${e.dc} / ${e.lim}</td>
      <td class="py-3 pr-4 text-xs">${e.granted ? '<span class="font-medium text-emerald-600 dark:text-emerald-400">Granted</span>' : `<span class="font-medium text-red-600 dark:text-red-400">Blocked</span><p class="text-[11px] text-slate-500">${esc(e.reasons.join(' · '))}</p>`}</td>
      <td class="py-3 text-right"><button type="button" data-zed-inspect="${esc(e.s.id)}" class="rounded border border-slate-200 px-2.5 py-1 text-xs dark:border-slate-700">Inspect</button></td>
    </tr>`).join('') : `<tr><td colspan="5" class="py-10 text-center text-xs text-slate-500">No subscriptions to validate.</td></tr>`;
    $('zedTableBody').querySelectorAll('[data-zed-inspect]').forEach((b) => b.onclick = () => showValidation([evals.find((e) => e.s.id === b.dataset.zedInspect)]));

    renderZedLiveList();
  }

  function showValidation(list) {
    $('validationBody').innerHTML = list.filter(Boolean).map((e) => `<div class="rounded-lg border border-slate-200 p-3 dark:border-slate-800"><div class="flex justify-between"><div><p class="text-sm font-semibold">${esc(e.s.serviceName)}</p><p class="text-xs text-slate-500">${esc(e.s.subEmail)}</p></div><span class="text-xs font-semibold ${e.granted ? 'text-emerald-600' : 'text-red-600'}">${e.granted ? 'Granted' : 'Blocked'}</span></div>${e.reasons.length ? `<ul class="mt-2 list-disc pl-4 text-xs text-red-600">${e.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}</div>`).join('');
    openModal('validationModal');
  }

  function renderDeviceModal() {
    const s = state.subs.find((x) => x.id === state.deviceSubId); if (!s) return;
    const devs = s.devices || [];
    $('devModalTitle').textContent = `Device Slots — ${s.serviceName}`;
    $('devCapacityText').textContent = `${devs.length} / ${s.deviceLimit}`;
    $('devCapacityBar').style.width = `${Math.min(100, (devs.length / Math.max(1, s.deviceLimit)) * 100)}%`;
    $('devList').innerHTML = devs.length ? devs.map((d) => `<div class="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"><div><p class="font-semibold">${esc(d.name)}</p><p class="font-mono text-[11px] text-slate-500">${esc(d.type)}${d.identifier ? ' · ' + esc(d.identifier) : ''}</p></div><button type="button" data-rm-dev="${esc(d.id)}" class="text-red-600">Remove</button></div>`).join('') : '<p class="py-4 text-center text-xs text-slate-500">No devices registered.</p>';
    $('devList').querySelectorAll('[data-rm-dev]').forEach((b) => b.onclick = () => {
      s.devices = (s.devices || []).filter((d) => d.id !== b.dataset.rmDev);
      s.connectedDevices = s.devices.map((d) => d.identifier || d.id);
      saveLocalSubs(); renderDeviceModal(); renderSubsAndZed(); if (getActiveKey()) syncSubs(true);
    });
  }
  $('devAddForm').onsubmit = (e) => {
    e.preventDefault();
    const s = state.subs.find((x) => x.id === state.deviceSubId); if (!s) return;
    if ((s.devices || []).length >= s.deviceLimit) return toast('warning', 'Device limit reached');
    const ident = $('devNewIdent').value.trim();
    const dev = { id: genId('dev'), name: $('devNewName').value.trim(), type: $('devNewType').value, identifier: ident || undefined, addedAt: new Date().toISOString() };
    s.devices = [...(s.devices || []), dev];
    s.connectedDevices = s.devices.map((d) => d.identifier || d.id);
    $('devAddForm').reset(); saveLocalSubs(); renderDeviceModal(); renderSubsAndZed(); if (getActiveKey()) syncSubs(true);
  };

  async function fetchSubs() {
    const mid = $('subMasterId').value.trim(), fid = $('subFolderId').value.trim();
    localStorage.setItem(KEYS.SUB_MASTER, mid); localStorage.setItem(KEYS.SUB_FOLDER, fid);
    try {
      let content = null;
      if (mid) {
        try { content = (await pastefyReq(`/paste/${encodeURIComponent(mid)}`)).content; }
        catch (err) {
          if (!fid) throw err;
          const f = await pastefyReq(`/folder/${encodeURIComponent(fid)}`, 'GET', null, true);
          const fp = (f.pastes || []).find((p) => p.id === mid || p.title === 'subscription_master_index' || (p.content || '').includes('"subscriptions"'));
          if (!fp) throw err;
          content = fp.content; $('subMasterId').value = fp.id; localStorage.setItem(KEYS.SUB_MASTER, fp.id);
        }
      } else if (fid) {
        const f = await pastefyReq(`/folder/${encodeURIComponent(fid)}`, 'GET', null, true);
        const fp = (f.pastes || []).find((p) => p.title === 'subscription_master_index' || (p.content || '').includes('"subscriptions"'));
        if (fp) { content = fp.content; $('subMasterId').value = fp.id; }
      }
      if (!content) return toast('info', 'No master index found');
      state.subs = normSubs(JSON.parse(content), true);
      state.subLastSync = new Date().toLocaleTimeString();
      saveLocalSubs(); renderSubsAndZed(); toast('success', 'Subscriptions loaded', `${state.subs.length} record(s)`);
    } catch (err) { toast('error', 'Fetch failed', err.message); }
  }

  async function syncSubs(silent = false) {
    const mid = $('subMasterId').value.trim(), fid = $('subFolderId').value.trim();
    const now = new Date().toISOString();
    state.subs = state.subs.map((s) => ({ ...s, userEmail: s.userEmail || s.subEmail, subTier: s.tier, connectedDevices: (s.devices || []).map((d) => d.identifier || d.id), _zedStreamCompatible: true, _version: '2.0', _lastZedSync: now }));
    const payload = JSON.stringify({ _zedStreamCompatible: true, _version: '2.0', lastUpdated: now, subscriptions: state.subs }, null, 2);
    try {
      if (mid) await pastefyReq(`/paste/${encodeURIComponent(mid)}`, 'PUT', { title: 'subscription_master_index', content: payload, folder: fid || undefined }, true);
      else { const r = await pastefyReq('/paste', 'POST', { title: 'subscription_master_index', content: payload, folder: fid || undefined, visibility: 'UNLISTED' }, true); if (r.paste?.id) { $('subMasterId').value = r.paste.id; localStorage.setItem(KEYS.SUB_MASTER, r.paste.id); } }
      state.subLastSync = new Date().toLocaleTimeString(); saveLocalSubs(); renderSubsAndZed();
      if (!silent) toast('success', 'Subscriptions synced');
    } catch (err) { if (!silent) toast('error', 'Sync failed', err.message); }
  }

  $('subFetchBtn').onclick = fetchSubs;
  $('subSyncBtn').onclick = $('zedSyncBtn').onclick = () => syncSubs(false);
  $('subMasterId').oninput = (e) => { const v = e.target.value.trim(); localStorage.setItem(KEYS.SUB_MASTER, v); state.zed.masterPasteId = v; localStorage.setItem('zed_master_paste_id', v); };
  $('subFolderId').oninput = (e) => localStorage.setItem(KEYS.SUB_FOLDER, e.target.value.trim());
  $('subSearchInput').oninput = (e) => { state.subSearch = e.target.value; renderSubsAndZed(); };
  $('subSortSelect').onchange = (e) => { state.subSort = e.target.value; renderSubsAndZed(); };
  $('subAddBtn').onclick = () => {
    state.editingSubId = null; $('subModalTitle').textContent = 'Add Subscription'; $('subForm').reset();
    const d = new Date(); d.setMonth(d.getMonth() + 1); $('sfExpiry').value = d.toISOString().split('T')[0];
    $('sfDevLimit').value = 3; $('sfDevLimitLabel').textContent = 'Device Limit (3)'; $('sfAutoRenew').checked = true;
    openModal('subModal');
  };
  $('subForm').onsubmit = (e) => {
    e.preventDefault();
    const ex = state.subs.find((s) => s.id === state.editingSubId);
    const now = new Date().toISOString();
    const next = normSubs([{
      id: ex ? ex.id : genId('sub'), serviceName: $('sfName').value.trim(), subEmail: $('sfEmail').value.trim(),
      planName: $('sfPlanName').value.trim() || 'Standard Plan', planType: $('sfPlanType').value, tier: $('sfTier').value,
      deviceLimit: Number($('sfDevLimit').value), devices: ex ? ex.devices : [], price: Number($('sfPrice').value) || 0,
      billingCycle: $('sfCycle').value, expiryDate: $('sfExpiry').value, autoRenew: $('sfAutoRenew').checked,
      renewalBehavior: $('sfRenewBehavior').value, notes: $('sfNotes').value.trim(), createdAt: ex ? ex.createdAt : now, updatedAt: now
    }], true)[0];
    if (ex) state.subs = state.subs.map((s) => s.id === ex.id ? next : s);
    else state.subs.push(next);
    saveLocalSubs(); renderSubsAndZed(); closeModal('subModal'); if (getActiveKey()) syncSubs(true);
  };
  $('renewAllBtn').onclick = () => {
    state.subs.forEach((s) => { if (s.billingCycle !== 'lifetime' && daysRemaining(s.expiryDate) <= 3 && daysRemaining(s.expiryDate) >= 0) s.expiryDate = nextExpiry(s.expiryDate, s.billingCycle, s.renewalBehavior); });
    saveLocalSubs(); renderSubsAndZed(); if (getActiveKey()) syncSubs(true); toast('success', 'Renewed expiring subscriptions');
  };

  $('zedAutoSyncCheck').onchange = (e) => { state.zed.autoSync = e.target.checked; localStorage.setItem('zed_auto_sync', String(state.zed.autoSync)); };
  $('zedValidateAllBtn').onclick = () => showValidation(state.subs.map(validateZed));
  $('zedConfigBtn').onclick = () => {
    $('zcMasterId').value = state.zed.masterPasteId; $('zcPoll').value = state.zed.pollInterval; $('zcDevices').value = state.zed.defaultDeviceLimit;
    $('zcExpiry').checked = state.zed.enforceExpiry; $('zcEnfDev').checked = state.zed.enforceDevices; $('zcTier').checked = state.zed.enforceTier;
    openModal('zedConfigModal');
  };
  $('zedConfigForm').onsubmit = (e) => {
    e.preventDefault();
    state.zed.masterPasteId = $('zcMasterId').value.trim(); state.zed.pollInterval = Math.max(10, Number($('zcPoll').value) || 30);
    state.zed.defaultDeviceLimit = Math.max(1, Math.min(15, Number($('zcDevices').value) || 3));
    state.zed.enforceExpiry = $('zcExpiry').checked; state.zed.enforceDevices = $('zcEnfDev').checked; state.zed.enforceTier = $('zcTier').checked;
    localStorage.setItem('zed_master_paste_id', state.zed.masterPasteId); localStorage.setItem('zed_poll_interval', String(state.zed.pollInterval));
    localStorage.setItem('zed_default_devices', String(state.zed.defaultDeviceLimit)); localStorage.setItem('zed_enforce_expiry', String(state.zed.enforceExpiry));
    localStorage.setItem('zed_enforce_devices', String(state.zed.enforceDevices)); localStorage.setItem('zed_enforce_tier', String(state.zed.enforceTier));
    $('subMasterId').value = state.zed.masterPasteId; closeModal('zedConfigModal'); renderSubsAndZed();
  };

  // Init
  refreshVaultUI();
  renderUpnext();
  renderChannels();
  renderSubsAndZed();
  const initHash = window.location.hash.replace('#', '');
  if (['channels', 'subscriptions', 'zedstream'].includes(initHash)) switchTab(initHash);
  if (state.channels.length === 0) fetchChannels();
  if (getActiveKey() && state.subs.length === 0) fetchSubs();
  setInterval(() => { renderUpnext(); if (state.zed.autoSync && getActiveKey() && state.subs.length) syncSubs(true); }, 30000);
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
