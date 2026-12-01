window.T = (() => {
  const q = s => typeof s === 'string' ? document.querySelector(s) : s;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ready = async (min = 600) => { await sleep(300); for (let i = 0; i < 200 && document.querySelector('#status').textContent !== 'Ready'; i++) await sleep(100); await sleep(min); };
  const byText = (txt, sel = 'button, summary, label, option, b, span, h2, h4, .stitle') => [...document.querySelectorAll(sel)].find(e => e.textContent.trim() === txt || e.textContent.trim().startsWith(txt));
  const el = s => (s && s.startsWith && s.startsWith('text:')) ? byText(s.slice(5)) : q(s);
  const click = async (s, wait = 400) => { const e = el(s); if (!e) throw new Error('no element ' + s); e.click(); await sleep(wait); };
  const setSel = async (s, v) => { const e = el(s); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); await ready(); };
  const demo = async file => { const e = q('select[data-act="demo"]'); e.value = file; e.dispatchEvent(new Event('change', { bubbles: true })); await ready(1200); };
  const unhl = () => document.querySelectorAll('.tut-hl').forEach(e => e.remove());
  // highlight boxes: [selector, label?] ; label shown in a numbered/orange tag
  // scroll only the side panel that holds e (never the page itself)
  const reveal = (e, block = 'nearest') => {
    const pan = e.closest('#wizard, .panel.right');
    if (pan) { const pr = pan.getBoundingClientRect(), r = e.getBoundingClientRect();
      if (block === 'center') pan.scrollTop += (r.top + r.height / 2) - (pr.top + pr.height / 2);
      else if (block === 'start') pan.scrollTop += r.top - pr.top - 12;
      else if (r.top < pr.top) pan.scrollTop += r.top - pr.top - 12;
      else if (r.bottom > pr.bottom) pan.scrollTop += r.bottom - pr.bottom + 12; }
    document.scrollingElement.scrollTop = 0; document.querySelector('main').scrollTop = 0;
  };
  const hl = (items, pad = 6) => {
    unhl();
    document.scrollingElement.scrollTop = 0;
    items.forEach(([s, label, pos], n) => {
      const e = el(s); if (!e) throw new Error('no element to highlight ' + s);
      reveal(e);
      const r = e.getBoundingClientRect();
      const d = document.createElement('div'); d.className = 'tut-hl';
      Object.assign(d.style, { position: 'fixed', left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + 2 * pad + 'px', height: r.height + 2 * pad + 'px',
        border: '4px solid #f97316', borderRadius: '10px', boxShadow: '0 0 0 4px rgba(249,115,22,.25)', zIndex: 99999, pointerEvents: 'none' });
      if (label) {
        const t = document.createElement('div'); t.textContent = label;
        const p = pos || (r.height > 250 ? 'inside' : r.top < 150 ? 'below' : 'above');
        const place = { inside: { top: '6px', left: '6px' }, below: { top: 'calc(100% + 6px)', left: '-4px' }, above: { bottom: 'calc(100% + 6px)', left: '-4px' },
          left: { top: '50%', right: 'calc(100% + 10px)', transform: 'translateY(-50%)' }, right: { top: '50%', left: 'calc(100% + 10px)', transform: 'translateY(-50%)' } }[p];
        Object.assign(t.style, { position: 'absolute', ...place, background: '#f97316', color: '#fff', font: '600 15px system-ui, sans-serif',
          padding: '4px 10px', borderRadius: '8px', whiteSpace: 'nowrap', boxShadow: '0 2px 6px rgba(0,0,0,.25)' });
        d.appendChild(t);
      }
      document.body.appendChild(d);
    });
  };
  const goto = async n => { const h = q(`[data-act="goto"][data-step="${n}"]`); if (h && !h.closest('.step').classList.contains('open')) { h.click(); await sleep(300); } };
  const ui = async m => {
    const sb = q('#section button[data-s="builder"]'); if (sb && !sb.classList.contains('on')) { sb.click(); await sleep(900); }
    const b = q(`#uiMode button[data-u="${m}"]`); if (b && !b.classList.contains('on')) { b.click(); await sleep(900); }
  };
  const top = () => { q('#wizard').scrollTop = 0; document.scrollingElement.scrollTop = 0; };
  return { q, sleep, ready, click, setSel, demo, hl, unhl, goto, byText, el, top, reveal, ui };
})();
'helpers ok';
