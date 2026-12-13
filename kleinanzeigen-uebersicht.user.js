// ==UserScript==
// @name         Kleinanzeigen: Gesamtübersicht aller Anzeigen
// @namespace    https://github.com/Olivetti/public
// @version      1.0.1
// @description  Blättert durch alle Seiten von "Meine Anzeigen" und zeigt alle Anzeigen in einer Übersicht mit Suche, Filter "verlängerbar" und Sortierung nach Ablaufdatum.
// @match        https://www.kleinanzeigen.de/m-meine-anzeigen*
// @match        https://kleinanzeigen.de/m-meine-anzeigen*
// @downloadURL  https://raw.githubusercontent.com/Olivetti/public/master/kleinanzeigen-uebersicht.user.js
// @updateURL    https://raw.githubusercontent.com/Olivetti/public/master/kleinanzeigen-uebersicht.user.js
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  const PANEL_TOP = 130; // Abstand von oben in px (unter dem Verlängern-Fenster)
  const SKEY = 'ka_ov_state';
  const DKEY = 'ka_ov_data';

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const load = (k) => { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const save = (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const label = (e) => e.textContent.trim();
  const visible = (e) => e.getClientRects().length > 0;
  const isDisabled = (el) =>
    el.disabled || el.getAttribute('aria-disabled') === 'true' ||
    /disabled/i.test(el.className) || getComputedStyle(el).pointerEvents === 'none';

  // ---------- Anzeigen auf der aktuellen Seite finden ----------
  const countEdit = (el) =>
    [...el.querySelectorAll('a,button')].filter((x) => label(x) === 'Bearbeiten').length;

  const findCards = () => {
    const btns = [...document.querySelectorAll('a,button')].filter((b) => label(b) === 'Bearbeiten');
    const cards = btns.map((b) => {
      let el = b;
      while (el.parentElement && el.parentElement !== document.body && countEdit(el.parentElement) === 1) {
        el = el.parentElement;
      }
      return el;
    });
    return [...new Set(cards)];
  };

  const signature = (cards) =>
    cards.map((c) => c.querySelector('a[href*="/s-anzeige/"]')?.href || c.innerText.slice(0, 80)).join('|');

  const waitForCards = async () => {
    let last = -1;
    for (let i = 0; i < 40; i++) {
      const n = findCards().length;
      if (n > 0 && n === last) return findCards();
      last = n;
      await sleep(500);
    }
    return findCards();
  };

  const imgOf = async (card) => {
    const im = card.querySelector('img');
    if (!im) return '';
    const src = () => im.currentSrc || im.src || im.dataset.src || '';
    if (!src() || src().startsWith('data:')) { card.scrollIntoView({ block: 'center' }); await sleep(250); }
    const v = src();
    return v.startsWith('data:') ? '' : v;
  };

  const parseCard = async (card, page) => {
    const text = card.innerText || '';
    const link = [...card.querySelectorAll('a[href]')].find((a) => /\/s-anzeige\//.test(a.href));
    const heading = card.querySelector('h1,h2,h3,h4');
    const rawTitle = (
      (heading && heading.textContent.trim()) ||
      (link && link.textContent.trim()) ||
      text.split('\n').map((s) => s.trim()).find((s) => s.length > 3) || '(ohne Titel)'
    ).replace(/\s+/g, ' ');
    // Unsichtbare Präfixe für Screenreader ("Reserviert •", "Anzeige ") vom Titel trennen
    const reserved = /^Reserviert\b/i.test(rawTitle);
    const title = rawTitle
      .replace(/^Reserviert\s*[•·]?\s*/i, '')
      .replace(/^Anzeige\s+/, '') || rawTitle;
    const priceEl = [...card.querySelectorAll('*')].find(
      (e) => e.children.length === 0 &&
        /^\d[\d.]*(,\d{2})?\s*€(\s*VB)?$/.test(e.textContent.trim()) &&
        !/Tage|einmalig/.test(e.parentElement?.parentElement?.textContent || '')
    );
    return {
      title,
      reserved,
      href: link ? link.href : '',
      img: await imgOf(card),
      end: (text.match(/Endet am\s*([0-9.]+)/) || [])[1] || '',
      visitors: (text.match(/(\d[\d.]*)\s*Besucher/) || [])[1] || '',
      merk: (text.match(/(\d[\d.]*)\s*mal gemerkt/) || [])[1] || '',
      price: priceEl ? priceEl.textContent.trim() : '',
      due: [...card.querySelectorAll('button,a')].some((b) => label(b) === 'Verlängern' && !isDisabled(b)),
      page,
    };
  };

  const keyOf = (it) => it.href || it.title + '|' + it.end;

  // ---------- Blättern ----------
  const pageNumOf = (e) => { const m = label(e).match(/^Seite\s*(\d+)$/); return m ? +m[1] : null; };
  const pageBtns = () => [...document.querySelectorAll('button,a')].filter((e) => visible(e) && pageNumOf(e) !== null);
  const totalPages = () => Math.max(1, ...pageBtns().map(pageNumOf));

  const goToPage = (p) => {
    const btns = pageBtns();
    if (!btns.length) return null;
    const direct = btns.find((e) => pageNumOf(e) === p);
    if (direct) return direct;
    // Zahl hinter den "…": Pfeil rechts neben der Zahlenleiste nehmen
    const rects = btns.map((e) => e.getBoundingClientRect());
    const rightEdge = Math.max(...rects.map((r) => r.right));
    const top = rects[0].top;
    let bar = btns[0];
    for (let i = 0; i < 4 && bar.parentElement; i++) {
      bar = bar.parentElement;
      const arrows = [...bar.querySelectorAll('button,a')].filter((e) => {
        const r = e.getBoundingClientRect();
        return visible(e) && pageNumOf(e) === null && !isDisabled(e) &&
          r.left >= rightEdge - 1 && Math.abs(r.top - top) < 20;
      });
      if (arrows.length) return arrows[0];
    }
    return null;
  };

  // ---------- Bedienfeld ----------
  const panel = document.createElement('div');
  panel.style.cssText = `position:fixed;top:${PANEL_TOP}px;right:10px;z-index:99998;background:#222;color:#fff;padding:10px 14px;border-radius:8px;font:14px sans-serif;max-width:260px`;
  document.body.appendChild(panel);

  const render = (text, buttons = []) => {
    panel.innerHTML = '<div style="margin-bottom:6px"></div>';
    panel.firstChild.textContent = text;
    buttons.forEach(([lbl, fn]) => {
      const b = document.createElement('button');
      b.textContent = lbl;
      b.style.cssText = 'margin:2px 6px 2px 0;padding:4px 8px;cursor:pointer';
      b.onclick = fn;
      panel.appendChild(b);
    });
  };

  const idle = () => {
    const data = load(DKEY);
    const btns = [['Alle Anzeigen laden', start]];
    if (data) {
      const t = new Date(data.ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      btns.push([`Letzte Übersicht (${data.items.length}, ${t})`, showOverview]);
    }
    render('Gesamtübersicht aller Anzeigen', btns);
  };

  const start = () => {
    save(SKEY, { page: 1, total: null, items: [] });
    location.href = location.origin + '/m-meine-anzeigen.html';
  };
  const stop = () => { sessionStorage.removeItem(SKEY); location.reload(); };

  const abort = (msg, st) => {
    sessionStorage.removeItem(SKEY);
    const btns = [['Schließen', idle]];
    if (st && st.items.length) {
      save(DKEY, { ts: Date.now(), items: st.items });
      btns.unshift(['Teilergebnis anzeigen', showOverview]);
    }
    render('ABBRUCH: ' + msg, btns);
  };

  // ---------- Übersicht ----------
  const dateNum = (d) => {
    const m = (d || '').match(/(\d+)\.(\d+)\.(\d+)/);
    return m ? +m[3] * 10000 + +m[2] * 100 + +m[1] : 99999999;
  };

  function showOverview() {
    const data = load(DKEY);
    if (!data) return;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#161616;color:#eee;font:14px sans-serif;display:flex;flex-direction:column';
    const bar = document.createElement('div');
    bar.style.cssText = 'display:flex;gap:14px;align-items:center;padding:10px 14px;background:#222;flex-wrap:wrap';
    const count = document.createElement('b');
    const search = document.createElement('input');
    search.placeholder = 'Suchen …';
    search.style.cssText = 'padding:4px 8px;min-width:200px';
    const dueLbl = document.createElement('label');
    const due = document.createElement('input');
    due.type = 'checkbox';
    dueLbl.append(due, ' nur verlängerbare');
    const sort = document.createElement('select');
    [['page', 'Reihenfolge wie auf den Seiten'], ['end', 'Ende am (früheste zuerst)']].forEach(([v, t]) => {
      const o = document.createElement('option'); o.value = v; o.textContent = t; sort.appendChild(o);
    });
    const close = document.createElement('button');
    close.textContent = 'Schließen (Esc)';
    close.style.cssText = 'margin-left:auto;padding:4px 10px;cursor:pointer';
    const list = document.createElement('div');
    list.style.cssText = 'overflow:auto;flex:1;padding:6px 14px';
    bar.append(count, search, dueLbl, sort, close);
    ov.append(bar, list);
    document.body.appendChild(ov);

    const closeAll = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') closeAll(); };
    document.addEventListener('keydown', onKey);
    close.onclick = closeAll;

    const row = (it) => {
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;gap:12px;align-items:center;padding:6px 0;border-bottom:1px solid #333';
      const im = document.createElement('div');
      im.style.cssText = 'width:64px;height:64px;flex:none;background:#333 center/cover no-repeat';
      if (it.img) im.style.backgroundImage = `url("${it.img.replace(/"/g, '%22')}")`;
      const body = document.createElement('div');
      const a = document.createElement('a');
      a.textContent = it.title;
      if (it.href) { a.href = it.href; a.target = '_blank'; a.rel = 'noopener'; }
      a.style.cssText = 'color:#9be564;font-weight:bold;text-decoration:none';
      const meta = document.createElement('div');
      meta.style.cssText = 'color:#aaa;font-size:12px;margin-top:3px';
      meta.textContent = [
        `Seite ${it.page}`,
        it.end && `endet ${it.end}`,
        it.price,
        it.visitors && `${it.visitors} Besucher`,
        it.merk && `${it.merk}× gemerkt`,
      ].filter(Boolean).join(' · ');
      body.append(a, meta);
      r.append(im, body);
      if (it.reserved || it.due) {
        const badges = document.createElement('div');
        badges.style.cssText = 'margin-left:auto;display:flex;gap:6px;flex:none';
        const addBadge = (text, bg, fg) => {
          const b = document.createElement('span');
          b.textContent = text;
          b.style.cssText = `background:${bg};color:${fg};padding:2px 8px;border-radius:10px;font-size:12px`;
          badges.appendChild(b);
        };
        if (it.reserved) addBadge('reserviert', '#5a3d16', '#f5d9a0');
        if (it.due) addBadge('verlängerbar', '#2d5a16', '#c8f5a0');
        r.appendChild(badges);
      }
      return r;
    };

    const draw = () => {
      const q = search.value.trim().toLowerCase();
      let items = data.items.filter((it) => (!due.checked || it.due) && (!q || it.title.toLowerCase().includes(q)));
      if (sort.value === 'end') items = [...items].sort((a, b) => dateNum(a.end) - dateNum(b.end));
      count.textContent = `${items.length} von ${data.items.length} Anzeigen`;
      list.textContent = '';
      items.forEach((it) => list.appendChild(row(it)));
    };
    search.oninput = draw; due.onchange = draw; sort.onchange = draw;
    draw();
  }

  // ---------- Durchlauf ----------
  async function run() {
    const st = load(SKEY);
    render('Lese Seite ' + st.page + ' …', [['Abbrechen', stop]]);
    for (;;) {
      if (!load(SKEY)) return;
      const cards = await waitForCards();
      if (!cards.length) return abort('Keine Anzeigen auf der Seite gefunden.', st);
      const sig = signature(cards);

      const seen = new Set(st.items.map(keyOf));
      let added = 0;
      for (const c of cards) {
        const it = await parseCard(c, st.page);
        if (!seen.has(keyOf(it))) { seen.add(keyOf(it)); st.items.push(it); added++; }
      }
      if (!added) return abort(`Seite ${st.page} brachte keine neuen Anzeigen.`, st);
      if (st.total == null) st.total = totalPages();
      if (!save(SKEY, st)) return abort('Speicher voll.', st);
      render(`Seite ${st.page}/${st.total}: ${st.items.length} Anzeigen gelesen …`, [['Abbrechen', stop]]);

      if (st.page >= st.total) break;
      const target = goToPage(st.page + 1);
      if (!target) return abort(`Kein Button für Seite ${st.page + 1} gefunden.`, st);
      st.page++;
      save(SKEY, st);
      target.scrollIntoView({ block: 'center' });
      await sleep(rnd(400, 800));
      target.click();

      // Ohne Neuladen: warten, bis sich die Liste ändert. Bei Neuladen startet das Skript neu.
      let changed = false;
      for (let i = 0; i < 40; i++) {
        await sleep(300);
        const now = findCards();
        if (now.length && signature(now) !== sig) { changed = true; break; }
      }
      if (!changed) return abort(`Seite ${st.page} wurde nicht geladen.`, st);
      await sleep(rnd(600, 1000));
    }

    sessionStorage.removeItem(SKEY);
    save(DKEY, { ts: Date.now(), items: st.items });
    idle();
    showOverview();
  }

  if (load(SKEY)) run(); else idle();
})();
