// NOTE: firebase.initializeApp() already called in <head> - DO NOT repeat

        class PastefyAPI {
            constructor(apiToken) {
                this.baseURL = 'https://pastefy.app/api/v2';
                this.apiToken = apiToken;
            }
            async request(endpoint, options = {}) {
                const url = `${this.baseURL}${endpoint}`;
                const response = await fetch(url, {
                    ...options,
                    headers: {
                        'Authorization': `Bearer ${this.apiToken}`,
                        'Content-Type': 'application/json',
                        ...options.headers
                    }
                });
                const text = await response.text();
                if (!response.ok) {
                    let errorMsg = `HTTP ${response.status}`;
                    try {
                        const errData = JSON.parse(text);
                        errorMsg = errData.message || errData.error || errorMsg;
                    } catch (e) {
                        errorMsg += `: ${text.substring(0, 200)}`;
                    }
                    throw new Error(errorMsg);
                }
                return text ? JSON.parse(text) : { success: true };
            }
            async createPaste(title, content, options = {}) {
                return this.request('/paste', {
                    method: 'POST',
                    body: JSON.stringify({
                        title,
                        content: typeof content === 'string' ? content : JSON.stringify(content),
                        visibility: options.visibility || 'PRIVATE',
                        encrypted: options.encrypted || false,
                        tags: options.tags || [],
                        folder: options.folder || null,
                        expiry_date: options.expiryDate || null
                    })
                });
            }
            async getPasteContent(id) {
                const result = await this.request(`/paste/${id}`);
                if (result && result.paste && result.paste.content !== undefined) {
                    return result.paste.content;
                }
                if (result && result.content !== undefined) {
                    return result.content;
                }
                throw new Error('No content field in paste response');
            }
            async editPaste(id, updates) {
                return this.request(`/paste/${id}`, { method: 'PUT', body: JSON.stringify(updates) });
            }
            async deletePaste(id) {
                return this.request(`/paste/${id}`, { method: 'DELETE' });
            }
            async getUserPastes(filters = {}) {
                const query = new URLSearchParams(filters).toString();
                return this.request(`/user/pastes?${query}`);
            }
            async createFolder(name, parentFolder = null) {
                return this.request('/folder', {
                    method: 'POST',
                    body: JSON.stringify({ name, parent_folder: parentFolder })
                });
            }
            async getFolder(id) {
                return this.request(`/folder/${id}`);
            }
            async getFolders() {
                return this.request('/user/folders');
            }
            async getCurrentUser() {
                return this.request('/user');
            }
        }

        class SubscriptionManager {
            constructor(pastefyClient, firebaseUser) {
                this.pastefy = pastefyClient;
                this.firebaseUser = firebaseUser;
                this.subscriptions = [];
                this.dataFolderId = null;
                this.masterPasteId = null;
            }

            async initialize() {
                console.log('%c=== INITIALIZING ===', 'color: blue; font-weight: bold');
                try {
                    // USE SAME KEYS AS BOB TV for cross-app compatibility
                    const BOB_TV_FOLDER_KEY = 'subscription_folder_id';
                    const BOB_TV_MASTER_KEY = 'subscription_master_paste_id';

                    // Try to restore IDs from localStorage first (shared with Bob TV)
                    const savedFolderId = localStorage.getItem(BOB_TV_FOLDER_KEY);
                    const savedMasterId = localStorage.getItem(BOB_TV_MASTER_KEY);

                    if (savedFolderId && savedMasterId) {
                        console.log('Restoring IDs from localStorage (Bob TV shared):', { folder: savedFolderId, master: savedMasterId });
                        this.dataFolderId = savedFolderId;
                        this.masterPasteId = savedMasterId;
                        try {
                            await this.loadSubscriptions();
                            console.log('Loaded from saved IDs successfully');
                            console.log('%c=== INIT COMPLETE (from localStorage) ===', 'color: green; font-weight: bold');
                            return true;
                        } catch (loadErr) {
                            console.warn('Failed to load from saved IDs, falling back to search:', loadErr.message);
                            this.dataFolderId = null;
                            this.masterPasteId = null;
                        }
                    }

                    const foldersResponse = await this.pastefy.getFolders();
                    console.log('Folders response:', foldersResponse);
                    let folderList = [];
                    if (Array.isArray(foldersResponse)) {
                        folderList = foldersResponse;
                    } else if (foldersResponse && typeof foldersResponse === 'object') {
                        folderList = foldersResponse.list || foldersResponse.folders || foldersResponse.data || [];
                    }
                    const subFolder = folderList.find(f => f && f.name === 'subscriptions_db');
                    console.log('Found folder:', subFolder);
                    if (subFolder && subFolder.id) {
                        this.dataFolderId = subFolder.id;
                        // Save using Bob TV's key for cross-app compatibility
                        localStorage.setItem(BOB_TV_FOLDER_KEY, this.dataFolderId);

                        const folderDetails = await this.pastefy.getFolder(this.dataFolderId);
                        console.log('Folder details:', folderDetails);
                        let pastes = [];
                        if (folderDetails && typeof folderDetails === 'object') {
                            pastes = folderDetails.pastes || folderDetails.data?.pastes || [];
                        }
                        console.log('Pastes count:', pastes.length, 'Titles:', pastes.map(p => p.title));

                        // Search by title first
                        let masterPaste = pastes.find(p => p && p.title === 'subscription_master_index');

                        // Fallback: search by content marker (handles title reset bug)
                        if (!masterPaste) {
                            for (const paste of pastes) {
                                try {
                                    const pasteContent = await this.pastefy.getPasteContent(paste.id);
                                    if (pasteContent && pasteContent.includes('"_zedStreamCompatible"')) {
                                        masterPaste = paste;
                                        console.log('Found master paste by content marker:', paste.id);
                                        break;
                                    }
                                } catch (e) {
                                    // Skip pastes that can't be read
                                }
                            }
                        }

                        if (masterPaste && masterPaste.id) {
                            this.masterPasteId = masterPaste.id;
                            // Save using Bob TV's key for cross-app compatibility
                            localStorage.setItem(BOB_TV_MASTER_KEY, this.masterPasteId);
                            await this.loadSubscriptions();
                        } else {
                            await this.createMasterPaste();
                        }
                    } else {
                        await this.createFolderStructure();
                    }
                    console.log('%c=== INIT COMPLETE ===', 'color: green; font-weight: bold');
                    return true;
                } catch (error) {
                    console.error('%c=== INIT FAILED ===', 'color: red; font-weight: bold', error);
                    throw error;
                }
            }

                        async createFolderStructure() {
                const result = await this.pastefy.createFolder('subscriptions_db');
                console.log('Folder result:', result);
                if (result && result.folder && result.folder.id) {
                    this.dataFolderId = result.folder.id;
                } else if (result && result.id) {
                    this.dataFolderId = result.id;
                } else {
                    throw new Error('Failed to get folder ID: ' + JSON.stringify(result));
                }
                // Save using Bob TV's shared localStorage key
                localStorage.setItem('subscription_folder_id', this.dataFolderId);
                await this.createMasterPaste();
            }

            async createMasterPaste() {
                console.log('Creating master paste in folder:', this.dataFolderId);
                // EXACT same format as Bob TV expects
                const initialData = JSON.stringify({
                    subscriptions: [],
                    lastUpdated: new Date().toISOString(),
                    userId: this.firebaseUser.uid,
                    _zedStreamCompatible: true,
                    _version: '2.0'
                });
                const result = await this.pastefy.createPaste(
                    'subscription_master_index',
                    initialData,
                    { visibility: 'PRIVATE', folder: this.dataFolderId }
                );
                console.log('Create paste result:', result);
                if (result && result.paste && result.paste.id) {
                    this.masterPasteId = result.paste.id;
                } else if (result && result.id) {
                    this.masterPasteId = result.id;
                } else {
                    throw new Error('Failed to get paste ID: ' + JSON.stringify(result));
                }
                // Save using Bob TV's shared localStorage keys
                localStorage.setItem('subscription_master_paste_id', this.masterPasteId);
                if (this.dataFolderId) {
                    localStorage.setItem('subscription_folder_id', this.dataFolderId);
                }
                console.log('Master paste ID:', this.masterPasteId);
                this.subscriptions = [];
            }

            async loadSubscriptions() {
                console.log('Loading from paste:', this.masterPasteId);
                try {
                    const content = await this.pastefy.getPasteContent(this.masterPasteId);
                    console.log('Content loaded, length:', content.length);
                    if (!content || content.trim() === '') {
                        console.log('Empty content');
                        this.subscriptions = [];
                        return;
                    }
                    let data;
                    try {
                        data = JSON.parse(content);
                        console.log('Parsed data:', data);
                    } catch (parseError) {
                        console.error('JSON parse error:', parseError.message);
                        this.subscriptions = [];
                        return;
                    }
                    if (data && Array.isArray(data.subscriptions)) {
                        this.subscriptions = data.subscriptions;
                        console.log('Loaded', this.subscriptions.length, 'subscriptions');
                    } else {
                        console.log('No subscriptions array, keys:', Object.keys(data));
                        this.subscriptions = [];
                    }
                    this.processExpirations();
                } catch (error) {
                    console.error('Error loading subscriptions:', error);
                    this.subscriptions = [];
                }
            }

            async saveSubscriptions() {
                // EXACT same format as Bob TV expects — preserve _zedStreamCompatible
                const data = {
                    subscriptions: this.subscriptions,
                    lastUpdated: new Date().toISOString(),
                    userId: this.firebaseUser.uid,
                    _zedStreamCompatible: true,
                    _version: '2.0'
                };
                await this.pastefy.editPaste(this.masterPasteId, {
                    title: 'subscription_master_index',
                    content: JSON.stringify(data, null, 2),
                    visibility: 'PRIVATE'
                });
                console.log('Saved', this.subscriptions.length, 'subscriptions');
            }

            async addSubscription(subscriptionData) {
                const subscription = {
                    id: 'sub_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                    userId: this.firebaseUser.uid,
                    // Bob TV looks for 'subEmail' field — ensure both exist for compatibility
                    subEmail: subscriptionData.subEmail || subscriptionData.userEmail || this.firebaseUser.email,
                    userEmail: subscriptionData.userEmail || subscriptionData.subEmail || this.firebaseUser.email,
                    status: 'active',
                    createdAt: new Date().toISOString(),
                    ...subscriptionData,
                    expiryDate: new Date(subscriptionData.expiryDate).toISOString(),
                    renewedAt: null,
                    renewalCount: 0,
                    autoRenew: subscriptionData.autoRenew || false,
                    renewalType: subscriptionData.renewalType || 'manual',
                    deviceLimit: parseInt(subscriptionData.deviceLimit) || 1,
                    subTier: subscriptionData.subTier || 'standard',
                    connectedDevices: subscriptionData.connectedDevices || []
                };

                // FIX: Always create backup paste and store its ID before pushing to array
                try {
                    const result = await this.pastefy.createPaste(
                        `sub_${subscription.id}`,
                        JSON.stringify(subscription),
                        { visibility: 'PRIVATE', folder: this.dataFolderId }
                    );
                    let backupId = null;
                    if (result && result.paste && result.paste.id) {
                        backupId = result.paste.id;
                    } else if (result && result.id) {
                        backupId = result.id;
                    }
                    if (backupId) {
                        subscription.backupPasteId = backupId;
                        console.log('Backup paste created with ID:', backupId);
                    } else {
                        console.warn('Backup paste created but no ID returned:', result);
                    }
                } catch (e) {
                    console.warn('Backup paste creation failed:', e.message);
                }

                this.subscriptions.push(subscription);
                await this.saveSubscriptions();
                // FIX: Ensure IDs are saved to localStorage after any subscription change
                if (this.masterPasteId) {
                    localStorage.setItem('subscription_master_paste_id', this.masterPasteId);
                }
                if (this.dataFolderId) {
                    localStorage.setItem('subscription_folder_id', this.dataFolderId);
                }
                return subscription;
            }

            async updateSubscription(id, updates) {
                const index = this.subscriptions.findIndex(s => s.id === id);
                if (index === -1) throw new Error('Subscription not found');

                // Apply updates to the subscription object
                const cleanUpdates = { ...updates, updatedAt: new Date().toISOString() };

                // FIX: Filter out null, undefined, AND empty strings to prevent accidental overwrites
                Object.keys(cleanUpdates).forEach(key => {
                    if (cleanUpdates[key] === null || cleanUpdates[key] === undefined || cleanUpdates[key] === '') {
                        delete cleanUpdates[key];
                    }
                });

                // Ensure subEmail is always set for Bob TV compatibility
                if (cleanUpdates.userEmail && !cleanUpdates.subEmail) {
                    cleanUpdates.subEmail = cleanUpdates.userEmail;
                }
                if (cleanUpdates.subEmail && !cleanUpdates.userEmail) {
                    cleanUpdates.userEmail = cleanUpdates.subEmail;
                }

                this.subscriptions[index] = { ...this.subscriptions[index], ...cleanUpdates };

                const sub = this.subscriptions[index];

                // Ensure subEmail exists for Bob TV
                if (!sub.subEmail && sub.userEmail) {
                    sub.subEmail = sub.userEmail;
                }

                // FIX: Ensure backup paste is always created/updated with title preserved
                try {
                    let backupId = sub.backupPasteId;

                    // If we have a stored backup ID, try to update it
                    if (backupId) {
                        try {
                            await this.pastefy.editPaste(backupId, { 
                                title: `sub_${id}`,
                                content: JSON.stringify(sub, null, 2),
                                visibility: 'PRIVATE'
                            });
                            console.log('Backup paste updated by stored ID:', backupId);
                        } catch (editErr) {
                            console.warn('Edit failed for stored backup ID, will recreate:', editErr.message);
                            backupId = null;
                            sub.backupPasteId = null;
                        }
                    }

                    // If no backup ID (or edit failed), search for existing backup by listing folder pastes
                    if (!backupId && this.dataFolderId) {
                        try {
                            const folderDetails = await this.pastefy.getFolder(this.dataFolderId);
                            const pastes = folderDetails.pastes || folderDetails.data?.pastes || [];
                            const found = pastes.find(p => p.title === `sub_${id}`);
                            if (found && found.id) {
                                backupId = found.id;
                                sub.backupPasteId = backupId;
                                await this.pastefy.editPaste(backupId, { 
                                    title: `sub_${id}`,
                                    content: JSON.stringify(sub, null, 2),
                                    visibility: 'PRIVATE'
                                });
                                console.log('Backup paste found in folder and updated:', backupId);
                            }
                        } catch (folderErr) {
                            console.warn('Folder search failed:', folderErr.message);
                        }
                    }

                    // If still no backup, create a new one
                    if (!backupId) {
                        try {
                            const result = await this.pastefy.createPaste(
                                `sub_${id}`,
                                JSON.stringify(sub, null, 2),
                                { visibility: 'PRIVATE', folder: this.dataFolderId }
                            );
                            if (result && result.paste && result.paste.id) {
                                backupId = result.paste.id;
                            } else if (result && result.id) {
                                backupId = result.id;
                            }
                            if (backupId) {
                                sub.backupPasteId = backupId;
                                console.log('New backup paste created for update:', backupId);
                            }
                        } catch (createErr) {
                            console.warn('Failed to create backup paste:', createErr.message);
                        }
                    }
                } catch (e) {
                    console.warn('Backup update/create failed:', e.message);
                }

                await this.saveSubscriptions();

                // Save IDs to Bob TV's shared localStorage keys
                if (this.masterPasteId) {
                    localStorage.setItem('subscription_master_paste_id', this.masterPasteId);
                }
                if (this.dataFolderId) {
                    localStorage.setItem('subscription_folder_id', this.dataFolderId);
                }

                return this.subscriptions[index];
            }

            async deleteSubscription(id) {
                const index = this.subscriptions.findIndex(s => s.id === id);
                if (index === -1) return false;
                const sub = this.subscriptions[index];
                let deleted = false;

                // Try to delete using stored backup paste ID
                if (sub.backupPasteId) {
                    try {
                        await this.pastefy.deletePaste(sub.backupPasteId);
                        console.log('Backup paste deleted by stored ID:', sub.backupPasteId);
                        deleted = true;
                    } catch (e) {
                        console.warn('Backup delete by stored ID failed:', e.message);
                    }
                }

                // Fallback: search in the subscriptions_db folder
                if (!deleted && this.dataFolderId) {
                    try {
                        const folderDetails = await this.pastefy.getFolder(this.dataFolderId);
                        const pastes = folderDetails.pastes || folderDetails.data?.pastes || [];
                        const found = pastes.find(p => p.title === `sub_${id}`);
                        if (found && found.id) {
                            await this.pastefy.deletePaste(found.id);
                            console.log('Backup paste deleted from folder:', found.id);
                            deleted = true;
                        }
                    } catch (e) {
                        console.warn('Folder search delete failed:', e.message);
                    }
                }

                // Remove from local array and save master index
                this.subscriptions.splice(index, 1);
                await this.saveSubscriptions();

                // Save IDs to Bob TV's shared localStorage keys
                if (this.masterPasteId) {
                    localStorage.setItem('subscription_master_paste_id', this.masterPasteId);
                }
                if (this.dataFolderId) {
                    localStorage.setItem('subscription_folder_id', this.dataFolderId);
                }

                console.log('Subscription deleted from master index. Backup deleted:', deleted);
                return deleted;
            }

            processExpirations() {
                const now = new Date();
                let changed = false;
                this.subscriptions.forEach(sub => {
                    const expiry = new Date(sub.expiryDate);
                    const daysUntilExpiry = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
                    if (daysUntilExpiry <= 0 && sub.status === 'active' && !sub.autoRenew) {
                        sub.status = 'expired';
                        sub.expiredAt = now.toISOString();
                        changed = true;
                    }
                });
                if (changed) {
                    this.saveSubscriptions().catch(e => console.error('Save failed:', e));
                }
            }

            async checkAndAutoRenew() {
                const now = new Date();
                let changed = false;
                for (const sub of this.subscriptions) {
                    const expiry = new Date(sub.expiryDate);
                    const daysUntilExpiry = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
                    const shouldRenew = sub.autoRenew && (
                        (sub.status === 'active' && daysUntilExpiry <= 3 && daysUntilExpiry > 0) ||
                        (sub.status === 'expired' && daysUntilExpiry <= 0)
                    );
                    if (shouldRenew) {
                        if (sub.renewedAt) {
                            const lastRenewal = new Date(sub.renewedAt);
                            const hoursSinceRenewal = (now - lastRenewal) / (1000 * 60 * 60);
                            if (hoursSinceRenewal < 24) continue;
                        }
                        await this.renewSubscription(sub.id, false);
                        changed = true;
                    }
                }
                return changed;
            }

            async renewSubscription(id, manual = false) {
                const sub = this.subscriptions.find(s => s.id === id);
                if (!sub) return null;
                if (sub.renewedAt && !manual && sub.status !== 'expired') {
                    const lastRenewal = new Date(sub.renewedAt);
                    const hoursSinceRenewal = (new Date() - lastRenewal) / (1000 * 60 * 60);
                    if (hoursSinceRenewal < 24) return sub;
                }
                const durationMap = { monthly: 30, quarterly: 90, yearly: 365, weekly: 7, daily: 1 };
                const days = durationMap[sub.billingCycle] || 30;
                const currentExpiry = new Date(sub.expiryDate);
                const now = new Date();
                const baseDate = currentExpiry > now ? currentExpiry : now;
                const newExpiry = new Date(baseDate);
                newExpiry.setDate(newExpiry.getDate() + days);
                const updates = {
                    expiryDate: newExpiry.toISOString(),
                    renewedAt: now.toISOString(),
                    renewalCount: (sub.renewalCount || 0) + 1,
                    status: 'active',
                    expiredAt: null
                };
                await this.updateSubscription(id, updates);
                return this.subscriptions.find(s => s.id === id);
            }

            async cancelAutoRenew(id) {
                return this.updateSubscription(id, { autoRenew: false, renewalType: 'manual' });
            }

            async enableAutoRenew(id) {
                return this.updateSubscription(id, { autoRenew: true, renewalType: 'auto' });
            }

            getStats() {
                const now = new Date();
                const active = this.subscriptions.filter(s => s.status === 'active');
                const expired = this.subscriptions.filter(s => s.status === 'expired');
                const expiringSoon = active.filter(s => {
                    const days = Math.ceil((new Date(s.expiryDate) - now) / (1000 * 60 * 60 * 24));
                    return days <= 7 && days > 0;
                });
                const totalRevenue = this.subscriptions.reduce((sum, s) => sum + (parseFloat(s.price) || 0), 0);
                const monthlyRecurring = active
                    .filter(s => s.billingCycle === 'monthly')
                    .reduce((sum, s) => sum + (parseFloat(s.price) || 0), 0);
                const totalDeviceSlots = this.subscriptions.reduce((sum, s) => sum + (parseInt(s.deviceLimit) || 1), 0);
                const totalConnectedDevices = this.subscriptions.reduce((sum, s) => sum + ((s.connectedDevices && s.connectedDevices.length) || 0), 0);
                const tierCounts = {};
                this.subscriptions.forEach(s => {
                    const tier = s.subTier || 'standard';
                    tierCounts[tier] = (tierCounts[tier] || 0) + 1;
                });
                return { 
                    total: this.subscriptions.length, 
                    active: active.length, 
                    expired: expired.length, 
                    expiringSoon: expiringSoon.length, 
                    totalRevenue, 
                    monthlyRecurring, 
                    autoRenewEnabled: active.filter(s => s.autoRenew).length,
                    totalDeviceSlots,
                    totalConnectedDevices,
                    tierCounts
                };
            }

            getExpiringSubscriptions(days = 7) {
                const now = new Date();
                return this.subscriptions.filter(s => {
                    if (s.status !== 'active') return false;
                    const expiry = new Date(s.expiryDate);
                    const diff = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
                    return diff <= days && diff > 0;
                }).sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));
            }
        }

        class AppController {
            constructor() {
                this.pastefy = null;
                this.manager = null;
                this.currentUser = null;
                this.currentFilter = 'all';
                this.init();
            }

            init() {
                this.setupEventListeners();
                this.showDashboard();
                this.tryInitializePastefy();
                this.trackAnalyticsEvent('page_view');
            }

            setupEventListeners() {
                document.getElementById('saveApiKey')?.addEventListener('click', () => this.saveApiKey());
                document.getElementById('addSubscription')?.addEventListener('click', () => this.showAddModal());
                document.getElementById('closeModal')?.addEventListener('click', () => this.hideModal());
                document.getElementById('submitSubscription')?.addEventListener('click', () => this.submitSubscription());
                document.getElementById('cancelForm')?.addEventListener('click', () => this.hideModal());

                document.querySelectorAll('.filter-tab').forEach(tab => {
                    tab.addEventListener('click', (e) => this.filterSubscriptions(e.target.dataset.filter));
                });

                document.getElementById('autoRenew')?.addEventListener('change', (e) => {
                    document.getElementById('renewalOptions').classList.toggle('hidden', !e.target.checked);
                });

                document.getElementById('subModal')?.addEventListener('click', (e) => {
                    if (e.target === document.getElementById('subModal')) this.hideModal();
                });

                document.getElementById('subSearchInput')?.addEventListener('input', (e) => {
                    this.renderSubscriptions(this.currentFilter, e.target.value);
                });

                document.getElementById('sortSelect')?.addEventListener('change', () => {
                    this.renderSubscriptions(this.currentFilter, document.getElementById('subSearchInput')?.value);
                });

                document.addEventListener('keydown', (e) => {
                    if (e.key === 'Escape') this.hideModal();
                });
            }

            async tryInitializePastefy() {
                const savedKey = localStorage.getItem('pastefy_api_key');
                if (savedKey) {
                    document.getElementById('apiKeyInput').value = savedKey;
                    await this.initializePastefy(savedKey);
                }
            }

            async saveApiKey() {
                const key = document.getElementById('apiKeyInput').value.trim();
                if (!key) {
                    this.showToast('Please enter your Pastefy API key', 'error');
                    return;
                }
                localStorage.setItem('pastefy_api_key', key);
                if (typeof firebase !== 'undefined' && firebase.analytics) {
                    firebase.analytics().logEvent('connect_api');
                }
                await this.initializePastefy(key);
            }

            async initializePastefy(apiKey) {
                try {
                    this.pastefy = new PastefyAPI(apiKey);
                    // Store the API key for Bob TV compatibility
                    localStorage.setItem('pastefy_api_key', apiKey);
                    const user = await this.pastefy.getCurrentUser();
                    console.log('Pastefy user:', user);
                    if (!user || user.error) throw new Error('Invalid API key');
                    this.currentUser = { 
                        uid: 'local_user_' + Math.random().toString(36).substr(2, 9), 
                        email: user.email || user.username || 'local@user.app' 
                    };
                    this.manager = new SubscriptionManager(this.pastefy, this.currentUser);
                    await this.manager.initialize();
                    document.getElementById('apiSetup').classList.add('hidden');
                    document.getElementById('mainContent').classList.remove('hidden');
                    this.renderDashboard();
                    this.showToast('Connected to Database!', 'success');
                    this.updateDBStatus('online', 'Database Online');
                    this.updateDBSync('online', 'Synced');
                    this.trackAnalyticsEvent('api_connected');
                    this.startAutoRefresh();

                    // Also initialize Zed Stream app if available
                    if (window.zedApp) {
                        window.zedApp.setSubscriptionManager(this.manager);
                        window.zedApp.setPastefyClient(this.pastefy);
                    }
                } catch (error) {
                    console.error('Pastefy init error:', error);
                    this.showToast('Connection failed: ' + error.message, 'error');
                    this.updateDBStatus('offline', 'Connection Failed');
                    localStorage.removeItem('pastefy_api_key');
                }
            }


            updateDBStatus(status, text) {
                const el = document.getElementById('dbStatusIndicator');
                if (!el) return;
                el.className = `db-indicator ${status}`;
                el.innerHTML = `<i class="fas fa-database"></i> <span>${text}</span>`;
            }

            updateDBSync(status, text) {
                const el = document.getElementById('dbSyncIndicator');
                if (!el) return;
                const icon = status === 'syncing' ? 'fa-sync fa-spin' : status === 'online' ? 'fa-check' : 'fa-times';
                el.className = `db-indicator ${status}`;
                el.innerHTML = `<i class="fas ${icon}"></i> <span>${text}</span>`;
                const lastSync = document.getElementById('dbLastSync');
                if (lastSync) lastSync.textContent = 'Last sync: ' + new Date().toLocaleTimeString();
            }

            startAutoRefresh() {
                setInterval(async () => {
                    if (!this.manager) return;
                    this.manager.processExpirations();
                    const renewed = await this.manager.checkAndAutoRenew();
                    if (renewed) this.showToast('Auto-renewed subscriptions!', 'success');
                    this.renderDashboard();
                }, 30000);
            }

            showDashboard() {
                document.getElementById('subDashboardSection')?.classList.remove('hidden');
                document.getElementById('userEmail').textContent = (this.currentUser && this.currentUser.email) || 'User';
                document.getElementById('userAvatar').src = 'https://ui-avatars.com/api/?name=' + encodeURIComponent((this.currentUser && this.currentUser.email) || 'U');
            }

            renderDashboard() {
                this.renderStats();
                this.renderSubscriptions();
                this.renderExpiringAlert();
                this.renderAnalytics();
                this.renderTierDistribution();
            }

            renderAnalytics() {
                const sessionData = JSON.parse(sessionStorage.getItem('firebase_analytics_session') || '{}');
                document.getElementById('analyticsPageViews').textContent = sessionData.pageViews || 1;
                document.getElementById('analyticsApiConnects').textContent = sessionData.apiConnects || 0;
                document.getElementById('analyticsSubsAdded').textContent = sessionData.subsAdded || 0;
                document.getElementById('analyticsRenewals').textContent = sessionData.renewals || 0;
            }

            renderTierDistribution() {
                if (!this.manager) return;
                const stats = this.manager.getStats();
                const tierCounts = stats.tierCounts || {};
                const total = stats.total || 1;

                const tiers = [
                    { key: 'standard', label: 'Standard', color: '#94a3b8', icon: 'fa-circle' },
                    { key: 'basic', label: 'Basic', color: '#3b82f6', icon: 'fa-star' },
                    { key: 'premium', label: 'Premium', color: '#a855f7', icon: 'fa-gem' },
                    { key: 'gold', label: 'Gold', color: '#f59e0b', icon: 'fa-crown' },
                    { key: 'platinum', label: 'Platinum', color: '#0ea5e9', icon: 'fa-medal' },
                    { key: 'enterprise', label: 'Enterprise', color: '#ef4444', icon: 'fa-building' }
                ];

                const grid = document.getElementById('tierDistributionGrid');
                if (!grid) return;

                grid.innerHTML = tiers.map(tier => {
                    const count = tierCounts[tier.key] || 0;
                    const percent = Math.round((count / total) * 100);
                    return `
                        <div class="p-3 rounded-xl text-center" style="background: var(--bg-tertiary); border: 1px solid var(--border-secondary);">
                            <div class="w-8 h-8 rounded-lg mx-auto mb-2 flex items-center justify-center" style="background: ${tier.color}20; color: ${tier.color};">
                                <i class="fas ${tier.icon} text-sm"></i>
                            </div>
                            <p class="text-lg font-bold" style="color: var(--text-primary)">${count}</p>
                            <p class="text-xs font-medium capitalize" style="color: var(--text-secondary)">${tier.label}</p>
                            <p class="text-xs mt-1" style="color: var(--text-muted)">${percent}%</p>
                        </div>
                    `;
                }).join('');
            }

            trackAnalyticsEvent(eventName) {
                const key = 'firebase_analytics_session';
                const data = JSON.parse(sessionStorage.getItem(key) || '{}');
                const map = {
                    'page_view': 'pageViews',
                    'api_connected': 'apiConnects',
                    'add_subscription': 'subsAdded',
                    'renew_subscription': 'renewals',
                    'add_device': 'devicesAdded',
                    'remove_device': 'devicesRemoved'
                };
                if (map[eventName]) {
                    data[map[eventName]] = (data[map[eventName]] || 0) + 1;
                    sessionStorage.setItem(key, JSON.stringify(data));
                    this.renderAnalytics();
                }
                if (typeof firebase !== 'undefined' && firebase.analytics) {
                    firebase.analytics().logEvent(eventName);
                }
            }

            refreshAnalytics() {
                this.renderAnalytics();
                this.showToast('Analytics refreshed', 'success');
            }

            renderStats() {
                if (!this.manager) return;
                const stats = this.manager.getStats();
                document.getElementById('subStatsGrid').innerHTML = `
                    <div class="stat-card stat-card-blue rounded-xl p-4 sm:p-6 text-white shadow-lg hover:shadow-xl transition-shadow">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="text-white/70 text-xs sm:text-sm font-medium">Total Subscriptions</p>
                                <p class="text-2xl sm:text-3xl font-bold mt-1">${stats.total}</p>
                            </div>
                            <div class="bg-white/20 p-2 sm:p-3 rounded-lg"><i class="fas fa-layer-group text-lg sm:text-xl"></i></div>
                        </div>
                    </div>
                    <div class="stat-card stat-card-green rounded-xl p-4 sm:p-6 text-white shadow-lg hover:shadow-xl transition-shadow">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="text-white/70 text-xs sm:text-sm font-medium">Active</p>
                                <p class="text-2xl sm:text-3xl font-bold mt-1">${stats.active}</p>
                            </div>
                            <div class="bg-white/20 p-2 sm:p-3 rounded-lg"><i class="fas fa-check-circle text-lg sm:text-xl"></i></div>
                        </div>
                    </div>
                    <div class="stat-card stat-card-amber rounded-xl p-4 sm:p-6 text-white shadow-lg hover:shadow-xl transition-shadow">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="text-white/70 text-xs sm:text-sm font-medium">Expiring Soon</p>
                                <p class="text-2xl sm:text-3xl font-bold mt-1">${stats.expiringSoon}</p>
                            </div>
                            <div class="bg-white/20 p-2 sm:p-3 rounded-lg"><i class="fas fa-clock text-lg sm:text-xl"></i></div>
                        </div>
                    </div>
                    <div class="stat-card stat-card-purple rounded-xl p-4 sm:p-6 text-white shadow-lg hover:shadow-xl transition-shadow">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="text-white/70 text-xs sm:text-sm font-medium">Monthly Revenue (ZMW)</p>
                                <p class="text-2xl sm:text-3xl font-bold mt-1">K${stats.monthlyRecurring.toFixed(2)}</p>
                            </div>
                            <div class="bg-white/20 p-2 sm:p-3 rounded-lg"><i class="fas fa-dollar-sign text-lg sm:text-xl"></i></div>
                        </div>
                    </div>
                    <div class="stat-card rounded-xl p-4 sm:p-6 text-white shadow-lg hover:shadow-xl transition-shadow col-span-2 lg:col-span-2" style="background: linear-gradient(135deg, #6366f1 0%, #a855f7 100%);">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="text-white/70 text-xs sm:text-sm font-medium">Total Device Slots</p>
                                <p class="text-2xl sm:text-3xl font-bold mt-1">${stats.totalDeviceSlots} <span class="text-sm font-normal">devices</span></p>
                            </div>
                            <div class="bg-white/20 p-2 sm:p-3 rounded-lg"><i class="fas fa-mobile-alt text-lg sm:text-xl"></i></div>
                        </div>
                        <div class="mt-2 text-xs text-white/60">${stats.totalConnectedDevices} currently connected</div>
                    </div>
                    <div class="stat-card rounded-xl p-4 sm:p-6 text-white shadow-lg hover:shadow-xl transition-shadow col-span-2 lg:col-span-2" style="background: linear-gradient(135deg, #f59e0b 0%, #ef4444 100%);">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="text-white/70 text-xs sm:text-sm font-medium">Premium Tiers</p>
                                <p class="text-2xl sm:text-3xl font-bold mt-1">${(stats.tierCounts.premium || 0) + (stats.tierCounts.gold || 0) + (stats.tierCounts.platinum || 0) + (stats.tierCounts.enterprise || 0)}</p>
                            </div>
                            <div class="bg-white/20 p-2 sm:p-3 rounded-lg"><i class="fas fa-crown text-lg sm:text-xl"></i></div>
                        </div>
                        <div class="mt-2 text-xs text-white/60 flex gap-2 flex-wrap">
                            ${Object.entries(stats.tierCounts).map(([tier, count]) => `<span class="capitalize">${tier}: ${count}</span>`).join(' • ')}
                        </div>
                    </div>
                `;
            }

            renderSubscriptions(filter = 'all', searchQuery = '') {
                if (!this.manager) return;
                this.currentFilter = filter;
                let subs = [...this.manager.subscriptions];

                if (filter === 'active') subs = subs.filter(s => s.status === 'active');
                if (filter === 'expired') subs = subs.filter(s => s.status === 'expired');
                if (filter === 'expiring') {
                    const now = new Date();
                    subs = subs.filter(s => s.status === 'active' && Math.ceil((new Date(s.expiryDate) - now) / (1000 * 60 * 60 * 24)) <= 7);
                }
                if (filter === 'tier-premium') {
                    subs = subs.filter(s => ['premium', 'gold', 'platinum', 'enterprise'].includes(s.subTier));
                }

                if (searchQuery) {
                    const q = searchQuery.toLowerCase();
                    subs = subs.filter(s => 
                        (s.serviceName || '').toLowerCase().includes(q) ||
                        (s.planName || '').toLowerCase().includes(q) ||
                        (s.notes || '').toLowerCase().includes(q) ||
                        (s.subTier || '').toLowerCase().includes(q)
                    );
                }

                const sortValue = document.getElementById('sortSelect')?.value || 'expiry-asc';
                const tierOrder = { standard: 1, basic: 2, premium: 3, gold: 4, platinum: 5, enterprise: 6 };
                subs.sort((a, b) => {
                    switch(sortValue) {
                        case 'expiry-asc': return new Date(a.expiryDate) - new Date(b.expiryDate);
                        case 'expiry-desc': return new Date(b.expiryDate) - new Date(a.expiryDate);
                        case 'price-asc': return (parseFloat(a.price) || 0) - (parseFloat(b.price) || 0);
                        case 'price-desc': return (parseFloat(b.price) || 0) - (parseFloat(a.price) || 0);
                        case 'name-asc': return (a.serviceName || '').localeCompare(b.serviceName || '');
                        case 'name-desc': return (b.serviceName || '').localeCompare(a.serviceName || '');
                        case 'tier-asc': return (tierOrder[a.subTier] || 0) - (tierOrder[b.subTier] || 0);
                        case 'tier-desc': return (tierOrder[b.subTier] || 0) - (tierOrder[a.subTier] || 0);
                        default: return new Date(a.expiryDate) - new Date(b.expiryDate);
                    }
                });

                const container = document.getElementById('subscriptionsList');
                if (subs.length === 0) {
                    container.innerHTML = `
                        <div class="text-center py-12 sm:py-16 px-4 empty-state">
                            <i class="fas fa-inbox text-4xl sm:text-5xl mb-4"></i>
                            <p class="text-base sm:text-lg">No subscriptions found</p>
                            <button onclick="app.showAddModal()" class="btn btn-primary mt-4 text-sm">Add Your First Subscription</button>
                        </div>`;
                    return;
                }

                const now = new Date();
                container.innerHTML = subs.map(sub => {
                    const expiry = new Date(sub.expiryDate);
                    const daysLeft = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
                    const isExpired = daysLeft <= 0;
                    const isExpiringSoon = daysLeft <= 7 && daysLeft > 0;

                    let statusColor = 'bg-emerald-100 text-emerald-700';
                    let statusText = 'Active';
                    let daysText = `${daysLeft} days`;
                    let statusIcon = 'fa-check-circle';
                    let cardBorder = 'border-gray-200';
                    let cardOpacity = '';

                    if (isExpired) { 
                        statusColor = 'bg-red-100 text-red-700'; 
                        statusText = 'Expired'; 
                        daysText = 'Expired'; 
                        statusIcon = 'fa-times-circle';
                        cardBorder = 'border-red-200';
                        cardOpacity = 'opacity-60';
                    }
                    else if (isExpiringSoon) { 
                        statusColor = 'bg-amber-100 text-amber-700'; 
                        statusText = 'Expiring'; 
                        daysText = `${daysLeft} days`; 
                        statusIcon = 'fa-exclamation-circle';
                        cardBorder = 'border-amber-200';
                    }

                    const totalDays = { daily: 1, weekly: 7, monthly: 30, quarterly: 90, yearly: 365 }[sub.billingCycle] || 30;
                    const progressPercent = Math.max(0, Math.min(100, (daysLeft / totalDays) * 100));
                    let progressColor = 'bg-emerald-500';
                    if (progressPercent <= 10) progressColor = 'bg-red-500';
                    else if (progressPercent <= 25) progressColor = 'bg-amber-500';

                    return `
                        <div class="sub-card ${isExpired ? 'expired' : isExpiringSoon ? 'expiring' : 'active'} ${cardOpacity}" data-sub-id="${sub.id}">
                            <div class="flex flex-col sm:flex-row items-start justify-between mb-4 gap-3">
                                <div class="flex items-center gap-3 min-w-0 flex-1">
                                    <div class="w-10 h-10 sm:w-12 sm:h-12 rounded-xl service-icon flex items-center justify-center text-white font-bold text-base sm:text-lg shadow-sm flex-shrink-0">
                                        ${sub.serviceName?.charAt(0).toUpperCase() || 'S'}
                                    </div>
                                    <div class="min-w-0 flex-1">
                                        <h3 class="font-semibold text-base sm:text-lg truncate" style="color: var(--text-primary)">${sub.serviceName || 'Unknown'}</h3>
                                        <p class="text-xs sm:text-sm truncate" style="color: var(--text-secondary)">${sub.planName || sub.planType || 'Standard Plan'}</p>
                                        ${sub.subEmail ? `<p class="text-xs mt-0.5 truncate" style="color: var(--accent-tertiary)"><i class="fas fa-envelope mr-1"></i>${sub.subEmail}</p>` : ''}
                                    </div>
                                </div>
                                <div class="flex flex-row sm:flex-col items-center sm:items-end gap-1 sm:gap-1 flex-shrink-0">
                                    <span class="badge-${isExpired ? 'expired' : isExpiringSoon ? 'expiring' : 'active'} px-2.5 sm:px-3 py-1 rounded-full text-xs font-medium flex items-center gap-1 whitespace-nowrap">
                                        <i class="fas ${statusIcon}"></i>${statusText}
                                    </span>
                                    ${sub.autoRenew ? '<span class="badge-auto px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap"><i class="fas fa-sync-alt mr-1"></i>Auto</span>' : ''}
                                </div>
                            </div>

                            <div class="mb-4">
                                <div class="flex justify-between text-xs mb-1" style="color: var(--text-secondary)">
                                    <span>Time Remaining</span>
                                    <span class="font-medium">${daysText}</span>
                                </div>
                                <div class="progress-track">
                                    <div class="progress-fill ${progressPercent <= 10 ? 'danger' : progressPercent <= 25 ? 'warning' : 'good'}" style="width: ${progressPercent}%"></div>
                                </div>
                            </div>

                            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 mb-4">
                                <div class="info-box">
                                    <p class="info-box-label">Price</p>
                                    <p class="info-box-value">K${sub.price || '0.00'}</p>
                                    <p class="info-box-sub">/${sub.billingCycle || 'month'}</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Expires</p>
                                    <p class="info-box-value ${isExpiringSoon ? 'text-amber-500' : isExpired ? 'text-red-500' : ''}">${daysText}</p>
                                    <p class="info-box-sub">${expiry.toLocaleDateString()}</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Devices</p>
                                    <p class="info-box-value">${(sub.connectedDevices && sub.connectedDevices.length) || 0}/${sub.deviceLimit || 1}</p>
                                    <p class="info-box-sub">connected</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Tier</p>
                                    <p class="info-box-value capitalize"><span class="tier-badge-${sub.subTier || 'standard'} px-1.5 py-0.5 rounded text-xs font-semibold">${sub.subTier || 'standard'}</span></p>
                                    <p class="info-box-sub">plan level</p>
                                </div>
                            </div>

                            ${sub.notes ? `<p class="notes-box text-xs sm:text-sm mb-3 break-words"><i class="fas fa-sticky-note mr-1 text-yellow-500"></i>${sub.notes}</p>` : ''}

                            <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between pt-3 sm:pt-4 gap-3" style="border-top: 1px solid var(--border-secondary)">
                                <div class="flex items-center gap-2 text-xs flex-wrap">
                                    <span class="tier-badge-${sub.subTier || 'standard'} px-2 py-0.5 rounded text-xs font-semibold capitalize">${sub.subTier || 'standard'}</span>
                                    <span class="plan-badge">${sub.planType || 'basic'}</span>
                                    <span style="color: var(--text-muted)">${new Date(sub.createdAt).toLocaleDateString()}</span>
                                </div>
                                <div class="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full sm:w-auto">
                                    ${isExpired ? `<button onclick="app.renewSubscription('${sub.id}')" class="btn btn-success text-xs sm:text-sm flex-1 sm:flex-none"><i class="fas fa-redo mr-1"></i>Renew Now</button>` : ''}
                                    ${!isExpired ? `<button onclick="app.showDeviceManager('${sub.id}')" class="btn btn-secondary text-xs sm:text-sm"><i class="fas fa-mobile-alt mr-1"></i>Devices</button>` : ''}
                                    ${!isExpired && !sub.autoRenew ? `<button onclick="app.enableAutoRenew('${sub.id}')" class="btn btn-secondary text-xs sm:text-sm"><i class="fas fa-sync-alt mr-1"></i>Enable Auto</button>` : ''}
                                    ${sub.autoRenew ? `<button onclick="app.cancelAutoRenew('${sub.id}')" class="btn btn-secondary text-xs sm:text-sm"><i class="fas fa-pause mr-1"></i>Disable Auto</button>` : ''}
                                    <button onclick="app.editSubscription('${sub.id}')" class="btn-icon" title="Edit"><i class="fas fa-pencil-alt"></i></button>
                                    <button onclick="app.deleteSubscription('${sub.id}')" class="btn-icon danger" title="Delete"><i class="fas fa-trash-alt"></i></button>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');
            }

            renderExpiringAlert() {
                if (!this.manager) return;
                const expiring = this.manager.getExpiringSubscriptions(3);
                const alert = document.getElementById('expiringAlert');
                if (expiring.length > 0) {
                    alert.innerHTML = `
                        <div class="alert-banner p-3 sm:p-4 mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm animate-pulse-slow">
                            <div class="flex items-center gap-3">
                                <div class="p-2 sm:p-2.5 rounded-lg flex-shrink-0" style="background: var(--bg-warning)">
                                    <i class="fas fa-exclamation-triangle text-amber-500 text-base sm:text-lg"></i>
                                </div>
                                <div>
                                    <p class="font-semibold text-sm sm:text-base" style="color: var(--text-primary)">${expiring.length} subscription${expiring.length > 1 ? 's' : ''} expiring within 3 days</p>
                                    <p class="text-xs sm:text-sm" style="color: var(--text-secondary)">Auto-renewal will process automatically</p>
                                </div>
                            </div>
                            <button onclick="app.renewAllExpiring()" class="btn btn-success w-full sm:w-auto text-xs sm:text-sm whitespace-nowrap">
                                <i class="fas fa-redo mr-1"></i>Renew All Now
                            </button>
                        </div>`;
                } else { 
                    alert.innerHTML = ''; 
                }
            }

            filterSubscriptions(filter) {
                document.querySelectorAll('.filter-tab').forEach(tab => tab.classList.remove('active'));
                const activeTab = document.querySelector(`[data-filter="${filter}"]`);
                if (activeTab) activeTab.classList.add('active');
                this.renderSubscriptions(filter, document.getElementById('subSearchInput')?.value);
            }

            showAddModal() {
                document.getElementById('subModalTitle').textContent = 'Add Subscription';
                document.getElementById('subModal').classList.remove('hidden');
                document.getElementById('editId').value = '';
                this.resetForm();
                document.body.style.overflow = 'hidden';
            }

            hideModal() { 
                document.getElementById('subModal').classList.add('hidden');
                document.body.style.overflow = '';
            }

            resetForm() {
                document.getElementById('subForm').reset();
                document.getElementById('subEmail').value = '';
                document.getElementById('subTier').value = 'standard';
                document.getElementById('deviceLimit').value = 1;
                document.getElementById('deviceLimitValue').textContent = '1 device';
                document.getElementById('renewalOptions').classList.add('hidden');
                const d = new Date(); 
                d.setDate(d.getDate() + 30);
                document.getElementById('expiryDate').value = d.toISOString().split('T')[0];
            }

            async submitSubscription() {
                this.updateDBSync('syncing', 'Saving to database...');
                const editId = document.getElementById('editId').value;
                const data = {
                    serviceName: document.getElementById('serviceName').value.trim(),
                    planName: document.getElementById('planName').value.trim(),
                    planType: document.getElementById('planType').value,
                    subTier: document.getElementById('subTier').value,
                    price: parseFloat(document.getElementById('price').value) || 0,
                    billingCycle: document.getElementById('billingCycle').value,
                    expiryDate: document.getElementById('expiryDate').value,
                    deviceLimit: parseInt(document.getElementById('deviceLimit').value) || 1,
                    autoRenew: document.getElementById('autoRenew').checked,
                    renewalType: document.getElementById('renewalType').value,
                    notes: document.getElementById('notes').value.trim()
                };

                // FIX: Only include subEmail if it has a value — prevents empty string overwrite
                const emailVal = document.getElementById('subEmail').value.trim();
                if (emailVal) {
                    data.subEmail = emailVal;
                }
                if (!data.serviceName || !data.expiryDate) { 
                    this.showToast('Service name and expiry date required', 'error'); 
                    return; 
                }
                try {
                    if (editId) { 
                        await this.manager.updateSubscription(editId, data); 
                        this.showToast('Subscription updated!', 'success'); 
                    }
                    else { 
                        await this.manager.addSubscription(data); 
                        this.showToast('Subscription added!', 'success'); 
                        this.trackAnalyticsEvent('add_subscription');
                    }
                    this.hideModal(); 
                    this.renderDashboard();
                    this.updateDBSync('online', 'Synced');
                } catch (error) { 
                    this.showToast('Error: ' + error.message, 'error'); 
                    this.updateDBSync('offline', 'Save Failed');
                }
            }

            async renewSubscription(id) { 
                this.updateDBSync('syncing', 'Renewing in database...');
                try { 
                    await this.manager.renewSubscription(id, true); 
                    this.showToast('Subscription renewed!', 'success'); 
                    this.renderDashboard(); 
                    this.trackAnalyticsEvent('renew_subscription');
                    this.updateDBSync('online', 'Synced');
                } catch (e) { 
                    this.showToast(e.message, 'error'); 
                    this.updateDBSync('offline', 'Delete Failed');
                } 
            }

            async renewAllExpiring() { 
                this.updateDBSync('syncing', 'Renewing all in database...');
                const exp = this.manager.getExpiringSubscriptions(3); 
                let c = 0; 
                for (const s of exp) { 
                    try { 
                        await this.manager.renewSubscription(s.id, true); 
                        c++; 
                    } catch (e) {} 
                } 
                this.showToast(`Renewed ${c} subscriptions!`, 'success'); 
                this.renderDashboard();
                this.updateDBSync('online', 'Synced'); 
            }

            async enableAutoRenew(id) { 
                try { 
                    await this.manager.enableAutoRenew(id); 
                    this.showToast('Auto-renewal enabled!', 'success'); 
                    this.renderDashboard(); 
                    if (typeof firebase !== 'undefined' && firebase.analytics) {
                        firebase.analytics().logEvent('enable_auto_renew');
                    }
                } catch (e) { 
                    this.showToast(e.message, 'error'); 
                    this.updateDBSync('offline', 'Renew Failed');
                } 
            }

            async cancelAutoRenew(id) { 
                try { 
                    await this.manager.cancelAutoRenew(id); 
                    this.showToast('Auto-renewal disabled', 'success'); 
                    this.renderDashboard(); 
                    if (typeof firebase !== 'undefined' && firebase.analytics) {
                        firebase.analytics().logEvent('disable_auto_renew');
                    }
                } catch (e) { 
                    this.showToast(e.message, 'error'); 
                } 
            }

            async editSubscription(id) {
                const sub = this.manager.subscriptions.find(s => s.id === id);
                if (!sub) return;
                document.getElementById('editId').value = id;
                document.getElementById('serviceName').value = sub.serviceName || '';
                document.getElementById('subEmail').value = sub.subEmail || '';
                document.getElementById('planName').value = sub.planName || '';
                document.getElementById('planType').value = sub.planType || 'basic';
                document.getElementById('subTier').value = sub.subTier || 'standard';
                document.getElementById('price').value = sub.price || '';
                document.getElementById('billingCycle').value = sub.billingCycle || 'monthly';
                document.getElementById('expiryDate').value = new Date(sub.expiryDate).toISOString().split('T')[0];
                document.getElementById('deviceLimit').value = sub.deviceLimit || 1;
                document.getElementById('deviceLimitValue').textContent = (sub.deviceLimit || 1) + ' device' + ((sub.deviceLimit || 1) > 1 ? 's' : '');
                document.getElementById('autoRenew').checked = sub.autoRenew || false;
                document.getElementById('renewalType').value = sub.renewalType || 'manual';
                document.getElementById('renewalOptions').classList.toggle('hidden', !sub.autoRenew);
                document.getElementById('notes').value = sub.notes || '';
                document.getElementById('subModalTitle').textContent = 'Edit Subscription';
                document.getElementById('subModal').classList.remove('hidden');
                document.body.style.overflow = 'hidden';
            }

            async deleteSubscription(id) {
                if (!confirm('Are you sure you want to delete this subscription? This will remove it from the API database.')) return;
                this.updateDBSync('syncing', 'Deleting from database...');
                try { 
                    await this.manager.deleteSubscription(id); 
                    this.showToast('Subscription deleted from database', 'success');
                    this.updateDBSync('online', 'Synced'); 
                    this.renderDashboard(); 
                    if (typeof firebase !== 'undefined' && firebase.analytics) {
                        firebase.analytics().logEvent('delete_subscription');
                    }
                } catch (e) { 
                    this.showToast(e.message, 'error'); 
                }
            }

            async addDevice(subId, deviceInfo) {
                const sub = this.manager.subscriptions.find(s => s.id === subId);
                if (!sub) return;
                const currentDevices = sub.connectedDevices || [];
                const limit = parseInt(sub.deviceLimit) || 1;
                if (currentDevices.length >= limit) {
                    this.showToast(`Device limit reached (${limit}). Remove a device first.`, 'error');
                    return false;
                }
                const device = {
                    id: 'dev_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                    name: deviceInfo.name || 'Unknown Device',
                    type: deviceInfo.type || 'mobile',
                    addedAt: new Date().toISOString(),
                    lastActive: new Date().toISOString()
                };
                currentDevices.push(device);
                await this.manager.updateSubscription(subId, { connectedDevices: currentDevices });
                this.showToast('Device added successfully', 'success');
                this.trackAnalyticsEvent('add_device');
                this.renderDashboard();
                return true;
            }

            async removeDevice(subId, deviceId) {
                const sub = this.manager.subscriptions.find(s => s.id === subId);
                if (!sub) return;
                const currentDevices = (sub.connectedDevices || []).filter(d => d.id !== deviceId);
                await this.manager.updateSubscription(subId, { connectedDevices: currentDevices });
                this.showToast('Device removed', 'success');
                this.trackAnalyticsEvent('remove_device');
                this.renderDashboard();
            }

            async updateDeviceActivity(subId, deviceId) {
                const sub = this.manager.subscriptions.find(s => s.id === subId);
                if (!sub) return;
                const devices = (sub.connectedDevices || []).map(d => {
                    if (d.id === deviceId) {
                        return { ...d, lastActive: new Date().toISOString() };
                    }
                    return d;
                });
                await this.manager.updateSubscription(subId, { connectedDevices: devices });
            }

            showDeviceManager(subId) {
                const sub = this.manager.subscriptions.find(s => s.id === subId);
                if (!sub) return;
                const devices = sub.connectedDevices || [];
                const limit = parseInt(sub.deviceLimit) || 1;

                let deviceListHtml = '';
                if (devices.length === 0) {
                    deviceListHtml = '<p class="text-sm text-center py-4" style="color: var(--text-muted)">No devices connected yet</p>';
                } else {
                    deviceListHtml = devices.map(dev => `
                        <div class="flex items-center justify-between p-3 rounded-lg mb-2" style="background: var(--bg-primary); border: 1px solid var(--border-primary);">
                            <div class="flex items-center gap-3">
                                <div class="w-8 h-8 rounded-lg flex items-center justify-center" style="background: var(--bg-accent); color: var(--accent-tertiary);">
                                    <i class="fas ${dev.type === 'tv' ? 'fa-tv' : dev.type === 'desktop' ? 'fa-desktop' : 'fa-mobile-alt'}"></i>
                                </div>
                                <div>
                                    <p class="text-sm font-medium" style="color: var(--text-primary)">${dev.name}</p>
                                    <p class="text-xs" style="color: var(--text-muted)">Last active: ${new Date(dev.lastActive).toLocaleString()}</p>
                                </div>
                            </div>
                            <button onclick="app.removeDevice('${subId}', '${dev.id}')" class="btn-icon danger" style="width: 32px; height: 32px;">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>
                    `).join('');
                }

                const modal = document.createElement('div');
                modal.id = 'deviceManagerModal';
                modal.className = 'fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4';
                modal.innerHTML = `
                    <div class="modal-content rounded-2xl w-full max-w-md p-6 modal-enter" style="max-height: 80vh; overflow-y: auto;">
                        <div class="flex items-center justify-between mb-4">
                            <div>
                                <h2 class="text-lg font-bold" style="color: var(--text-primary)">Device Manager</h2>
                                <p class="text-xs" style="color: var(--text-secondary)">${sub.serviceName} — ${devices.length}/${limit} devices</p>
                            </div>
                            <button onclick="document.getElementById('deviceManagerModal').remove()" class="btn-icon min-h-[44px] min-w-[44px]">
                                <i class="fas fa-times"></i>
                            </button>
                        </div>
                        <div class="mb-4">
                            <div class="flex items-center justify-between text-xs mb-2" style="color: var(--text-secondary)">
                                <span>Usage</span>
                                <span>${devices.length}/${limit}</span>
                            </div>
                            <div class="progress-track">
                                <div class="progress-fill ${devices.length >= limit ? 'danger' : devices.length >= limit * 0.8 ? 'warning' : 'good'}" style="width: ${(devices.length / limit) * 100}%"></div>
                            </div>
                        </div>
                        <div class="mb-4 max-h-60 overflow-y-auto">
                            ${deviceListHtml}
                        </div>
                        ${devices.length < limit ? `
                        <div class="p-3 rounded-lg mb-4" style="background: var(--bg-primary); border: 1px solid var(--border-primary);">
                            <p class="text-xs font-semibold uppercase tracking-wider mb-2" style="color: var(--accent-tertiary)">Add New Device</p>
                            <div class="flex gap-2 mb-2">
                                <input type="text" id="newDeviceName" placeholder="Device name..." class="form-input flex-1 text-sm min-h-[40px]">
                                <select id="newDeviceType" class="select-input min-h-[40px] text-sm">
                                    <option value="mobile">Mobile</option>
                                    <option value="tv">TV</option>
                                    <option value="desktop">Desktop</option>
                                    <option value="tablet">Tablet</option>
                                </select>
                            </div>
                            <button onclick="app.addDevice('${subId}', { name: document.getElementById('newDeviceName').value, type: document.getElementById('newDeviceType').value }); document.getElementById('deviceManagerModal').remove();" class="btn btn-primary w-full text-sm min-h-[40px]">
                                <i class="fas fa-plus mr-1"></i>Add Device
                            </button>
                        </div>
                        ` : `<div class="p-3 rounded-lg text-center" style="background: var(--bg-danger); border: 1px solid var(--border-danger);">
                            <p class="text-sm" style="color: var(--status-expired-text)"><i class="fas fa-exclamation-circle mr-1"></i>Device limit reached. Remove a device to add a new one.</p>
                        </div>`}
                    </div>
                `;
                modal.addEventListener('click', (e) => {
                    if (e.target === modal) modal.remove();
                });
                document.body.appendChild(modal);
            }

            showToast(message, type = 'info') {
                document.querySelectorAll('.toast-notification').forEach(t => t.remove());
                const icons = { success: 'fa-check-circle', error: 'fa-exclamation-circle', info: 'fa-info-circle', warning: 'fa-exclamation-triangle' };
                const colors = { success: '#10b981', error: '#ef4444', info: '#3b82f6', warning: '#f59e0b' };
                const toast = document.createElement('div');
                toast.className = `toast-notification toast-${type} fixed bottom-4 sm:bottom-6 right-4 sm:right-6 left-4 sm:left-auto z-50 flex items-center gap-3 font-medium animate-slide-in max-w-full sm:max-w-md`;
                toast.style.color = 'var(--text-primary)';
                toast.innerHTML = `<i class="fas ${icons[type]} text-lg flex-shrink-0" style="color: ${colors[type]}"></i><span class="break-words">${message}</span>`;
                document.getElementById('toastContainer').appendChild(toast);
                setTimeout(() => { 
                    toast.style.opacity = '0'; 
                    toast.style.transform = 'translateY(20px)'; 
                    setTimeout(() => toast.remove(), 300); 
                }, 4000);
            }
        }

        const app = new AppController();
        window.app = app;
