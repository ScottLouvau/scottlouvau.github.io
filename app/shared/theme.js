// Runs before the page is drawn, so it never flashes in the wrong colors.
try {
  document.documentElement.style.colorScheme = localStorage.getItem("pref-theme") ?? "";
} catch {}
