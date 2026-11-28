# Channel & Subscription Manager Dashboard

A single-page admin dashboard with three tabs: Channel Manager, Subscription Manager, and Zed Stream integration.

## File Structure

```
├── index.html                  # Markup, modals, and section layouts only
├── styles.css                  # Theme variables + all component styles
└── js/
    ├── theme-manager.js        # Firebase init + dark/light theme toggle
    ├── drag-drop-touch.js      # Mobile drag & drop polyfill (ES module)
    ├── channel-manager.js      # Channel CRUD, cloud sync, reorder, Coming Up Next
    ├── subscription-manager.js # Pastefy API client, subscriptions, devices, analytics
    ├── zed-stream.js           # Zed Stream TV Hub validation & sync layer
    └── hub-navigation.js       # Tab switching
```

## Notes

- **Script load order matters** — keep the `<script>` tags in `index.html` in their current order:
  `theme-manager` → `drag-drop-touch` → `channel-manager` → `subscription-manager` → `zed-stream` → `hub-navigation`.
  Later files reference globals created by earlier ones (`showToast`, `app`, `zedApp`).
- `drag-drop-touch.js` must stay `type="module"` (it imports from a CDN).
- The theme CSS used to be injected from JS; it now lives statically in `styles.css`.
- Tailwind and Firebase are loaded from CDNs in `<head>`; everything else is local.
