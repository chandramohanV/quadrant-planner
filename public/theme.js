// Applies this device's saved theme before the page paints, so it never flashes the other one.
try { const saved = localStorage.getItem("quadrant-theme"); if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved; } catch (e) {}
