// Light, dark, or the same as the device. This runs before the first picture of the page, so nothing flashes.
// It is a file of its own because the security rules of the app do not allow scripts inside the page.
(function () {
  var root = document.documentElement, dark = matchMedia('(prefers-color-scheme: dark)'), saved = 'light';
  function paint() {
    var night = root.dataset.theme === 'dark' || (root.dataset.theme === 'auto' && dark.matches), meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = night ? '#000000' : '#f2f2f7';
  }
  try { saved = localStorage.getItem('theme') || 'light'; } catch (e) { /* private windows can refuse storage */ }
  root.dataset.theme = saved === 'dark' || saved === 'auto' ? saved : 'light';
  paint();
  dark.addEventListener('change', paint);
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
})();
