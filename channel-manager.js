// ==================== CONFIGURATION ====================
        const CHANNEL_LOCAL_STORAGE_KEY = 'channelManagerData_v2';
        const PASTEFY_BASE_URL = 'https://pastefy.app/api/v2';
        const DEFAULT_PASTE_ID = 'sh92Ia4P';

        let channelsData = [];
        let pasteId = DEFAULT_PASTE_ID;
        let apiKey = localStorage.getItem('channel_pastefy_api_key') || '';
        let isSyncing = false;
        let editingIndex = -1;
        let deleteIndex = -1;
        let draggedIndex = -1;
        let dragSourceElement = null;
        let currentFilter = 'all';
        let reorderMode = false;

        const categories = [
            { value: "all", label: "All", icon: "fa-border-all" },
            { value: "news", label: "News", icon: "fa-newspaper" },
            { value: "sports", label: "Sports", icon: "fa-futbol" },
            { value: "kids", label: "Kids", icon: "fa-child" },
            { value: "entertainment", label: "Entertain", icon: "fa-film" },
            { value: "lifestyle", label: "Lifestyle", icon: "fa-leaf" },
            { value: "lifestyle_travel", label: "Lifestyle & Travel", icon: "fa-plane" },
            { value: "documentary", label: "Docu", icon: "fa-video" },
            { value: "music", label: "Music", icon: "fa-music" },
            { value: "movies", label: "Movies", icon: "fa-film" },
            { value: "movies_series", label: "Movies & Series", icon: "fa-ticket-alt" },
            { value: "religious", label: "Religious", icon: "fa-pray" },
            { value: "mature", label: "18+", icon: "fa-user-secret" }
        ];

        // ==================== API KEY MANAGEMENT ====================
        function initApiKey() {
            const savedKey = localStorage.getItem('channel_pastefy_api_key');
            if (savedKey) {
                apiKey = savedKey;
                document.getElementById('channelApiKeyInput').value = savedKey;
                setApiStatus(true, 'Key Saved');
            }

            document.getElementById('saveChannelApiKey').addEventListener('click', saveApiKey);
        }

        function saveApiKey() {
            const key = document.getElementById('channelApiKeyInput').value.trim();
            if (!key) {
                showToast('Please enter your Pastefy API key', 'error');
                return;
            }
            apiKey = key;
            localStorage.setItem('channel_pastefy_api_key', key);
            setApiStatus(true, 'Connected');
            showToast('API key saved! You can now load/save to cloud.', 'success');
        }

        function getHeaders() {
            return {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + apiKey
            };
        }

        // ==================== SYNC & STATUS HELPERS ====================
        function setSyncing(status, text) {
            isSyncing = status;
            const indicator = document.getElementById('syncIndicator');
            const syncText = document.getElementById('syncText');
            const icon = indicator.querySelector('i');
            if (status) {
                indicator.style.color = 'var(--accent-primary)';
                icon.classList.add('fa-spin');
                syncText.textContent = text || 'Syncing...';
            } else {
                indicator.style.color = 'var(--text-muted)';
                icon.classList.remove('fa-spin');
                syncText.textContent = text || 'Ready';
            }
        }

        function setApiStatus(connected, text) {
            const status = document.getElementById('apiStatus');
            const statusText = document.getElementById('apiStatusText');
            if (connected) {
                status.classList.remove('disconnected');
                status.classList.add('connected');
                statusText.textContent = text || 'Connected';
            } else {
                status.classList.remove('connected');
                status.classList.add('disconnected');
                statusText.textContent = text || 'Not Connected';
            }
        }

        function updateLastSync() {
            document.getElementById('lastSyncText').textContent = new Date().toLocaleTimeString();
        }

        function updatePasteId() {
            const newId = document.getElementById('pasteIdInput').value.trim();
            if (newId) {
                pasteId = newId;
                document.getElementById('pasteIdDisplay').textContent = pasteId;
                showToast('File ID updated to: ' + pasteId, 'info');
            }
        }

        // ==================== LOCAL STORAGE ====================
        function saveToLocalStorage() {
            try {
                localStorage.setItem(CHANNEL_LOCAL_STORAGE_KEY, JSON.stringify(channelsData));
                setSyncing(false, 'Saved locally ' + new Date().toLocaleTimeString());
                updateLastSync();
                return true;
            } catch (err) {
                showToast('Local save failed: ' + err.message, 'error');
                return false;
            }
        }

        function loadFromLocalStorage() {
            try {
                const stored = localStorage.getItem(CHANNEL_LOCAL_STORAGE_KEY);
                if (stored) {
                    channelsData = JSON.parse(stored);
                    // Backward compatibility: ensure all channels have an enabled field
                    channelsData.forEach(ch => {
                        if (ch.enabled === undefined) ch.enabled = true;
                    });
                    renderChannels();
                    updateStats();
                    showToast(`Loaded ${channelsData.length} channels from local storage`, 'success');
                    setSyncing(false, 'Loaded from local');
                    updateLastSync();
                    return true;
                }
                return false;
            } catch (err) {
                showToast('Local load failed: ' + err.message, 'error');
                return false;
            }
        }

        function clearLocalStorage() {
            try {
                localStorage.removeItem(CHANNEL_LOCAL_STORAGE_KEY);
                return true;
            } catch (err) {
                showToast('Local clear failed: ' + err.message, 'error');
                return false;
            }
        }

        // ==================== CLOUD OPERATIONS ====================
        async function saveToCloud() {
            if (!apiKey) {
                showToast('Please enter and save your API key first', 'error');
                document.getElementById('channelApiKeyInput').focus();
                return false;
            }

            setSyncing(true, 'Saving to cloud...');
            // Only upload enabled channels to cloud; disabled channels stay local-only
            const cloudData = channelsData.filter(ch => ch.enabled !== false);
            const content = JSON.stringify({
                comingUpNext: upNextItems,
                channels: cloudData
            }, null, 2);

            try {
                let response = await fetch(`${PASTEFY_BASE_URL}/paste/${pasteId}`, {
                    method: 'PUT',
                    headers: getHeaders(),
                    body: JSON.stringify({ 
                        title: 'ChannelManager_Data', 
                        content: content, 
                        visibility: 'UNLISTED' 
                    })
                });

                if (response.ok) {
                    const result = await response.json();
                    if (result.success) {
                        setApiStatus(true, 'Saved');
                        showToast('Data saved to cloud!', 'success');
                        setSyncing(false, 'Saved to cloud ' + new Date().toLocaleTimeString());
                        updateLastSync();
                        return true;
                    }
                }

                if (response.status === 404) {
                    response = await fetch(`${PASTEFY_BASE_URL}/paste`, {
                        method: 'POST',
                        headers: getHeaders(),
                        body: JSON.stringify({ 
                            title: 'ChannelManager_Data', 
                            content: content, 
                            visibility: 'UNLISTED' 
                        })
                    });

                    if (response.ok) {
                        const result = await response.json();
                        if (result.success && result.paste && result.paste.id) {
                            pasteId = result.paste.id;
                            document.getElementById('pasteIdInput').value = pasteId;
                            document.getElementById('pasteIdDisplay').textContent = pasteId;
                            setApiStatus(true, 'Created');
                            showToast('New cloud file created!', 'success');
                            setSyncing(false, 'Created ' + new Date().toLocaleTimeString());
                            updateLastSync();
                            return true;
                        }
                    }
                }

                let errorText = '';
                try {
                    const errorData = await response.json();
                    errorText = errorData.message || errorData.error || `HTTP ${response.status}`;
                } catch {
                    errorText = `HTTP ${response.status}: ${await response.text()}`;
                }
                showToast('Cloud save failed: ' + errorText, 'error');
                setApiStatus(false, 'Save Failed');
                return false;

            } catch (err) {
                showToast('Cloud save error: ' + err.message, 'error');
                setApiStatus(false, 'Error');
                return false;
            } finally {
                if (isSyncing) setSyncing(false);
            }
        }

        async function loadFromCloud() {
            if (!apiKey) {
                showToast('Please enter and save your API key first', 'error');
                document.getElementById('channelApiKeyInput').focus();
                return false;
            }

            setSyncing(true, 'Loading from cloud...');

            try {
                const response = await fetch(`${PASTEFY_BASE_URL}/paste/${pasteId}`, {
                    method: 'GET',
                    headers: getHeaders()
                });

                if (response.ok) {
                    const data = await response.json();
                    const rawContent = data.content || (data.paste && data.paste.content);

                    if (rawContent) {
                        try {
                            const parsedContent = JSON.parse(rawContent);
                            // New format: { comingUpNext: [...], channels: [...] } — old format: plain array
                            const cloudData = Array.isArray(parsedContent) ? parsedContent : (parsedContent.channels || []);
                            const cloudUpNext = (!Array.isArray(parsedContent) && Array.isArray(parsedContent.comingUpNext)) ? parsedContent.comingUpNext : null;
                            if (cloudUpNext) {
                                upNextItems = cloudUpNext;
                                try { localStorage.setItem(UP_NEXT_KEY, JSON.stringify(upNextItems)); } catch (e) {}
                                renderUpNext();
                            }
                            // Backward compatibility: ensure all cloud channels have an enabled field
                            cloudData.forEach(ch => {
                                if (ch.enabled === undefined) ch.enabled = true;
                            });
                            // Merge: keep cloud data but preserve locally disabled channels
                            const localStored = localStorage.getItem(CHANNEL_LOCAL_STORAGE_KEY);
                            let localData = localStored ? JSON.parse(localStored) : [];
                            const disabledLocal = localData.filter(ch => ch.enabled === false);
                            // Add disabled local channels that aren't in cloud (by name+link match)
                            const cloudKeys = new Set(cloudData.map(ch => ch.name + '|' + (ch.link || '') + '|' + (ch.link2 || '')));
                            disabledLocal.forEach(disCh => {
                                const key = disCh.name + '|' + (disCh.link || '') + '|' + (disCh.link2 || '');
                                if (!cloudKeys.has(key)) {
                                    cloudData.push(disCh);
                                }
                            });
                            channelsData = cloudData;
                            renderChannels();
                            updateStats();
                            saveToLocalStorage();
                            setApiStatus(true, 'Loaded');
                            showToast(`Loaded ${channelsData.length} channels from cloud`, 'success');
                            setSyncing(false, 'Loaded from cloud ' + new Date().toLocaleTimeString());
                            updateLastSync();
                            return true;
                        } catch (e) {
                            showToast('Invalid JSON in cloud file: ' + e.message, 'error');
                            setApiStatus(false, 'Invalid Data');
                        }
                    } else {
                        showToast('Cloud file is empty', 'warning');
                        channelsData = [];
                        renderChannels();
                        updateStats();
                        saveToLocalStorage();
                        setApiStatus(true, 'Empty File');
                    }
                } else if (response.status === 404) {
                    showToast('Cloud file not found. Will create on first save.', 'warning');
                    setApiStatus(false, 'File Not Found');
                } else {
                    let errorText = '';
                    try {
                        const errorData = await response.json();
                        errorText = errorData.message || errorData.error || `HTTP ${response.status}`;
                    } catch {
                        errorText = `HTTP ${response.status}`;
                    }
                    showToast('Load failed: ' + errorText, 'error');
                    setApiStatus(false, 'Load Failed');
                }
            } catch (err) {
                showToast('Load error: ' + err.message, 'error');
                setApiStatus(false, 'Error');
            } finally {
                if (isSyncing) setSyncing(false);
            }
            return false;
        }

        async function clearCloudFile() {
            if (!apiKey) {
                showToast('No API key configured', 'error');
                return false;
            }

            setSyncing(true, 'Clearing cloud file...');
            const content = JSON.stringify([], null, 2);

            try {
                const response = await fetch(`${PASTEFY_BASE_URL}/paste/${pasteId}`, {
                    method: 'PUT',
                    headers: getHeaders(),
                    body: JSON.stringify({ 
                        title: 'ChannelManager_Data', 
                        content: content, 
                        visibility: 'UNLISTED' 
                    })
                });

                if (response.ok) {
                    const result = await response.json();
                    if (result.success) {
                        showToast('Cloud file cleared', 'info');
                        setSyncing(false, 'Cleared');
                        return true;
                    }
                }

                let errorText = '';
                try {
                    const errorData = await response.json();
                    errorText = errorData.message || errorData.error || `HTTP ${response.status}`;
                } catch {
                    errorText = `HTTP ${response.status}`;
                }
                showToast('Clear failed: ' + errorText, 'error');
                return false;
            } catch (err) {
                showToast('Clear error: ' + err.message, 'error');
                return false;
            } finally {
                if (isSyncing) setSyncing(false);
            }
        }

        // ==================== UI HELPERS ====================
        function showToast(message, type = 'info') {
            const container = document.getElementById('toastContainer');
            const toast = document.createElement('div');
            toast.className = `toast toast-${type} animate-slide-in flex items-center gap-3 font-medium max-w-full sm:max-w-md`;
            toast.style.color = 'var(--text-primary)';
            const icons = { 
                success: 'fa-check-circle', 
                error: 'fa-times-circle', 
                info: 'fa-info-circle', 
                warning: 'fa-exclamation-circle' 
            };
            const colors = { 
                success: '#10b981', 
                error: '#ef4444', 
                info: '#3b82f6', 
                warning: '#f59e0b' 
            };
            toast.innerHTML = `
                <i class="fas ${icons[type]} text-lg flex-shrink-0" style="color: ${colors[type]}"></i>
                <span class="break-words text-sm">${message}</span>
            `;
            container.appendChild(toast);
            setTimeout(() => {
                toast.style.opacity = '0';
                toast.style.transform = 'translateY(20px)';
                setTimeout(() => toast.remove(), 300);
            }, 4000);
        }

        function toggleLinkField(num) {
            const toggle = document.getElementById('link' + num + 'Toggle');
            const input = document.getElementById('linkCode' + num);
            const text = document.getElementById('link' + num + 'ToggleText');

            if (toggle.checked) {
                input.disabled = false;
                input.required = true;
                text.textContent = 'Enabled';
                input.style.opacity = '1';
            } else {
                input.disabled = true;
                input.required = false;
                input.value = '';
                text.textContent = 'Disabled';
                input.style.opacity = '0.3';
            }

            const link1Enabled = document.getElementById('link1Toggle').checked;
            const link2Enabled = document.getElementById('link2Toggle').checked;
            if (!link1Enabled && !link2Enabled) {
                showToast('At least one link code must be enabled', 'error');
                toggle.checked = true;
                toggleLinkField(num);
            }
        }


        function toggleDrmFields() {
            const type = document.getElementById('channelDrmType').value;
            document.getElementById('clearkeyFields').classList.toggle('hidden', type !== 'clearkey');
        }

        // ==================== COMING UP NEXT WIDGET ====================
        const UP_NEXT_KEY = 'comingUpNextItems_v1';
        const UP_NEXT_PASTE_ID_KEY = 'upnext_pastefy_paste_id';
        const UP_NEXT_CLOUD_TITLE = 'ComingUpNext_Data';
        let upNextItems = [];
        let upNextPasteId = localStorage.getItem(UP_NEXT_PASTE_ID_KEY) || '';

        function loadUpNext() {
            try {
                const stored = localStorage.getItem(UP_NEXT_KEY);
                upNextItems = stored ? JSON.parse(stored) : [];
            } catch (e) { upNextItems = []; }
        }

        function saveUpNext() {
            try { localStorage.setItem(UP_NEXT_KEY, JSON.stringify(upNextItems)); } catch (e) {}
            saveUpNextToCloud();
        }

        // ==================== UP NEXT CLOUD SYNC (Pastefy) ====================
        async function saveUpNextToCloud() {
            if (!apiKey) { console.log('[UpNext] No API key — cloud save skipped'); return false; }
            const content = JSON.stringify({
                upNextItems: upNextItems,
                lastUpdated: new Date().toISOString()
            }, null, 2);
            const rememberNewPaste = async (response) => {
                if (!response.ok) return response;
                const result = await response.json().catch(() => null);
                const newId = result && ((result.paste && result.paste.id) || result.id);
                if (newId) {
                    upNextPasteId = newId;
                    localStorage.setItem(UP_NEXT_PASTE_ID_KEY, newId);
                }
                return response;
            };
            try {
                let response;
                if (upNextPasteId) {
                    response = await fetch(`${PASTEFY_BASE_URL}/paste/${upNextPasteId}`, {
                        method: 'PUT',
                        headers: getHeaders(),
                        body: JSON.stringify({ title: UP_NEXT_CLOUD_TITLE, content: content, visibility: 'UNLISTED' })
                    });
                    if (response.status === 404) {
                        // Paste was deleted server-side — recreate it
                        response = await rememberNewPaste(await fetch(`${PASTEFY_BASE_URL}/paste`, {
                            method: 'POST',
                            headers: getHeaders(),
                            body: JSON.stringify({ title: UP_NEXT_CLOUD_TITLE, content: content, visibility: 'UNLISTED' })
                        }));
                    }
                } else {
                    response = await rememberNewPaste(await fetch(`${PASTEFY_BASE_URL}/paste`, {
                        method: 'POST',
                        headers: getHeaders(),
                        body: JSON.stringify({ title: UP_NEXT_CLOUD_TITLE, content: content, visibility: 'UNLISTED' })
                    }));
                }
                if (response.ok) {
                    updateLastSync();
                    console.log('[UpNext] Saved to cloud, paste:', upNextPasteId);
                    return true;
                }
                console.warn('[UpNext] Cloud save failed: HTTP', response.status);
                return false;
            } catch (err) {
                console.warn('[UpNext] Cloud save error:', err.message);
                return false;
            }
        }

        async function loadUpNextFromCloud() {
            if (!apiKey || !upNextPasteId) return false;
            try {
                const response = await fetch(`${PASTEFY_BASE_URL}/paste/${upNextPasteId}`, {
                    method: 'GET',
                    headers: getHeaders()
                });
                if (!response.ok) return false;
                const data = await response.json();
                const raw = data.content || (data.paste && data.paste.content);
                if (!raw) return false;
                const parsed = JSON.parse(raw);
                upNextItems = Array.isArray(parsed) ? parsed : (parsed.upNextItems || []);
                try { localStorage.setItem(UP_NEXT_KEY, JSON.stringify(upNextItems)); } catch (e) {}
                renderUpNext();
                updateLastSync();
                console.log('[UpNext] Loaded from cloud:', upNextItems.length, 'items');
                return true;
            } catch (err) {
                console.warn('[UpNext] Cloud load error:', err.message);
                return false;
            }
        }

        async function syncUpNextFromCloud() {
            if (!apiKey) {
                showToast('Save your Pastefy API key first (Cloud Storage Settings above)', 'error');
                return;
            }
            if (upNextPasteId && await loadUpNextFromCloud()) {
                showToast(`Coming Up Next loaded from cloud (${upNextItems.length} items)`, 'success');
            } else {
                const ok = await saveUpNextToCloud();
                showToast(ok ? 'Coming Up Next saved to cloud!' : 'Cloud sync failed — check your API key', ok ? 'success' : 'error');
            }
        }

        function toggleUpNextForm(cancel) {
            const form = document.getElementById('upNextForm');
            if (cancel || !form.classList.contains('hidden')) {
                form.classList.add('hidden');
                document.getElementById('upNextEditId').value = '';
                document.getElementById('upNextTitle').value = '';
                document.getElementById('upNextTime').value = '';
                document.getElementById('upNextNote').value = '';
                document.getElementById('upNextChannel').value = '';
                document.getElementById('upNextImage').value = '';
                document.getElementById('upNextLink').value = '';
            } else {
                form.classList.remove('hidden');
                document.getElementById('upNextTitle').focus();
            }
        }

        function saveUpNextItem() {
            const title = document.getElementById('upNextTitle').value.trim();
            const timeVal = document.getElementById('upNextTime').value;
            const channel = document.getElementById('upNextChannel').value.trim();
            const note = document.getElementById('upNextNote').value.trim();
            const img = document.getElementById('upNextImage').value.trim();
            const link = document.getElementById('upNextLink').value.trim();
            const editId = document.getElementById('upNextEditId').value;

            if (!title || !timeVal) { showToast('Title and date/time are required', 'error'); return; }

            if (editId) {
                const i = upNextItems.findIndex(x => x.id === editId);
                if (i > -1) { upNextItems[i] = { ...upNextItems[i], title, time: timeVal, channel, note, img, link }; showToast('Item updated!', 'success'); }
            } else {
                upNextItems.push({ id: 'un_' + Date.now(), title, time: timeVal, channel, note, img, link });
                showToast('Item added to Coming Up Next!', 'success');
            }
            saveUpNext();
            toggleUpNextForm(true);
            renderUpNext();
        }

        function editUpNextItem(id) {
            const item = upNextItems.find(x => x.id === id);
            if (!item) return;
            document.getElementById('upNextEditId').value = id;
            document.getElementById('upNextTitle').value = item.title;
            document.getElementById('upNextTime').value = item.time;
            document.getElementById('upNextNote').value = item.note || '';
            document.getElementById('upNextChannel').value = item.channel || '';
            document.getElementById('upNextImage').value = item.img || '';
            document.getElementById('upNextLink').value = item.link || '';
            document.getElementById('upNextForm').classList.remove('hidden');
            document.getElementById('upNextForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        function removeUpNextItem(id) {
            upNextItems = upNextItems.filter(x => x.id !== id);
            saveUpNext();
            renderUpNext();
            showToast('Item removed from Coming Up Next', 'info');
        }

        function getRelativeLabel(timeVal) {
            const diff = new Date(timeVal) - new Date();
            const abs = Math.abs(diff);
            const mins = Math.floor(abs / 60000);
            const hrs = Math.floor(mins / 60);
            const days = Math.floor(hrs / 24);
            let label;
            if (days > 0) label = days + 'd ' + (hrs % 24) + 'h';
            else if (hrs > 0) label = hrs + 'h ' + (mins % 60) + 'm';
            else label = mins + 'm';
            if (diff <= 0 && diff > -3600000) return 'LIVE NOW';
            return diff > 0 ? 'in ' + label : label + ' ago';
        }

        function renderUpNext() {
            const list = document.getElementById('upNextList');
            const empty = document.getElementById('upNextEmpty');
            const count = document.getElementById('upNextCount');
            if (!upNextItems.length) {
                list.innerHTML = '';
                empty.style.display = 'block';
                count.textContent = '0 items';
                return;
            }
            empty.style.display = 'none';
            count.textContent = upNextItems.length + ' item' + (upNextItems.length > 1 ? 's' : '');

            const sorted = [...upNextItems].sort((a, b) => new Date(a.time) - new Date(b.time));
            list.innerHTML = sorted.map(item => {
                const rel = getRelativeLabel(item.time);
                const isLive = rel === 'LIVE NOW';
                const when = new Date(item.time);
                const whenStr = when.toLocaleDateString() + ' ' + when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                return `
                <div class="flex items-center gap-3 p-2.5 sm:p-3 rounded-xl" style="background: var(--bg-primary); border: 1px solid var(--border-primary);">
                    ${item.img ? `<img src="${item.img}" alt="${item.title}" class="w-16 h-11 sm:w-20 sm:h-12 rounded-lg object-cover flex-shrink-0" style="background: var(--bg-tertiary); border: 1px solid var(--border-primary);" onerror="this.style.display='none'">` : ''}
                    <div class="flex flex-col items-center justify-center rounded-lg px-2 py-1.5 flex-shrink-0" style="background: ${isLive ? 'var(--bg-danger)' : 'var(--bg-accent)'}; min-width: 68px;">
                        <span class="text-xs font-bold" style="color: ${isLive ? 'var(--status-expired-text)' : 'var(--accent-tertiary)'};">${isLive ? 'LIVE' : rel}</span>
                        <span class="text-[10px]" style="color: var(--text-tertiary)">${whenStr}</span>
                    </div>
                    <div class="flex-1 min-w-0">
                        <p class="text-sm sm:text-base font-semibold truncate" style="color: var(--text-primary)">${item.title}</p>
                        <p class="text-xs truncate" style="color: var(--text-secondary)">${item.channel ? '<i class="fas fa-tv mr-1"></i>' + item.channel + ' · ' : ''}${item.note || ''}</p>
                        ${item.link ? `<div class="flex items-center gap-2 mt-1"><span class="linkcode-label">Link 1</span><span class="linkcode-value" title="${item.link}">${item.link}</span></div>` : ''}
                    </div>
                    <div class="flex items-center gap-1 flex-shrink-0">
                        <button class="nudge-btn" onclick="editUpNextItem('${item.id}')" title="Edit"><i class="fas fa-pen"></i></button>
                        <button class="nudge-btn" onclick="removeUpNextItem('${item.id}')" title="Remove" style="color: #ef4444;"><i class="fas fa-trash"></i></button>
                    </div>
                </div>`;
            }).join('');
        }

        loadUpNext();
        renderUpNext();
        // Auto-refresh relative times every minute
        setInterval(renderUpNext, 60000);
        // Pull Coming Up Next from cloud on startup (local data renders instantly first)
        if (apiKey && upNextPasteId) setTimeout(loadUpNextFromCloud, 600);

        // ==================== INITIALIZATION ====================
        function init() {
            initApiKey();
            renderCategories();
            populateCategorySelect();

            const loadedFromLocal = loadFromLocalStorage();
            if (!loadedFromLocal) {
                if (apiKey) {
                    setTimeout(() => loadFromCloud(), 300);
                }
            }

            document.getElementById('searchInput').addEventListener('input', (e) => renderChannels(e.target.value));
        }

        function renderCategories() {
            document.getElementById('categoryFilter').innerHTML = categories.map(cat => `
                <div class="category-chip ${cat.value === currentFilter ? 'active' : ''}" onclick="setFilter('${cat.value}')">
                    <i class="fas ${cat.icon}"></i><span>${cat.label}</span>
                </div>
            `).join('');
        }

        function setFilter(filter) {
            currentFilter = filter;
            // Disable reorder mode when filtering
            if (filter !== 'all') {
                reorderMode = false;
                const btn = document.getElementById('reorderModeBtn');
                if (btn) {
                    btn.innerHTML = '<i class="fas fa-lock"></i> Reorder Mode';
                    btn.classList.remove('active');
                }
            }
            renderCategories();
            renderChannels(document.getElementById('searchInput').value);
            const reorderControls = document.getElementById('reorderControls');
            if (reorderControls) {
                reorderControls.style.display = filter !== 'all' ? 'none' : 'flex';
            }
        }

        function renderChannels(searchTerm = '') {
            const grid = document.getElementById('channelsGrid');
            const term = searchTerm.toLowerCase();
            const filtered = channelsData.filter(ch => {
                const matchesFilter = currentFilter === 'all' || ch.category === currentFilter;
                const matchesSearch = ch.name.toLowerCase().includes(term) ||
                    (ch.link && ch.link.toLowerCase().includes(term)) ||
                    (ch.link2 && ch.link2.toLowerCase().includes(term));
                return matchesFilter && matchesSearch;
            });

            if (filtered.length === 0) {
                grid.innerHTML = `
                    <div class="empty-state text-center py-12 sm:py-16 col-span-full">
                        <i class="fas fa-inbox text-4xl sm:text-5xl mb-4"></i>
                        <p class="text-base sm:text-lg font-medium">No channels found</p>
                        <p class="text-sm mt-1" style="color: var(--text-secondary)">Try adjusting your filters or add a new channel</p>
                        <button onclick="openModal()" class="btn btn-primary mt-4 text-sm">
                            <i class="fas fa-plus mr-1"></i>Add Your First Channel
                        </button>
                    </div>`;
                return;
            }

            grid.innerHTML = filtered.map((channel, index) => {
                const originalIndex = channelsData.indexOf(channel);
                const isDraggable = currentFilter === 'all' && !searchTerm && reorderMode;
                const isFirst = index === 0;
                const isLast = index === filtered.length - 1;

                return `
                    <div class="channel-card ${reorderMode ? 'reorder-mode' : ''} ${channel.enabled === false ? 'channel-disabled' : ''}" 
                         data-index="${originalIndex}"
                         ondragover="handleDragOver(event)" 
                         ondrop="handleDrop(event, ${originalIndex})" 
                         ondragleave="handleDragLeave(event)">

                        ${isDraggable ? `
                        <div class="drag-handle" draggable="true" title="Drag to reorder #${index + 1}" 
                             ondragstart="handleDragStart(event, ${originalIndex})" 
                             ondragend="handleDragEnd(event)"
                             onmousedown="event.stopPropagation()">
                            <i class="fas fa-grip-vertical"></i>
                        </div>
                        <div class="position-number">${index + 1}</div>
                        ` : ''}

                        <div class="card-actions">
                            <button class="action-btn" onclick="event.stopPropagation(); toggleChannelEnabled(${originalIndex})" title="${channel.enabled !== false ? 'Disable channel' : 'Enable channel'}">
                                <i class="fas ${channel.enabled !== false ? 'fa-eye' : 'fa-eye-slash'}" style="color: ${channel.enabled !== false ? '#22c55e' : '#ef4444'}"></i>
                            </button>
                            <button class="action-btn" onclick="event.stopPropagation(); editChannel(${originalIndex})" title="Edit">
                                <i class="fas fa-pen"></i>
                            </button>
                            <button class="action-btn delete" onclick="event.stopPropagation(); openDeleteModal(${originalIndex})" title="Delete">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>

                        <img src="${channel.img}" alt="${channel.name}" class="w-full aspect-video object-cover" style="background: var(--bg-primary); pointer-events: none;"
                             onerror="this.src='https://via.placeholder.com/400x225/1e293b/6366f1?text=${encodeURIComponent(channel.name)}'">

                        <div class="p-3 sm:p-4">
                            <div class="flex items-start justify-between mb-2 gap-2">
                                <h3 class="font-semibold text-sm sm:text-base flex-1" style="color: var(--text-primary)">${channel.name}</h3>
                                <span class="badge-${channel.category} px-2 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider flex-shrink-0">${channel.badge}</span>
                                ${channel.drm && channel.drm.type === 'clearkey' ? '<span class="px-2 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider flex-shrink-0" style="background: rgba(168,85,247,0.2); color: #a855f7;" title="Protected with ClearKey DRM"><i class="fas fa-lock mr-1"></i>ClearKey</span>' : ''}
                                ${channel.enabled === false ? '<span class="badge-disabled px-2 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wider flex-shrink-0">Disabled</span>' : ''}
                            </div>

                            <div class="flex flex-col gap-1.5 mb-3">
                                ${channel.link ? `
                                <div class="flex items-center gap-2">
                                    <span class="linkcode-label">Link 1</span>
                                    <span class="linkcode-value" title="${channel.link}">${channel.link}</span>
                                </div>
                                ` : `<div class="flex items-center gap-2 opacity-50"><span class="linkcode-label">Link 1</span><span class="linkcode-value" style="color:var(--text-muted)">Disabled</span></div>`}
                                ${channel.link2 ? `
                                <div class="flex items-center gap-2">
                                    <span class="linkcode-label">Link 2</span>
                                    <span class="linkcode-value" title="${channel.link2}">${channel.link2}</span>
                                </div>
                                ` : `<div class="flex items-center gap-2 opacity-50"><span class="linkcode-label">Link 2</span><span class="linkcode-value" style="color:var(--text-muted)">Disabled</span></div>`}
                                ${channel.drm && channel.drm.type === 'clearkey' ? `
                                <div class="flex items-center gap-2">
                                    <span class="linkcode-label" style="color:#a855f7;">DRM</span>
                                    <span class="linkcode-value" title="Key ID: ${channel.drm.keyId}">ClearKey · ${channel.drm.keyId || 'License Server'}</span>
                                </div>
                                ${channel.drm.licenseUrl ? `
                                <div class="flex items-center gap-2">
                                    <span class="linkcode-label" style="color:#a855f7;">LA URL</span>
                                    <span class="linkcode-value" title="${channel.drm.licenseUrl}">${channel.drm.licenseUrl}</span>
                                </div>
                                ` : ''}
                                ` : ''}
                            </div>

                            <div class="flex items-center justify-between pt-2" style="border-top: 1px solid var(--border-primary)">
                                <span class="text-[10px] uppercase tracking-wider font-medium" style="color: var(--text-muted)">${channel.category}</span>
                                <div class="flex items-center gap-1">
                                    ${isDraggable ? `
                                    <button class="nudge-btn" onclick="event.stopPropagation(); nudgeChannel(${originalIndex}, -1)" ${isFirst ? 'disabled' : ''} title="Move up">
                                        <i class="fas fa-chevron-up"></i>
                                    </button>
                                    <button class="nudge-btn" onclick="event.stopPropagation(); nudgeChannel(${originalIndex}, 1)" ${isLast ? 'disabled' : ''} title="Move down">
                                        <i class="fas fa-chevron-down"></i>
                                    </button>
                                    ` : ''}
                                    <button class="btn-icon danger" style="width: 28px; height: 28px;" onclick="event.stopPropagation(); openDeleteModal(${originalIndex})" title="Delete">
                                        <i class="fas fa-trash-alt text-xs"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
            }).join('');
        }

        // ==================== DRAG & DROP ====================
        function handleDragStart(e, index) {
            if (!reorderMode || currentFilter !== 'all' || document.getElementById('searchInput').value) { 
                e.preventDefault(); 
                return; 
            }
            draggedIndex = index;
            // Find the parent card element for visual feedback
            dragSourceElement = e.target.closest('.channel-card');
            if (dragSourceElement) {
                dragSourceElement.classList.add('dragging');
            }
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', index);

            // Set a custom drag image using the parent card
            try {
                if (dragSourceElement) {
                    const rect = dragSourceElement.getBoundingClientRect();
                    e.dataTransfer.setDragImage(dragSourceElement, rect.width / 2, 20);
                }
            } catch(err) {}
        }

        function handleDragEnd(e) {
            // Remove dragging class from the source card (not the handle)
            if (dragSourceElement) {
                dragSourceElement.classList.remove('dragging');
            }
            document.querySelectorAll('.channel-card').forEach(card => card.classList.remove('drag-over'));
            draggedIndex = -1;
            dragSourceElement = null;
        }

        function handleDragOver(e) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const card = e.currentTarget;
            if (!card.classList.contains('dragging')) {
                card.classList.add('drag-over');
            }
        }

        function handleDragLeave(e) {
            e.currentTarget.classList.remove('drag-over');
        }

        async function handleDrop(e, dropIndex) {
            e.preventDefault();
            e.currentTarget.classList.remove('drag-over');
            if (draggedIndex === -1 || draggedIndex === dropIndex) return;

            const draggedItem = channelsData[draggedIndex];
            channelsData.splice(draggedIndex, 1);
            channelsData.splice(dropIndex, 0, draggedItem);

            renderChannels(document.getElementById('searchInput').value);
            saveToLocalStorage();
            await saveToCloud();
            showToast('Channel reordered and saved to cloud!', 'success');
        }

        // ==================== REORDER MODE & SORTING ====================
        function toggleReorderMode() {
            reorderMode = !reorderMode;
            const btn = document.getElementById('reorderModeBtn');
            if (reorderMode) {
                btn.innerHTML = '<i class="fas fa-unlock"></i> Exit Reorder';
                btn.classList.add('active');
                showToast('Reorder mode ON — Drag handles are now active', 'info');
            } else {
                btn.innerHTML = '<i class="fas fa-lock"></i> Reorder Mode';
                btn.classList.remove('active');
                showToast('Reorder mode OFF', 'info');
            }
            renderChannels(document.getElementById('searchInput').value);
        }

        function nudgeChannel(index, direction) {
            const newIndex = index + direction;
            if (newIndex < 0 || newIndex >= channelsData.length) return;

            const item = channelsData[index];
            channelsData.splice(index, 1);
            channelsData.splice(newIndex, 0, item);

            renderChannels(document.getElementById('searchInput').value);
            saveToLocalStorage();
            saveToCloud();
            showToast(`Moved to position ${newIndex + 1}`, 'success');
        }

        async function toggleChannelEnabled(index) {
            const isNowEnabled = channelsData[index].enabled === false;
            channelsData[index].enabled = isNowEnabled;
            renderChannels(document.getElementById('searchInput').value);
            saveToLocalStorage();
            await saveToCloud();
            showToast(`"${channelsData[index].name}" ${isNowEnabled ? 'enabled' : 'disabled'}`, isNowEnabled ? 'success' : 'warning');
        }

        function sortChannels(method) {
            // Update active button state
            document.querySelectorAll('.sort-btn').forEach(btn => btn.classList.remove('active'));

            switch(method) {
                case 'az':
                    document.getElementById('sortAz').classList.add('active');
                    channelsData.sort((a, b) => a.name.localeCompare(b.name));
                    showToast('Sorted A-Z', 'success');
                    break;
                case 'za':
                    document.getElementById('sortZa').classList.add('active');
                    channelsData.sort((a, b) => b.name.localeCompare(a.name));
                    showToast('Sorted Z-A', 'success');
                    break;
                case 'category':
                    document.getElementById('sortCategory').classList.add('active');
                    const catOrder = ['news', 'sports', 'entertainment', 'movies', 'movies_series', 'music', 'kids', 'lifestyle', 'lifestyle_travel', 'documentary', 'religious', 'mature'];
                    channelsData.sort((a, b) => {
                        const aIdx = catOrder.indexOf(a.category);
                        const bIdx = catOrder.indexOf(b.category);
                        if (aIdx !== bIdx) return aIdx - bIdx;
                        return a.name.localeCompare(b.name);
                    });
                    showToast('Sorted by Category', 'success');
                    break;
                case 'reverse':
                    document.getElementById('sortReverse').classList.add('active');
                    channelsData.reverse();
                    showToast('Order Reversed', 'success');
                    break;
            }

            renderChannels(document.getElementById('searchInput').value);
            saveToLocalStorage();
            saveToCloud();
        }

        // ==================== STATS & EXPORT/IMPORT ====================
        function updateStats() {
            const activeCount = channelsData.filter(ch => ch.enabled !== false).length;
            const disabledCount = channelsData.length - activeCount;
            document.getElementById('totalChannels').textContent = channelsData.length;
            const statLabel = document.querySelector('#totalChannels').previousElementSibling;
            if (statLabel) {
                statLabel.innerHTML = `Total Channels${disabledCount > 0 ? ' <span style="color:rgba(255,255,255,0.6)">(' + activeCount + ' active, ' + disabledCount + ' local-only)</span>' : ''}`;
            }
            document.getElementById('totalCategories').textContent = categories.length - 1;
        }

        function populateCategorySelect() {
            document.getElementById('channelCategory').innerHTML = categories
                .filter(c => c.value !== 'all').map(c => `<option value="${c.value}">${c.label}</option>`).join('');
        }

        function exportChannels() {
            document.getElementById('exportTextarea').value = JSON.stringify({
                comingUpNext: upNextItems,
                channels: channelsData
            }, null, 2);
            document.getElementById('exportModal').classList.remove('hidden');
        }

        function closeExportModal() { 
            document.getElementById('exportModal').classList.add('hidden'); 
        }

        function copyExport() {
            document.getElementById('exportTextarea').select();
            document.execCommand('copy');
            showToast('JSON copied to clipboard!', 'success');
        }

        function downloadExport() {
            const json = JSON.stringify({
                comingUpNext: upNextItems,
                channels: channelsData
            }, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'channels.json';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            showToast('channels.json downloaded!', 'success');
        }

        function importChannels(input) {
            const file = input.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const parsedImport = JSON.parse(e.target.result);
                    const data = Array.isArray(parsedImport) ? parsedImport : (parsedImport.channels || null);
                    if (!data) throw new Error('File must contain a JSON array or an object with a "channels" array');
                    const valid = data.every(ch => ch.name && ch.category && ch.img &&
                        ((ch.link && ch.link.trim && ch.link.trim() !== '') || (ch.link2 && ch.link2.trim && ch.link2.trim() !== '')));
                    if (!valid) throw new Error('Each channel needs at least one enabled link code');
                    const drmValid = data.every(ch => !ch.drm || ch.drm.type !== 'clearkey' ||
                        ((ch.drm.keyId && ch.drm.key) || ch.drm.licenseUrl));
                    if (!drmValid) throw new Error('Channels with ClearKey DRM must include a Key ID + Key or a License Server URL');
                    channelsData = data;
                    renderChannels();
                    updateStats();
                    saveToLocalStorage();
                    showToast(`Imported ${data.length} channels and saved locally!`, 'success');
                } catch (err) {
                    showToast('Import failed: ' + err.message, 'error');
                }
            };
            reader.readAsText(file);
            input.value = '';
        }

        // ==================== MODALS ====================
        function openClearModal() { 
            document.getElementById('clearModal').classList.remove('hidden'); 
        }

        function closeClearModal() { 
            document.getElementById('clearModal').classList.add('hidden'); 
        }

        async function confirmClearAll() {
            channelsData = [];
            renderChannels();
            updateStats();
            closeClearModal();
            clearLocalStorage();
            await clearCloudFile();
            // FIX: Also save empty array to cloud to ensure sync
            await saveToCloud();
            showToast('All channels cleared from app, local storage, and cloud', 'info');
        }

        function openModal() {
            editingIndex = -1;
            document.getElementById('modalTitle').textContent = 'Add New Channel';
            document.getElementById('channelForm').reset();
            document.getElementById('link1Toggle').checked = true;
            document.getElementById('link2Toggle').checked = true;
            toggleLinkField(1);
            toggleLinkField(2);
            document.getElementById('channelDrmType').value = 'none';
            document.getElementById('drmKeyId').value = '';
            document.getElementById('drmKey').value = '';
            document.getElementById('drmLicenseUrl').value = '';
            toggleDrmFields();
            document.getElementById('modal').classList.remove('hidden');
            document.body.style.overflow = 'hidden';
        }

        function closeModal() {
            document.getElementById('modal').classList.add('hidden');
            document.body.style.overflow = '';
        }

        function editChannel(index) {
            editingIndex = index;
            const ch = channelsData[index];
            document.getElementById('modalTitle').textContent = 'Edit Channel';
            document.getElementById('channelName').value = ch.name;
            document.getElementById('channelCategory').value = ch.category;
            document.getElementById('channelImage').value = ch.img;
            const hasLink1 = ch.link && ch.link.trim() !== '';
            const hasLink2 = ch.link2 && ch.link2.trim() !== '';
            document.getElementById('link1Toggle').checked = hasLink1;
            document.getElementById('link2Toggle').checked = hasLink2;
            toggleLinkField(1);
            toggleLinkField(2);
            document.getElementById('linkCode1').value = ch.link || '';
            document.getElementById('linkCode2').value = ch.link2 || '';
            document.getElementById('channelDrmType').value = (ch.drm && ch.drm.type) || 'none';
            document.getElementById('drmKeyId').value = (ch.drm && ch.drm.keyId) || '';
            document.getElementById('drmKey').value = (ch.drm && ch.drm.key) || '';
            document.getElementById('drmLicenseUrl').value = (ch.drm && ch.drm.licenseUrl) || '';
            toggleDrmFields();
            document.getElementById('modal').classList.remove('hidden');
            document.body.style.overflow = 'hidden';
        }

        function openDeleteModal(index) {
            deleteIndex = index;
            document.getElementById('deleteChannelName').textContent = channelsData[index].name;
            document.getElementById('deleteModal').classList.remove('hidden');
        }

        function closeDeleteModal() {
            document.getElementById('deleteModal').classList.add('hidden');
            deleteIndex = -1;
        }

        async function confirmDelete() {
            if (deleteIndex >= 0) {
                const name = channelsData[deleteIndex].name;
                channelsData.splice(deleteIndex, 1);
                renderChannels(document.getElementById('searchInput').value);
                updateStats();
                closeDeleteModal();
                saveToLocalStorage();
                // FIX: Also save to cloud so deletion persists in Pastefy database
                await saveToCloud();
                showToast(`"${name}" deleted from local and cloud.`, 'info');
            }
        }

        // ==================== FORM SUBMISSION ====================
        document.getElementById('channelForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const category = document.getElementById('channelCategory').value;
            const categoryObj = categories.find(c => c.value === category);
            const link1Enabled = document.getElementById('link1Toggle').checked;
            const link2Enabled = document.getElementById('link2Toggle').checked;
            const drmType = document.getElementById('channelDrmType').value;
            let drm = null;
            if (drmType === 'clearkey') {
                const keyId = document.getElementById('drmKeyId').value.trim();
                const key = document.getElementById('drmKey').value.trim();
                const licenseUrl = document.getElementById('drmLicenseUrl').value.trim();
                if ((!keyId || !key) && !licenseUrl) {
                    showToast('Provide a Key ID + Key, a License Server URL, or both', 'error');
                    return;
                }
                drm = { type: 'clearkey', keyId: keyId, key: key, licenseUrl: licenseUrl };
            }
            const newChannel = {
                name: document.getElementById('channelName').value,
                category: category,
                badge: categoryObj ? categoryObj.label : category,
                img: document.getElementById('channelImage').value,
                link: link1Enabled ? document.getElementById('linkCode1').value : '',
                link2: link2Enabled ? document.getElementById('linkCode2').value : '',
                drm: drm,
                enabled: editingIndex >= 0 ? (channelsData[editingIndex].enabled !== false) : true
            };
            if (editingIndex >= 0) {
                channelsData[editingIndex] = newChannel;
                showToast('Channel updated and saved locally!', 'success');
            } else {
                channelsData.push(newChannel);
                showToast('Channel added and saved locally!', 'success');
            }
            closeModal();
            renderChannels(document.getElementById('searchInput').value);
            updateStats();
            saveToLocalStorage();
            // Auto-save to cloud after adding/editing channel
            await saveToCloud();
        });

        // ==================== EVENT LISTENERS ====================
        document.getElementById('modal').addEventListener('click', (e) => { 
            if (e.target === document.getElementById('modal')) closeModal(); 
        });
        document.getElementById('deleteModal').addEventListener('click', (e) => { 
            if (e.target === document.getElementById('deleteModal')) closeDeleteModal(); 
        });
        document.getElementById('clearModal').addEventListener('click', (e) => { 
            if (e.target === document.getElementById('clearModal')) closeClearModal(); 
        });
        document.getElementById('exportModal').addEventListener('click', (e) => { 
            if (e.target === document.getElementById('exportModal')) closeExportModal(); 
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeModal();
                closeDeleteModal();
                closeClearModal();
                closeExportModal();
            }
        });


        // ==================== START ====================
        init();
