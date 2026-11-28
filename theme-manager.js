const firebaseConfig = {
            apiKey: "AIzaSyBsneacRpbQK5X1sakAhtWzpgWzawAnRBw",
            authDomain: "onstreamtv.firebaseapp.com",
            projectId: "onstreamtv",
            storageBucket: "onstreamtv.appspot.com",
            messagingSenderId: "440010537719",
            appId: "1:440010537719:web:8ab64d45df5b6958c1f1f2",
            measurementId: "G-ZDD761J2MQ"
        };
        firebase.initializeApp(firebaseConfig);
        firebase.analytics();
    
        class UnifiedThemeManager {
            constructor() {
                this.currentTheme = localStorage.getItem('zmw_hub_theme') || 'dark';
                this.init();
            }
            init() {
                this.applyTheme(this.currentTheme);
            }
            toggle() {
                const newTheme = this.currentTheme === 'dark' ? 'light' : 'dark';
                this.applyTheme(newTheme);
                localStorage.setItem('zmw_hub_theme', newTheme);
                this.currentTheme = newTheme;
            }
            applyTheme(theme) {
                document.documentElement.setAttribute('data-theme', theme);
                const metaTheme = document.querySelector('meta[name="theme-color"]');
                if (metaTheme) { metaTheme.content = theme === 'dark' ? '#0f172a' : '#4f46e5'; }
            }
        }
        const themeManager = new UnifiedThemeManager();
        window.themeManager = themeManager;
