/* Gemeinsames mobiles Menü für alle Website-Seiten. */
(function () {
  var btn = document.querySelector('[data-menu-toggle]');
  if (!btn) return;
  var header = btn.closest('header');
  if (!header) return;

  var panel = document.createElement('div');
  panel.id = 'mobile-menu';
  panel.className = 'hidden md:hidden border-t border-outline-variant/50 bg-surface px-5 pb-4 pt-2';

  var path = window.location.pathname.replace(/\/$/, '') || '/';
  function item(href, label, active) {
    var cls = 'px-3 py-3 rounded-lg font-label-md ' + (active
      ? 'bg-primary-container/10 text-primary'
      : 'text-on-surface-variant');
    return '<a class="' + cls + '" href="' + href + '"' + (active ? ' aria-current="page"' : '') + '>' + label + '</a>';
  }

  panel.innerHTML = '<nav class="flex flex-col" aria-label="Mobile Navigation">'
    + item('/', 'Startseite', path === '/')
    + item('/eltern', 'Für Eltern', path === '/eltern')
    + item('/kids', 'Für Kids', path === '/kids')
    + item('/download', 'Download', path === '/download')
    + item('/anleitung', 'Anleitung', path === '/anleitung')
    + '<a class="mt-2 px-3 py-3 rounded-lg bg-primary text-on-primary font-label-md text-center" href="https://buddy-base.de/dashboard/">Zum Eltern-Portal</a>'
    + '</nav>';

  header.appendChild(panel);

  btn.addEventListener('click', function () {
    var open = panel.classList.toggle('hidden') === false;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', open ? 'Menü schließen' : 'Menü öffnen');
  });
})();
