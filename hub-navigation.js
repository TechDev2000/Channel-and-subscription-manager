function switchTab(tab) {
            document.querySelectorAll('.hub-section').forEach(s => s.classList.remove('active'));
            document.querySelectorAll('.hub-nav-tab').forEach(t => t.classList.remove('active'));

            if (tab === 'channels') {
                document.getElementById('channelsSection').classList.add('active');
                document.getElementById('tab-channels').classList.add('active');
            } else if (tab === 'subscriptions') {
                document.getElementById('subscriptionsSection').classList.add('active');
                document.getElementById('tab-subscriptions').classList.add('active');
            } else {
                document.getElementById('zedstreamSection').classList.add('active');
                document.getElementById('tab-zedstream').classList.add('active');
                // Refresh Zed Stream UI when tab is opened
                if (window.zedApp) {
                    window.zedApp.updateZedUI();
                }
            }
            window.location.hash = tab;
        }

        if (window.location.hash === '#subscriptions') {
            setTimeout(() => switchTab('subscriptions'), 100);
        } else if (window.location.hash === '#zedstream') {
            setTimeout(() => switchTab('zedstream'), 100);
        }
