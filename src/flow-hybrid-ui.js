/* Normale AC/DC-Ansicht (#145). Die Bestands-CSS bleibt die Grundlage.
 * Alle Hauptleistungen und Richtungen stammen ausschließlich aus flowHybridView. */
WD.flowHybridUI = (() => {
  const { esc, T, PAL, rgb } = WD;
  const CSS = `
.hy .hy-stage{padding-bottom:164px}
.hy .hy-layout{grid-template-columns:minmax(0,1fr) minmax(150px,1fr) minmax(0,1fr);grid-template-areas:"pv hub grid" "pv2 hub bat";gap:24px clamp(86px,8vw,125px)}
.hy .hy-layout>.node{align-self:stretch}
.hy .hy-layout [data-slot="pv-top"]{grid-area:pv}
.hy .hy-layout [data-slot="pv-bottom"]{grid-area:pv2}
.hy .hy-layout [data-slot="grid-top"]{grid-area:grid}
.hy .hy-layout [data-slot="battery-bottom"]{grid-area:bat}
.hy .hy-layout>.hub-wrap{grid-area:hub;align-self:center;min-width:0}
.hy .hy-layout .val{min-width:0;flex-wrap:wrap;gap:3px}
.hy .hy-layout .num{min-width:0;overflow-wrap:anywhere}
.hy .hy-layout .unit{white-space:nowrap;margin-left:2px}
.hy .hy-layout .core .val{justify-content:center}
.hy .hy-layout .hub-lbl{letter-spacing:.08em;overflow-wrap:anywhere}
.hy .hy-ac-label{font-size:.72rem;color:rgb(var(--mut));text-align:center;margin:10px 0 0}
.hy .hy-line-label,.hy .hy-rail-label{fill:var(--txt);font-size:12px;font-weight:650;font-variant-numeric:tabular-nums;paint-order:stroke;stroke:var(--bg0);stroke-width:5px;stroke-linejoin:round;text-anchor:middle;dominant-baseline:middle}
.hy .hy-rail-label{fill:rgb(var(--mut));font-weight:500}
.hy .hy-rail{stroke:rgba(var(--mut),.6);stroke-width:2;fill:none;stroke-dasharray:3 3}
.hy .hy-boundary{stroke:rgb(var(--mut));stroke-width:1.5}
.hy .hy-arrow{fill:rgb(var(--c))}
.hy .link.known .track{stroke:rgba(var(--c),.45)}
.hy .link.unknown .track{stroke:rgba(var(--mut),.4);stroke-dasharray:3 5}
.hy .hy-measurements{margin-top:8px;color:var(--txt);border-top:1px solid var(--stroke);padding-top:10px;font-size:.8rem}
.hy .hy-measurements summary{cursor:pointer;color:rgb(var(--mut))}
.hy .hy-detail-row{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid var(--stroke)}
.hy .hy-detail-row b{font-variant-numeric:tabular-nums}
.hy .hy-detail-row button{font:inherit;background:var(--glass);color:var(--txt);border:1px solid var(--stroke);border-radius:8px;padding:4px 7px;cursor:pointer;overflow-wrap:anywhere;text-align:left}
.hy .hy-note{font-size:.76rem;line-height:1.4;color:rgb(var(--mut));margin-top:8px}
.hy .hy-error{padding:10px 0;line-height:1.5;overflow-wrap:anywhere}
.hy .hy-consumers,.hy .hy-groups{margin-top:18px}
.hy .hy-groups{grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr))}
.hy .hy-group-rows{margin-top:9px}
.hy .hy-group-rows .sr{display:flex;justify-content:space-between;gap:8px;font-size:.75rem;line-height:1.5;flex-wrap:wrap}
.hy .hy-group-rows .sr b{font-variant-numeric:tabular-nums}
.hy .hy-point{font-size:.72rem;color:rgb(var(--mut));line-height:1.35;margin-top:8px}
.hy .hy-approx{font-size:.7em;color:rgb(var(--mut))}
.hy .hy-consumers .val,.hy .hy-groups .val{flex-wrap:wrap}
.hy.narrow .hy-layout{grid-template-columns:minmax(0,1fr) minmax(0,1fr);grid-template-areas:"hub hub" "pv grid" "pv2 bat";gap:58px 34px}
.hy.narrow .hy-layout>.hub-wrap{min-height:180px}
.hy.narrow .hy-layout>.node{padding:11px 10px;border-radius:17px}
.hy.narrow .hy-layout .ico{width:26px;height:26px;margin-right:5px}
.hy.narrow .hy-layout .num{font-size:calc(1.35rem*var(--vs,1))}
.hy.narrow .hy-layout .core .num{font-size:calc(1.65rem*var(--vs,1)*var(--hs,1))}
.hy.narrow .hy-layout .tag{font-size:.58rem;padding:3px 6px;max-width:100%;overflow-wrap:anywhere}
.hy.narrow .hy-layout .n-top{font-size:.65rem;letter-spacing:0}
.hy.narrow .hy-line-label,.hy.narrow .hy-rail-label{font-size:11px}
`;

  const list = (v) => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.keys(v).sort((a,b) => a-b).map(k => v[k]) : [];
  const entity = (id) => typeof id === 'string' && /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/.test(id) ? id : '';
  const src = (card, id) => entity(id) && card._hass?.states?.[id] ? id : '';
  const good = (p) => p !== null && Number.isFinite(p);
  const numberOf = (state) => {
    const raw = state?.state;
    if (typeof raw !== 'number' && !(typeof raw === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim()))) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };
  const powerOf = (states, id) => {
    const s = entity(id) && states[id], v = numberOf(s);
    if (v === null || (s.attributes?.device_class && s.attributes.device_class !== 'power')) return null;
    const unit = String(s.attributes?.unit_of_measurement ?? 'W').trim().toLowerCase() || 'w';
    const factor = { w: 1, kw: 1000, mw: 1e6 }[unit];
    return Number.isFinite(factor * v) ? factor * v : null;
  };
  const reading = (valueW, approximate = false) => ({ valueW, displayW: valueW === null ? null : Math.abs(valueW),
    approximate, status: valueW === null ? 'unavailable' : approximate ? 'calculated' : 'measured' });
  const consumer = (states, x) => {
    let v = powerOf(states, x.entity);
    const asIds = (v) => Array.isArray(v) ? v : v ? [v] : [];
    const minus = asIds(x.minus), plus = asIds(x.plus);
    if (!good(v)) return reading(null);
    if (x.invert === true || String(x.invert).toLowerCase() === 'true') v = -v;
    for (const id of minus) { const p = powerOf(states, id); if (!good(p)) return reading(null); v -= p; }
    for (const id of plus) { const p = powerOf(states, id); if (!good(p)) return reading(null); v += p; }
    return reading(v >= 0 && good(v) ? v : null, minus.length + plus.length > 0);
  };
  const status = (p) => T(p.valueW === null ? 'hy.unavailable' : p.approximate ? 'hy.calculated' : 'hy.measured');
  const label = (card, p) => WD.flowHybridView.label(p, n => card._fW(n).trim());
  const pointName = (p) => p ? T('hy.point.'+p) : T('hy.unavailable');
  const tileName = (c, t) => t.key === 'grid' ? c.grid?.name || T('flow.grid') :
    t.key === 'battery' ? c.battery?.name || T('flow.battery') : c[t.key]?.name || T(t.coupling === 'dc' ? 'hy.dc-pv' : 'hy.ac-pv');
  const lineName = (l) => T(l.key.startsWith('ac-') ? 'hy.point.ac-pv-output' :
    'hy.line.' + l.key);
  const tileConf = (c, t) => c[t.key] || {};
  const tileColor = (p, t) => t.key === 'grid' ? (t.direction === 'export' ? p.exp : p.imp) :
    t.key === 'battery' ? (t.direction === 'charging' ? p.chg : t.direction === 'discharging' ? p.dis : p.bat) : p.pv;
  const lineColor = (pal, l) => l.key === 'grid' ? (l.forward === false ? pal.exp : pal.imp) :
    l.key === 'battery' ? (l.forward === false ? pal.dis : pal.chg) :
    l.key.startsWith('ac-') || l.key === 'mppt' ? pal.pv : pal.home;
  const tileIcon = (t) => t.key === 'grid' ? 'mdi:transmission-tower' : t.key === 'battery' ? 'mdi:home-battery-outline' : 'mdi:solar-power-variant';
  function value(card, root, p) {
    if (!root) return;
    const out = p.displayW === null ? ['—',''] : card._sw(p.displayW);
    card._set('.num', out[0], false, root);
    card._set('.unit', out[1], false, root);
    const approx = root.querySelector('.hy-approx');
    if (approx) approx.hidden = !p.approximate;
    // Rohwert für DOM-Tests und Statuswechsel, immer leer statt 0 bei fehlendem Wert.
    root.dataset.valueW = p.valueW === null ? '' : String(p.valueW);
    root.dataset.status = p.status;
  }
  function tap(card, el, id) {
    if (!el) return;
    const e = src(card, id);
    if (e) { el.dataset.hyE = e; if (el.tagName !== 'BUTTON') { el.tabIndex = 0; el.setAttribute('role','button'); } }
    else { delete el.dataset.hyE; el.removeAttribute('tabindex'); if (el.tagName !== 'BUTTON') el.removeAttribute('role'); }
  }
  const val = '<div class="val"><span class="hy-approx" hidden>≈</span><span class="num">—</span><span class="unit"></span></div>';
  function bind(card) {
    if (card._hyBound) return;
    card._hyBound = true;
    const act = (e) => {
      if (!card._hybrid || !e.target.closest) return;
      const nav = e.target.closest('[data-hy-nav]');
      if (nav) { WD.haNavigate(nav.dataset.hyNav); return; }
      const target = e.target.closest('[data-hy-e]');
      if (!target || !src(card, target.dataset.hyE)) return;
      card.dispatchEvent(new CustomEvent('hass-more-info', { detail: { entityId: target.dataset.hyE }, bubbles: true, composed: true }));
    };
    card.shadowRoot.addEventListener('click', act);
    card.shadowRoot.addEventListener('keydown', (e) => {
      if (card._hybrid && (e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-hy-e]:not(button)')) {
        e.preventDefault(); act(e);
      }
    });
  }
  function appearance(card) {
    const c = card._c, p = card._pal || PAL;
    const scale = (v) => {
      const n = parseFloat(String(v).replace(',','.'));
      return Number.isFinite(n) && n > 0 ? Math.min(4,Math.max(.5,n)) : 0;
    };
    const ts = scale(c.text_size), ls = scale(c.label_size) || ts, hs = scale(c.home_size);
    return { cls: [c.text_size === 'gross' ? 'ts-l' : c.text_size === 'sehr_gross' ? 'ts-xl' : '',
      c.animations === 'always' || c.animations === 'immer' ? 'anim-on' : card._animOff() ? 'anim-off' : '',
      card._vis === false ? 'ec-paused' : ''].filter(Boolean).join(' '),
      style: (ls ? '--ts:'+ls+';' : '') + (ts ? '--vs:'+ts+';' : '') + (hs ? '--hs:'+hs+';' : '') +
        '--pv:'+p.pv+';--imp:'+p.imp+';--exp:'+p.exp+';--bat:'+p.bat+';--home:'+p.home+';' };
  }
  function render(card, view, nativeCSS) {
    const c = card._c, p = card._pal || PAL, look = appearance(card);
    const title = '<header><div class="title"><span class="live"></span>'+esc(c.title || T('flow.title'))+'<span class="clock"></span></div>'+
      (c.nav_path ? '<button class="navbtn" type="button" data-hy-nav="'+esc(c.nav_path)+'">'+esc(c.nav_label || T('flow.next'))+'</button>' : '')+'</header>';
    let body;
    if (view.mode !== 'hybrid') {
      body = '<div class="hy-error" role="status">'+esc(T('hy.mode.'+view.mode))+
        (view.issues?.length && view.mode !== 'pending' ? '<div class="hy-note">'+esc(view.issues.join(', '))+'</div>' : '')+'</div>';
    } else {
      const tiles = view.tiles.map(t => {
        const co = tileConf(c,t), cls = t.slot === 'pv-top' ? 'pv' : t.slot === 'pv-bottom' ? 'pv2' : t.key === 'battery' ? 'bat' : 'grid';
        const soc = t.key === 'battery' && co.soc ? '<div class="socbox"><div class="soc"><div class="soc-fill"></div></div><div class="soc-row"><span>'+esc(T('flow.soc'))+'</span><b class="soc-txt">—</b></div></div>' : '';
        return '<div class="node '+cls+'" data-k="'+esc(t.key)+'" data-slot="'+esc(t.slot)+'" style="--c:'+tileColor(p,t)+'">'+
          '<div class="n-top"><span class="ico"><ha-icon icon="'+esc(co.icon || tileIcon(t))+'"></ha-icon></span><span class="lbl" title="'+esc(tileName(c,t))+'">'+esc(tileName(c,t))+'</span></div>'+
          val+'<div class="tag"></div><div class="hy-point"></div>'+soc+'</div>';
      }).join('');
      const svg = '<svg class="links hy-links" aria-label="'+esc(T('hy.connections'))+'">'+
        '<path class="hy-rail"/><line class="hy-boundary"/><text class="hy-rail-label hy-bus-text"></text><text class="hy-rail-label hy-wr-text"></text>'+
        view.lines.map(l=>'<g class="link" data-l="'+esc(l.key)+'"><title></title><path class="track"/><path class="flow"/><path class="hy-arrow"/><text class="hy-line-label"></text></g>').join('')+'</svg>';
      const hub = '<div class="hub-wrap"><div class="hub" data-k="home"><svg viewBox="0 0 120 120"><circle class="orbit" cx="60" cy="60" r="58.5"/><circle class="ring-bg" cx="60" cy="60" r="52"/></svg>'+
        '<div class="core"><span class="hico"><ha-icon icon="mdi:home-lightning-bolt-outline"></ha-icon></span>'+val+
        '<div class="hub-lbl">'+esc(c.home?.name || T('flow.home'))+'</div></div></div><span class="hy-ac-label">'+esc(T('hy.ac-bus'))+'</span></div>';
      const consumers = list(c.consumers).filter(x=>x?.entity);
      const groups = list(c.consumer_groups).filter(x=>x && (x.name || x.entity || list(x.items).length));
      card._hyConsumers = consumers; card._hyGroups = groups;
      const cMarkup = consumers.map((x,i)=>'<div class="cons" data-hy-c="'+i+'" style="--c:'+rgb(x.color,'167,139,250')+'"><span class="ico"><ha-icon icon="'+esc(x.icon || 'mdi:power-plug')+'"></ha-icon></span><div class="c-txt"><span class="lbl" title="'+esc(x.name || x.entity)+'">'+esc(x.name || x.entity)+'</span>'+val+'</div></div>').join('');
      const gMarkup = groups.map((x,i)=>'<div class="grp" data-hy-g="'+i+'" style="--c:'+rgb(x.color,'167,139,250')+'"><div class="g-hd"><span class="ico"><ha-icon icon="'+esc(x.icon || 'mdi:door')+'"></ha-icon></span><span class="lbl">'+esc(x.name || T('flow.cons_total'))+'</span></div>'+val+
        '<div class="its hy-group-rows">'+list(x.items).filter(y=>y?.entity).map((y,j)=>'<div class="sr" data-hy-i="'+j+'"><span>'+esc(y.name || y.entity)+'</span><b>—</b></div>').join('')+'</div></div>').join('');
      body = '<div class="stage hy-stage">'+svg+'<div class="layout hy-layout">'+tiles+hub+'</div></div>'+
        (cMarkup ? '<div class="consumers hy-consumers">'+cMarkup+'</div>' : '')+(gMarkup ? '<div class="groups hy-groups">'+gMarkup+'</div>' : '')+
        '<details class="hy-measurements"><summary>'+esc(T('hy.measurements'))+'</summary><div class="hy-detail-body"></div><div class="hy-note">'+esc(T('hy.no-mix'))+'</div></details>';
    }
    card.shadowRoot.innerHTML = '<style>'+nativeCSS+CSS+'</style><ha-card><div class="wrap hy '+look.cls+'" data-hybrid-mode="'+esc(view.mode)+'" style="'+look.style+'">'+title+body+'</div></ha-card>';
    card._hyMode = view.mode; card._hyLang = WD.state.lang;
    card._hyCSS = nativeCSS; card._hyDetails = null;
    bind(card); card._observe(); card._clock(); card._forceFit = true;
  }
  function detailMarkup(card, v) {
    const row = (name, p, id, sources=[]) => {
      const n = esc(name);
      const btn = (e, text) => src(card,e) ? '<button type="button" data-hy-e="'+esc(e)+'">'+esc(text)+'</button>' : esc(text);
      return '<div class="hy-detail-row"><span>'+ (id ? btn(id,name) : n) + (sources.length > 1 ? ' · '+sources.map(e=>btn(e,e)).join(' / ') : '')+
        '</span><b>'+esc(label(card,p))+' · '+esc(status(p))+'</b></div>';
    };
    let out = '';
    for (const t of v.tiles) for (const d of t.details) out += row(tileName(card._c,t)+' · '+pointName(d.point),d,d.entity,d.sources);
    out += row(T('flow.home'),v.home,v.home.entity);
    for (const l of v.lines) if (l.key.startsWith('inverter') && l.showValue) {
      const id = l.key === 'inverterAc' ? card._c.inverter.entity : card._c.inverter.dc_entity;
      out += row(lineName(l),l,id);
    }
    return out;
  }
  function update(card, nativeCSS, force = false) {
    if (!card._hybrid || !card._c) return;
    const width = card.getBoundingClientRect().width, h = card._hass || {states:{}};
    const states = h.states || {};
    const v = WD.flowHybridView.project(card._c, states, {width});
    card._hyView = v;
    if (force || card._hyMode !== v.mode || card._hyLang !== WD.state.lang || !card._$('.hy')) render(card,v,nativeCSS);
    if (v.mode !== 'hybrid') { card._schedLayout(); return; }
    const p = card._pal || PAL;
    for (const t of v.tiles) {
      const el = card._$('[data-k="'+t.key+'"]');
      if (!el) continue;
      value(card,el,t);
      el.dataset.point = t.point || '';
      el.dataset.direction = t.direction;
      el.classList.toggle('on',t.valueW !== null && t.valueW !== 0);
      el.style.setProperty('--c',tileColor(p,t));
      const tag = t.direction === 'unknown' ? T('hy.unavailable') : T('tag.'+t.direction);
      card._set('.tag',tag,false,el);
      card._set('.hy-point',t.point ? pointName(t.point) : T('hy.unavailable'),false,el);
      const co = tileConf(card._c,t);
      tap(card,el,t.key === 'battery' && co.tap === 'soc' ? co.soc : t.entity);
      if (t.key === 'battery') {
        const soc = numberOf(states[co.soc]), valid = good(soc) && soc >= 0 && soc <= 100;
        const fill = el.querySelector('.soc-fill');
        if (fill) fill.style.width = valid ? soc+'%' : '0%';
        card._set('.soc-txt',valid ? Math.round(soc)+' %' : '—',false,el);
        tap(card,el.querySelector('.socbox'),co.soc);
      }
    }
    const home = card._$('.hub');
    value(card,home,v.home); tap(card,home,v.home.entity);
    for (const l of v.lines) {
      const g = card._$('g[data-l="'+l.key+'"]'); if (!g) continue;
      g.dataset.valueW = l.valueW === null ? '' : String(l.valueW);
      g.dataset.status = l.status; g.dataset.direction = l.direction;
      g.dataset.forward = l.forward === null ? '' : String(l.forward);
      g.classList.toggle('known',l.valueW !== null);
      g.classList.toggle('unknown',l.valueW === null);
      g.classList.toggle('on',l.animate);
      g.classList.toggle('rev',l.forward === false);
      g.style.setProperty('--c',lineColor(p,l));
      const title = lineName(l)+(l.showValue ? ': '+label(card,l)+' · '+status(l) : '');
      card._set('title',title,false,g);
      card._set('.hy-line-label',l.showValue ? label(card,l) : '',false,g);
    }
    (card._hyConsumers || []).forEach((x,i) => {
      const el = card._$('[data-hy-c="'+i+'"]'), p = consumer(states,x);
      value(card,el,p); el.classList.toggle('on',good(p.valueW) && p.valueW>0); tap(card,el,x.tap_entity || x.entity);
    });
    (card._hyGroups || []).forEach((x,i) => {
      const el = card._$('[data-hy-g="'+i+'"]'), items = list(x.items).filter(y=>y?.entity), parts = items.map(y=>consumer(states,y));
      const sum = parts.length && parts.every(p=>good(p.valueW)) ? parts.reduce((a,p)=>a+p.valueW,0) : null;
      const own = powerOf(states,x.entity);
      const p = reading(x.entity ? good(own) && own>=0 ? own : null : good(sum) ? sum : null,!x.entity && good(sum));
      value(card,el,p); el.classList.toggle('on',good(p.valueW) && p.valueW>0); tap(card,el,x.entity);
      items.forEach((y,j)=>{const row=el.querySelector('[data-hy-i="'+j+'"]'); card._set('b',label(card,parts[j]),false,row); tap(card,row,y.entity);});
    });
    const details = detailMarkup(card,v);
    if (card._hyDetails !== details) { card._set('.hy-detail-body',details,true); card._hyDetails = details; }
    card._clock(); card._schedLayout();
  }
  function layout(card) {
    const wrap = card._$('.hy'), width = card.getBoundingClientRect().width;
    if (!wrap || !width) return;
    const expected = WD.flowHybridView.project(card._c,card._hass?.states || {},{width}).mode;
    if (expected !== card._hyMode) { update(card,card._hyCSS,true); return; }
    wrap.classList.toggle('wide',width>=900); wrap.classList.toggle('narrow',width<760);
    if (expected !== 'hybrid') return;
    const stage = card._$('.hy-stage'), svg = card._$('.hy-links'), hub = card._$('.hub'), grid = card._$('.hy-layout');
    if (!stage || !svg || !hub || !grid) return;
    const k = card._fit(), sr=stage.getBoundingClientRect();
    const box = el => { const r=el.getBoundingClientRect(); return { l:(r.left-sr.left)/k,r:(r.right-sr.left)/k,t:(r.top-sr.top)/k,b:(r.bottom-sr.top)/k,x:(r.left+r.width/2-sr.left)/k,y:(r.top+r.height/2-sr.top)/k }; };
    const H=box(hub), G=box(grid), cx=H.x, base=G.b, bus=base+134, conv=base+69, narrow=width<760;
    svg.setAttribute('viewBox','0 0 '+(sr.width/k)+' '+(sr.height/k));
    const nodes=Object.fromEntries(card._hyView.tiles.map(t=>[t.key,box(card._$('[data-k="'+t.key+'"]'))]));
    const dc=card._hyView.tiles.find(t=>t.coupling==='dc' && t.slot==='pv-bottom');
    const dcX=dc?nodes[dc.key].x:cx, batX=nodes.battery?.x ?? cx;
    const rail=svg.querySelector('.hy-rail'), mark=svg.querySelector('.hy-boundary');
    rail.setAttribute('d','M'+Math.min(cx,dcX,batX)+','+bus+' H'+Math.max(cx,dcX,batX));
    mark.setAttribute('x1',cx-8);mark.setAttribute('x2',cx+8);mark.setAttribute('y1',conv);mark.setAttribute('y2',conv);
    const pos=(el,x,y,t)=>{ el.setAttribute('x',x);el.setAttribute('y',y);if(t!==undefined && el.textContent!==t)el.textContent=t; };
    pos(svg.querySelector('.hy-bus-text'),cx,bus+19,T('hy.dc-bus'));
    pos(svg.querySelector('.hy-wr-text'),cx-50,conv,T('hy.converter'));
    const draw=(l,d,lx,ly)=>{
      const g=svg.querySelector('g[data-l="'+l.key+'"]'), path=g.querySelector('.track'), flow=g.querySelector('.flow'), arrow=g.querySelector('.hy-arrow');
      path.setAttribute('d',d);flow.setAttribute('d',d);pos(g.querySelector('.hy-line-label'),lx,ly);
      arrow.setAttribute('d','');
      if (l.active && l.forward!==null && d) {
        const len=path.getTotalLength();
        if (len>15) {
          const dist=len*(l.forward ? .72 : .28), a=path.getPointAtLength(Math.max(0,dist-1)), b=path.getPointAtLength(Math.min(len,dist+1)), q=path.getPointAtLength(dist);
          const angle=Math.atan2(b.y-a.y,b.x-a.x)+(l.forward?0:Math.PI), ux=Math.cos(angle),uy=Math.sin(angle);
          arrow.setAttribute('d','M'+(q.x+5*ux)+','+(q.y+5*uy)+' L'+(q.x-4*ux-4*uy)+','+(q.y-4*uy+4*ux)+' L'+(q.x-4*ux+4*uy)+','+(q.y-4*uy-4*ux)+' Z');
        }
      }
    };
    for(const l of card._hyView.lines) {
      if(l.key==='inverterAc') {
        // AC-Transfer endet an der AC-Verteilung, nicht an einer behaupteten Hauslast.
        draw(l,'M'+cx+','+(conv-4)+' V'+(H.b+25),cx+39,base+35);
      } else if(l.key==='inverterDc') {
        draw(l,'M'+cx+','+bus+' V'+(conv+4),cx+39,base+88);
      } else if(l.key==='mppt' && dc) {
        const n=nodes[dc.key]; draw(l,'M'+n.x+','+n.b+' V'+bus+' H'+cx,n.x,base+112);
      } else if(l.key==='battery' && nodes.battery) {
        const n=nodes.battery; draw(l,'M'+cx+','+bus+' H'+n.x+' V'+n.b,n.x,base+106);
      } else {
        const n=nodes[l.from];
        if(!n) continue;
        const left=n.x<cx;
        if(narrow) {
          const target=cx+(left?-1:1)*(H.r-H.l)*.25, top=n.t, arc=H.b-(H.b-H.t)*.07;
          // Zweite AC-PV liegt in der unteren Reihe; in der Mitte nach oben führen.
          if(l.key.startsWith('ac-') && card._hyView.tiles.find(t=>t.key===l.from)?.slot==='pv-bottom') {
            const x=cx-10;
            draw(l,'M'+n.r+','+n.y+' H'+x+' V'+(arc+10)+' L'+target+','+arc,n.x,top-12);
          } else draw(l,'M'+n.x+','+top+' C'+n.x+','+(top-28)+' '+target+','+(arc+28)+' '+target+','+arc,n.x,top-22);
        } else {
          const x=left?n.r:n.l, dx=left?1:-1, angle=Math.atan2(n.y-H.y,x-cx), R=(H.r-H.l)*.465;
          const tx=cx+Math.cos(angle)*R,ty=H.y+Math.sin(angle)*R;
          draw(l,'M'+x+','+n.y+' C'+(x+dx*25)+','+n.y+' '+(tx-dx*25)+','+ty+' '+tx+','+ty,(x+tx)/2,(n.y+ty)/2-12);
        }
      }
    }
  }
  return { update, layout };
})();
