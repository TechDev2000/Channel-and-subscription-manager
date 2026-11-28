/**
         * ZedStreamApp - Zed Stream TV Hub Compatibility Layer
         * 
         * This module provides full compatibility between the Subscription Manager
         * and Zed Stream TV Hub by:
         * 1. Reading/writing subscription_master_index in the format Zed Stream expects
         * 2. Providing subscription validation (email, expiry, device limits, tier)
         * 3. Implementing checkForceLogout for subscription gating
         * 4. Syncing subscription data for Zed Stream consumption
         */
        class ZedStreamApp {
            constructor() {
                this.manager = null;
                this.pastefy = null;
                this.zedConfig = {
                    masterPasteId: localStorage.getItem('zed_master_paste_id') || '',
                    pollInterval: parseInt(localStorage.getItem('zed_poll_interval')) || 30,
                    defaultDeviceLimit: parseInt(localStorage.getItem('zed_default_devices')) || 1,
                    enforceExpiry: localStorage.getItem('zed_enforce_expiry') !== 'false',
                    enforceDevices: localStorage.getItem('zed_enforce_devices') !== 'false',
                    enforceTier: localStorage.getItem('zed_enforce_tier') !== 'false',
                    autoSync: localStorage.getItem('zed_auto_sync') === 'true'
                };
                this.autoSyncInterval = null;
            }

            setSubscriptionManager(manager) {
                this.manager = manager;
                this.updateZedUI();
            }

            setPastefyClient(pastefy) {
                this.pastefy = pastefy;
            }

            // ==================== ZED STREAM VALIDATION ====================

            /**
             * Validates a subscription for Zed Stream access
             * Returns: { valid: boolean, reason: string, subscription: object }
             */
            validateForZed(subscription, userEmail) {
                const now = new Date();
                const expiry = new Date(subscription.expiryDate);
                const daysLeft = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));

                // Check email match (supports both subEmail and userEmail for backward compat)
                const subEmail = subscription.subEmail || subscription.userEmail;
                if (subEmail && subEmail.toLowerCase() !== userEmail.toLowerCase()) {
                    return { valid: false, reason: 'EMAIL_MISMATCH', subscription };
                }

                // Check expiry
                if (this.zedConfig.enforceExpiry && daysLeft <= 0 && !subscription.autoRenew) {
                    return { valid: false, reason: 'EXPIRED', subscription, daysLeft };
                }

                // Check device limit
                const connectedCount = (subscription.connectedDevices || []).length;
                const limit = parseInt(subscription.deviceLimit) || this.zedConfig.defaultDeviceLimit;
                if (this.zedConfig.enforceDevices && connectedCount >= limit) {
                    return { valid: false, reason: 'DEVICE_LIMIT_REACHED', subscription, connectedCount, limit };
                }

                // Check tier for mature content
                const premiumTiers = ['premium', 'gold', 'platinum', 'enterprise'];
                const hasPremiumAccess = premiumTiers.includes(subscription.subTier);

                return { 
                    valid: true, 
                    reason: 'OK', 
                    subscription,
                    daysLeft,
                    hasPremiumAccess,
                    deviceSlotsRemaining: limit - connectedCount
                };
            }

            /**
             * Validates ALL subscriptions for a given email
             * Returns array of validation results
             */
            validateAllForZed(email) {
                if (!this.manager) return [];
                return this.manager.subscriptions.map(sub => this.validateForZed(sub, email));
            }

            /**
             * checkForceLogout - The critical function Zed Stream calls
             * Returns true if user should be logged out (no valid subscription)
             */
            checkForceLogout(userEmail) {
                if (!this.manager) return true;

                const validations = this.validateAllForZed(userEmail);
                const hasValid = validations.some(v => v.valid);

                if (!hasValid) {
                    // All subscriptions invalid - force logout
                    const reasons = validations.map(v => v.reason).filter((r, i, arr) => arr.indexOf(r) === i);
                    console.log('[ZedStream] Force logout triggered. Reasons:', reasons);
                    return {
                        shouldLogout: true,
                        reasons,
                        message: this.getLogoutMessage(reasons),
                        subscriptions: validations
                    };
                }

                // User has at least one valid subscription
                const validSubs = validations.filter(v => v.valid);
                const bestSub = validSubs.sort((a, b) => {
                    const tierOrder = { enterprise: 6, platinum: 5, gold: 4, premium: 3, basic: 2, standard: 1 };
                    return (tierOrder[b.subscription.subTier] || 0) - (tierOrder[a.subscription.subTier] || 0);
                })[0];

                return {
                    shouldLogout: false,
                    bestSubscription: bestSub.subscription,
                    hasPremiumAccess: bestSub.hasPremiumAccess,
                    daysLeft: bestSub.daysLeft,
                    deviceSlotsRemaining: bestSub.deviceSlotsRemaining,
                    allValid: validSubs
                };
            }

            getLogoutMessage(reasons) {
                if (reasons.includes('EXPIRED')) {
                    return 'Your subscription has expired. Please renew to continue watching.';
                }
                if (reasons.includes('EMAIL_MISMATCH')) {
                    return 'No subscription found for this email address.';
                }
                if (reasons.includes('DEVICE_LIMIT_REACHED')) {
                    return 'Device limit reached. Please remove a device from your account.';
                }
                return 'Your subscription is not valid. Please subscribe to continue.';
            }

            // ==================== SYNC OPERATIONS ====================

            async syncToZedStream() {
                if (!this.manager || !this.pastefy) {
                    showToast('Please connect to Pastefy API first', 'error');
                    return;
                }

                try {
                    // Ensure the master paste is in the EXACT format Bob TV expects
                    const zedFormattedData = {
                        subscriptions: this.manager.subscriptions.map(sub => ({
                            id: sub.id,
                            subEmail: sub.subEmail || sub.userEmail,  // Bob TV looks for subEmail
                            userEmail: sub.userEmail || sub.subEmail,   // Keep both for compatibility
                            serviceName: sub.serviceName,
                            status: sub.status,
                            expiryDate: sub.expiryDate,
                            deviceLimit: sub.deviceLimit || 1,
                            connectedDevices: sub.connectedDevices || [],
                            subTier: sub.subTier || 'standard',
                            autoRenew: sub.autoRenew || false,
                            price: sub.price || 0,
                            billingCycle: sub.billingCycle || 'monthly',
                            planType: sub.planType || 'basic',
                            createdAt: sub.createdAt,
                            renewedAt: sub.renewedAt,
                            renewalCount: sub.renewalCount || 0
                        })),
                        lastUpdated: new Date().toISOString(),
                        _zedStreamCompatible: true,
                        _version: '2.0'
                    };

                    // Include title when editing to prevent title reset
                    await this.pastefy.editPaste(this.manager.masterPasteId, {
                        title: 'subscription_master_index',
                        content: JSON.stringify(zedFormattedData, null, 2),
                        visibility: 'PRIVATE'
                    });

                    // Save to Bob TV's shared localStorage keys
                    localStorage.setItem('subscription_master_paste_id', this.manager.masterPasteId);
                    localStorage.setItem('subscription_folder_id', this.manager.dataFolderId || '');

                    // Update UI
                    this.updateSyncStatus(true);
                    showToast('Successfully synced to Zed Stream format!', 'success');

                    // Update Zed Stream config with master paste ID
                    this.zedConfig.masterPasteId = this.manager.masterPasteId;
                    localStorage.setItem('zed_master_paste_id', this.manager.masterPasteId);
                    document.getElementById('zedMasterPasteId').textContent = this.manager.masterPasteId;
                    document.getElementById('zedFolderId').textContent = this.manager.dataFolderId || '--';

                } catch (error) {
                    console.error('Zed Stream sync failed:', error);
                    this.updateSyncStatus(false);
                    showToast('Zed Stream sync failed: ' + error.message, 'error');
                }
            }

            updateSyncStatus(synced) {
                const statusEl = document.getElementById('zedSyncStatus');
                if (synced) {
                    statusEl.className = 'zed-stream-sync-status synced';
                    statusEl.innerHTML = '<i class="fas fa-check-circle"></i> <span>Synced with Zed Stream</span>';
                } else {
                    statusEl.className = 'zed-stream-sync-status unsynced';
                    statusEl.innerHTML = '<i class="fas fa-times-circle"></i> <span>Not Synced</span>';
                }
            }

            toggleAutoSync(enabled) {
                this.zedConfig.autoSync = enabled;
                localStorage.setItem('zed_auto_sync', enabled);

                if (enabled) {
                    // Start auto-sync every 30 seconds
                    this.autoSyncInterval = setInterval(() => {
                        this.syncToZedStream();
                    }, 30000);
                    showToast('Auto-sync enabled (every 30s)', 'success');
                } else {
                    if (this.autoSyncInterval) {
                        clearInterval(this.autoSyncInterval);
                        this.autoSyncInterval = null;
                    }
                    showToast('Auto-sync disabled', 'info');
                }
            }

            // ==================== UI RENDERING ====================

            updateZedUI() {
                if (!this.manager) return;

                const stats = this.manager.getStats();
                const now = new Date();

                // Calculate Zed-specific stats
                const zedReadySubs = this.manager.subscriptions.filter(sub => {
                    const hasEmail = sub.subEmail && sub.subEmail.includes('@');
                    const hasExpiry = sub.expiryDate;
                    return hasEmail && hasExpiry;
                });

                const activeAccess = zedReadySubs.filter(sub => {
                    const expiry = new Date(sub.expiryDate);
                    return expiry > now || sub.autoRenew;
                });

                const blocked = zedReadySubs.filter(sub => {
                    const expiry = new Date(sub.expiryDate);
                    return expiry <= now && !sub.autoRenew;
                });

                const totalDevices = this.manager.subscriptions.reduce((sum, s) => 
                    sum + ((s.connectedDevices && s.connectedDevices.length) || 0), 0);

                document.getElementById('zedTotalSubs').textContent = zedReadySubs.length;
                document.getElementById('zedActiveAccess').textContent = activeAccess.length;
                document.getElementById('zedBlocked').textContent = blocked.length;
                document.getElementById('zedTotalDevices').textContent = totalDevices;

                // Update master paste ID display
                if (this.manager.masterPasteId) {
                    document.getElementById('zedMasterPasteId').textContent = this.manager.masterPasteId;
                }
                if (this.manager.dataFolderId) {
                    document.getElementById('zedFolderId').textContent = this.manager.dataFolderId;
                }

                this.renderZedSubscriptionsList();
            }

            renderZedSubscriptionsList() {
                if (!this.manager) return;
                const container = document.getElementById('zedSubscriptionsList');
                const subs = this.manager.subscriptions;

                if (subs.length === 0) {
                    container.innerHTML = `
                        <div class="text-center py-12 sm:py-16 empty-state">
                            <i class="fas fa-inbox text-4xl sm:text-5xl mb-4"></i>
                            <p class="text-base sm:text-lg font-medium">No subscriptions yet</p>
                            <p class="text-sm mt-1" style="color: var(--text-secondary)">Add subscriptions in the Sub Manager tab to see them here</p>
                        </div>`;
                    return;
                }

                const now = new Date();
                container.innerHTML = subs.map(sub => {
                    const expiry = new Date(sub.expiryDate);
                    const daysLeft = Math.ceil((expiry - now) / (1000 * 60 * 60 * 24));
                    const isExpired = daysLeft <= 0;
                    const isZedReady = sub.subEmail && sub.subEmail.includes('@');
                    const connectedCount = (sub.connectedDevices || []).length;
                    const limit = parseInt(sub.deviceLimit) || 1;
                    const isAtLimit = connectedCount >= limit;

                    return `
                        <div class="sub-card ${isExpired ? 'expired' : ''}" style="${!isZedReady ? 'opacity:0.7;' : ''}">
                            <div class="flex flex-col sm:flex-row items-start justify-between mb-3 gap-2">
                                <div class="flex items-center gap-3">
                                    <div class="w-10 h-10 rounded-xl service-icon flex items-center justify-center text-white font-bold text-sm">
                                        ${sub.serviceName?.charAt(0).toUpperCase() || 'S'}
                                    </div>
                                    <div>
                                        <h3 class="font-semibold text-sm sm:text-base" style="color: var(--text-primary)">${sub.serviceName || 'Unknown'}</h3>
                                        <div class="flex items-center gap-2 mt-0.5">
                                            <span class="tier-badge-${sub.subTier || 'standard'} px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase">${sub.subTier || 'standard'}</span>
                                            ${isZedReady ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-medium">Zed Ready</span>' : '<span class="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-medium">No Email</span>'}
                                        </div>
                                    </div>
                                </div>
                                <div class="flex items-center gap-1.5">
                                    ${sub.autoRenew ? '<span class="badge-auto px-2 py-0.5 rounded-full text-xs"><i class="fas fa-sync-alt mr-1"></i>Auto</span>' : ''}
                                    <span class="${isExpired ? 'badge-expired' : daysLeft <= 7 ? 'badge-expiring' : 'badge-active'} px-2 py-0.5 rounded-full text-xs">
                                        ${isExpired ? 'Expired' : daysLeft + ' days'}
                                    </span>
                                </div>
                            </div>

                            <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
                                <div class="info-box">
                                    <p class="info-box-label">Email</p>
                                    <p class="info-box-value text-xs truncate">${sub.subEmail || 'Not set'}</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Devices</p>
                                    <p class="info-box-value ${isAtLimit ? 'text-red-500' : ''}">${connectedCount}/${limit}</p>
                                    <p class="info-box-sub">${isAtLimit ? 'LIMIT REACHED' : 'slots used'}</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Expiry</p>
                                    <p class="info-box-value ${isExpired ? 'text-red-500' : daysLeft <= 7 ? 'text-amber-500' : ''}">${expiry.toLocaleDateString()}</p>
                                </div>
                            </div>

                            <div class="flex items-center justify-between pt-2" style="border-top: 1px solid var(--border-secondary)">
                                <span class="text-xs" style="color: var(--text-muted)">ID: ${sub.id.substring(0, 16)}...</span>
                                <div class="flex gap-1.5">
                                    <button onclick="zedApp.validateSingleForZed('${sub.id}')" class="btn-icon" title="Validate for Zed">
                                        <i class="fas fa-shield-alt text-xs"></i>
                                    </button>
                                    <button onclick="app.editSubscription('${sub.id}')" class="btn-icon" title="Edit">
                                        <i class="fas fa-pencil-alt text-xs"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                    `;
                }).join('');
            }

            // ==================== VALIDATION UI ====================

            validateSingleForZed(subId) {
                if (!this.manager) return;
                const sub = this.manager.subscriptions.find(s => s.id === subId);
                if (!sub) return;

                // Simulate validation with a test email (in real usage, this would be the logged-in user's email)
                const testEmail = sub.subEmail || 'test@example.com';
                const result = this.validateForZed(sub, testEmail);

                const modal = document.createElement('div');
                modal.className = 'fixed inset-0 modal-overlay z-50 flex items-center justify-center p-4';
                modal.innerHTML = `
                    <div class="modal-content rounded-2xl w-full max-w-md p-6 modal-enter">
                        <div class="flex items-center justify-between mb-4">
                            <h2 class="text-xl font-bold" style="color: var(--text-primary)">Zed Stream Validation</h2>
                            <button onclick="this.closest('.fixed').remove()" class="btn-icon min-h-[44px] min-w-[44px]">
                                <i class="fas fa-times text-xl"></i>
                            </button>
                        </div>
                        <div class="space-y-3">
                            <div class="p-3 rounded-lg ${result.valid ? 'bg-emerald-50 border border-emerald-200' : 'bg-red-50 border border-red-200'}" style="background: ${result.valid ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)'}; border-color: ${result.valid ? 'var(--border-success)' : 'var(--border-danger)'};">
                                <div class="flex items-center gap-2">
                                    <i class="fas ${result.valid ? 'fa-check-circle text-emerald-500' : 'fa-times-circle text-red-500'} text-lg"></i>
                                    <span class="font-semibold ${result.valid ? 'text-emerald-600' : 'text-red-600'}">${result.valid ? 'VALID for Zed Stream' : 'BLOCKED by Zed Stream'}</span>
                                </div>
                                <p class="text-sm mt-1" style="color: var(--text-secondary)">${result.reason === 'OK' ? 'This subscription grants full access to Zed Stream.' : 'Reason: ' + result.reason}</p>
                            </div>

                            ${result.valid ? `
                            <div class="grid grid-cols-2 gap-2">
                                <div class="info-box">
                                    <p class="info-box-label">Days Left</p>
                                    <p class="info-box-value ${result.daysLeft <= 3 ? 'text-amber-500' : ''}">${result.daysLeft}</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Premium Access</p>
                                    <p class="info-box-value">${result.hasPremiumAccess ? 'YES' : 'NO'}</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Device Slots</p>
                                    <p class="info-box-value">${result.deviceSlotsRemaining}</p>
                                </div>
                                <div class="info-box">
                                    <p class="info-box-label">Tier</p>
                                    <p class="info-box-value capitalize">${result.subscription.subTier}</p>
                                </div>
                            </div>
                            ` : ''}
                        </div>
                        <div class="modal-footer flex justify-end pt-4 mt-4">
                            <button onclick="this.closest('.fixed').remove()" class="btn btn-secondary min-h-[44px]">Close</button>
                        </div>
                    </div>
                `;
                modal.addEventListener('click', (e) => {
                    if (e.target === modal) modal.remove();
                });
                document.body.appendChild(modal);
            }

            validateAllForZed() {
                if (!this.manager) {
                    showToast('Please connect to API first', 'error');
                    return;
                }

                const resultsDiv = document.getElementById('zedValidationResults');
                const subs = this.manager.subscriptions;

                if (subs.length === 0) {
                    resultsDiv.innerHTML = '<p class="text-center text-sm" style="color: var(--text-muted)">No subscriptions to validate</p>';
                } else {
                    resultsDiv.innerHTML = subs.map(sub => {
                        const testEmail = sub.subEmail || 'test@example.com';
                        const result = this.validateForZed(sub, testEmail);
                        return `
                            <div class="flex items-center justify-between p-3 rounded-lg" style="background: ${result.valid ? 'var(--status-active-bg)' : 'var(--status-expired-bg)'}; border: 1px solid ${result.valid ? 'var(--border-success)' : 'var(--border-danger)'};">
                                <div class="flex items-center gap-2">
                                    <i class="fas ${result.valid ? 'fa-check-circle text-emerald-500' : 'fa-times-circle text-red-500'}"></i>
                                    <span class="text-sm font-medium" style="color: var(--text-primary)">${sub.serviceName}</span>
                                </div>
                                <span class="text-xs px-2 py-0.5 rounded-full ${result.valid ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}">${result.reason}</span>
                            </div>
                        `;
                    }).join('');
                }

                document.getElementById('zedValidationModal').classList.remove('hidden');
            }

            // ==================== CONFIGURATION ====================

            showZedConfigModal() {
                document.getElementById('zedConfigMasterId').value = this.zedConfig.masterPasteId;
                document.getElementById('zedConfigPollInterval').value = this.zedConfig.pollInterval;
                document.getElementById('zedConfigDefaultDevices').value = this.zedConfig.defaultDeviceLimit;
                document.getElementById('zedConfigEnforceExpiry').checked = this.zedConfig.enforceExpiry;
                document.getElementById('zedConfigEnforceDevices').checked = this.zedConfig.enforceDevices;
                document.getElementById('zedConfigEnforceTier').checked = this.zedConfig.enforceTier;
                document.getElementById('zedConfigModal').classList.remove('hidden');
            }

            saveZedConfig() {
                this.zedConfig.masterPasteId = document.getElementById('zedConfigMasterId').value.trim();
                this.zedConfig.pollInterval = parseInt(document.getElementById('zedConfigPollInterval').value) || 30;
                this.zedConfig.defaultDeviceLimit = parseInt(document.getElementById('zedConfigDefaultDevices').value) || 1;
                this.zedConfig.enforceExpiry = document.getElementById('zedConfigEnforceExpiry').checked;
                this.zedConfig.enforceDevices = document.getElementById('zedConfigEnforceDevices').checked;
                this.zedConfig.enforceTier = document.getElementById('zedConfigEnforceTier').checked;

                localStorage.setItem('zed_master_paste_id', this.zedConfig.masterPasteId);
                localStorage.setItem('zed_poll_interval', this.zedConfig.pollInterval);
                localStorage.setItem('zed_default_devices', this.zedConfig.defaultDeviceLimit);
                localStorage.setItem('zed_enforce_expiry', this.zedConfig.enforceExpiry);
                localStorage.setItem('zed_enforce_devices', this.zedConfig.enforceDevices);
                localStorage.setItem('zed_enforce_tier', this.zedConfig.enforceTier);

                document.getElementById('zedConfigModal').classList.add('hidden');
                showToast('Zed Stream configuration saved!', 'success');
            }
        }

        const zedApp = new ZedStreamApp();
        window.zedApp = zedApp;

        // Auto-initialize if Sub Manager is already connected
        if (window.app && window.app.manager) {
            zedApp.setSubscriptionManager(window.app.manager);
            zedApp.setPastefyClient(window.app.pastefy);
        }
