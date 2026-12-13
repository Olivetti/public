// ==UserScript==
// @name         Kleinanzeigen: fällige Anzeigen kostenlos verlängern
// @namespace    https://github.com/Olivetti/public
// @version      1.0.0
// @description  Verlängert auf "Meine Anzeigen" alle fälligen Anzeigen seitenweise, ausschließlich mit der kostenlosen Option "Nur verlängern".
// @match        https://www.kleinanzeigen.de/m-meine-anzeigen*
// @match        https://kleinanzeigen.de/m-meine-anzeigen*
// @downloadURL  https://raw.githubusercontent.com/Olivetti/public/master/kleinanzeigen-verlaengern.user.js
// @updateURL    https://raw.githubusercontent.com/Olivetti/public/master/kleinanzeigen-verlaengern.user.js
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  const KEY = 'ka_auto_verlaengern';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);

  const getState = () => JSON.parse(sessionStorage.getItem(KEY) || 'null');
  const setState = (s) => sessionStorage.setItem(KEY, JSON.stringify(s));

  const isDisabled = (el) =>
    el.disabled || el.getAttribute('aria-disabled') === 'true' ||
    /disabled/i.test(el.className) || getComputedStyle(el).pointerEvents === 'none';

  const extendButtons = () =>
    [...document.querySelectorAll('button,a')]
      .filter((b) => b.textContent.trim() === 'Verlängern' && !isDisabled(b));

  // ---------- Seitenwechsel ----------
  const numOf = (e) => {
    const m = e.textContent.trim().match(/^Seite\s*(\d+)$/);
    return m ? m[1] : null;
  };
  const visible = (e) => e.offsetParent !== null;

  // höchste Seitenzahl der Seitenleiste (auf Seite 1 sichtbar)
  const pageTotal = () => {
    const nums = [...document.querySelectorAll('button,a')]
      .filter((e) => visible(e) && numOf(e) !== null)
      .map((e) => +numOf(e));
    return nums.length ? Math.max(...nums) : 1;
  };

  const nextPageLink = () => {
    const want = String((getState()?.page || 1) + 1);
    const numBtns = [...document.querySelectorAll('button,a')]
      .filter((e) => visible(e) && numOf(e) !== null);
    if (!numBtns.length) return null;

    // 1. Button mit der gewünschten Seitenzahl
    const direct = numBtns.find((e) => numOf(e) === want);
    if (direct) return direct;

    // 2. Fallback: Pfeil "weiter" in derselben Leiste
    const bar = numBtns[0].parentElement;
    const arrows = [...bar.querySelectorAll('button,a')]
      .filter((e) => visible(e) && numOf(e) === null && !isDisabled(e));
    const byLabel = arrows.find((e) =>
      /chste|weiter|next/i.test(e.textContent + (e.getAttribute('aria-label') || '')));
    return byLabel || arrows[arrows.length - 1] || null;
  };

  // ---------- Dialog "Wie möchtest du deine Anzeige verlängern?" ----------
  const findDialog = () => {
    const confirm = [...document.querySelectorAll('button')]
      .find((b) => b.textContent.trim() === 'Anzeige verlängern');
    if (!confirm) return null;
    let root = confirm;
    while (root.parentElement && !/Nur verlängern/.test(root.textContent)) root = root.parentElement;
    return /Nur verlängern/.test(root.textContent) ? { root, confirm } : null;
  };

  const closeDialog = (d) => {
    const x = d.root.querySelector('button[aria-label*="chlie"], button[aria-label*="lose"]');
    if (x) x.click();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  };

  // Wählt "Nur verlängern" und prüft, dass wirklich nur diese (kostenlose) Option markiert ist
  const selectFreeOption = (d) => {
    const radios = [...d.root.querySelectorAll('input[type="radio"]')];
    const labelOf = (r) => (r.closest('label') || r.parentElement).textContent;
    const free = radios.find((r) => /Nur verlängern/.test(labelOf(r)));
    if (!free) return false;
    (free.closest('label') || free).click();
    const checked = radios.filter((r) => r.checked);
    return checked.length === 1 && checked[0] === free && !/€/.test(labelOf(free).split('\n')[0]);
  };

  // ---------- Bedienfeld ----------
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;top:10px;right:10px;z-index:99999;background:#222;color:#fff;padding:10px 14px;border-radius:8px;font:14px sans-serif;max-width:260px';
  document.body.appendChild(panel);

  const render = (text, buttons = []) => {
    panel.innerHTML = '<div style="margin-bottom:6px"></div>';
    panel.firstChild.textContent = text;
    buttons.forEach(([label, fn]) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = 'margin-right:6px;padding:4px 8px;cursor:pointer';
      b.onclick = fn;
      panel.appendChild(b);
    });
  };

  const stop = () => { sessionStorage.removeItem(KEY); location.reload(); };
  const abort = (msg) => {
    sessionStorage.removeItem(KEY);
    render('ABBRUCH: ' + msg, [['Schließen', () => panel.remove()]]);
  };

  // ---------- Durchlauf ----------
  async function run() {
    const st = getState();
    await sleep(2500); // Seite fertig rendern lassen
    if (st.total == null) { st.total = pageTotal(); setState(st); }
    render(`Seite ${st.page}/${st.total}: ${extendButtons().length} zu verlängern (bisher ${st.done})`, [['Stopp', stop]]);

    const tried = new WeakSet();
    for (;;) {
      if (!getState()) return; // abgebrochen
      const btn = extendButtons().find((b) => !tried.has(b));
      if (!btn) break;
      tried.add(btn);

      btn.scrollIntoView({ block: 'center' });
      await sleep(rnd(600, 1200));
      btn.click();

      // auf den Dialog warten (max. ca. 6 s)
      let d = null;
      for (let i = 0; i < 20 && !(d = findDialog()); i++) await sleep(300);
      if (!d) { abort('Kein Dialog erschienen. Bitte prüfen.'); return; }

      await sleep(rnd(500, 900));
      if (!selectFreeOption(d)) {
        closeDialog(d);
        abort('Option "Nur verlängern" konnte nicht sicher gewählt werden. Nichts bestätigt.');
        return;
      }
      await sleep(rnd(500, 900));
      d.confirm.click();
      await sleep(rnd(2000, 3500));

      // Ist der Dialog noch offen, hat etwas nicht geklappt
      const still = findDialog();
      if (still) { closeDialog(still); abort('Dialog blieb nach Bestätigung offen. Bitte prüfen.'); return; }

      st.done++; setState(st);
      render(`Seite ${st.page}/${st.total}: verlängert … (gesamt ${st.done})`, [['Stopp', stop]]);
    }

    // weiter zur nächsten Seite, solange es eine gibt
    if (st.page < st.total) {
      const next = nextPageLink();
      if (!next) { abort(`Seitenwechsel auf Seite ${st.page + 1} nicht möglich.`); return; }
      st.page++; setState(st);
      next.click();
      await sleep(3500);
      if (getState()) run(); // ohne Neuladen weitermachen; bei Neuladen startet das Skript selbst neu
      return;
    }

    sessionStorage.removeItem(KEY);
    render(`Fertig: ${st.done} Anzeigen verlängert.`, [['Schließen', () => panel.remove()]]);
  }

  if (getState()) {
    run();
  } else {
    render('Fällige Anzeigen kostenlos verlängern?', [
      ['Auf Seite 1 starten', () => {
        setState({ page: 1, done: 0, total: null });
        location.href = location.origin + '/m-meine-anzeigen.html';
      }],
    ]);
  }
})();
