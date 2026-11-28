import { enableDragDropTouch } from 'https://cdn.jsdelivr.net/npm/@dragdroptouch/drag-drop-touch@latest/dist/drag-drop-touch.esm.min.js';

        // Detect touch devices (mobile/tablet)
        const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

        enableDragDropTouch(document, document, {
            allowDragScroll: true,
            dragScrollPercentage: 10,
            dragScrollSpeed: 10,
            // On touch devices, use press-hold mode so drag only starts after long press
            // On desktop (mouse), use normal mode with higher threshold
            isPressHoldMode: isTouchDevice,
            pressHoldDelayMS: 500,
            pressHoldMargin: 25,
            pressHoldThresholdPixels: 5,
            dragThresholdPixels: 20,
            dragImageOpacity: 0.7,
            forceListen: true
        });
