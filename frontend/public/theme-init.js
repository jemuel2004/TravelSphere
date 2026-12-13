// Applies the saved theme (light or dark) before the first paint to avoid a flash of the wrong theme.
// Until someone picks one, the device's preference is used.
(function () {
  var root = document.documentElement;
  try {
    var stored = localStorage.getItem('travelsphere-theme');
    var mode =
      stored === 'light' || stored === 'dark'
        ? stored
        : window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    root.setAttribute('data-theme', mode);
    root.style.colorScheme = mode;
  } catch {
    root.setAttribute('data-theme', 'light');
  }
})();
