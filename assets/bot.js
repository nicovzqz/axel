/* Asistente de respuesta automática de Uniformes M (sigue la guía de Axel, guianico.docx).
   Presupuesto en el orden de la lista de Axel, igual que el bot de WhatsApp (server/src/whatsapp/flujo.js):
   colegio → nivel → prenda → tipo → calidad → talle → cantidad → nombre y teléfono → total, reserva, PDF y WhatsApp.
   Usa reglas fijas, no IA. Depende de app.js (LISTA, PROMOS, prices, etc.), que se carga antes. */
(() => {
  const INFO = {
    direccion: 'Almirante Brown 3091, Villa Ballester (entre Artigas y Agüer)',
    horarios: 'Lunes a viernes de 9:30 a 13:30 y de 15:30 a 19:30. Sábados de 10 a 14.',
    mapa: 'https://maps.app.goo.gl/UkL2oTv5u8oP5boS9'
  };
  /* "Seguinos en nuestro canal": por ahora Instagram. Cambiar por el link del canal de WhatsApp. */
  const CANAL = {nombre: 'Instagram', url: 'https://www.instagram.com/uniformescolegialesm/'};
  /* Límite de presupuestos: desde el 5º, atención personalizada. Se reinicia a las 72 horas. */
  const LIMITE = 4;
  const VENTANA_MS = 72 * 60 * 60 * 1000;
  const INTENTOS_KEY = 'um-bot-intentos';

  /* Preguntas del presupuesto, en orden. Las que tienen una sola respuesta posible no se hacen. */
  const ORDEN = ['colegio', 'nivel', 'prenda', 'tipo', 'calidad', 'talle'];
  const NIVELES = {rd: ['Primaria', 'Secundaria'], ijh: ['Primaria', 'Secundaria'], aguer: ['Primaria', 'Secundaria'],
    jn: ['Jardín'], jb: ['Jardín'], prof: ['Profesorado']};
  const NIVELES_COMUNES = ['Jardín', 'Primaria', 'Secundaria'];
  const EMOJI_NIVEL = {'Jardín': '🧸', Primaria: '✏️', Secundaria: '🎓', Profesorado: '🎓'};
  /* Las prendas se muestran en el orden de la lista de Axel. */
  const ORDEN_PRENDAS = ['Pantalón', 'Remera', 'Buzo', 'Campera', 'Short', 'Pollera pantalón', 'Pollera', 'Chomba', 'Pullover', 'Chaleco',
    'Campera de abrigo', 'Equipo de gimnasia', 'Pantalón de vestir', 'Bermuda', 'Calza', 'Delantal'];
  const lugar = (orden, x) => (orden.includes(x) ? orden.indexOf(x) : orden.length);

  const ALIAS = {
    cjh: ['colegio jose hernandez', 'col jh', 'cjh'], ijh: ['instituto jose hernandez', 'ijh'],
    prof: ['profesorado'], ib: ['instituto ballester'], sj: ['san joaquin', 'joaquin'], lm: ['merced'],
    isa: ['santa ana', 'isa'], rd: ['ruben dario', 'dario'], jn: ['nenelandya'],
    aguer: ['fernando aguer', 'colegio aguer', 'aguer'], jb: ['belen'], el: ['lamarca'], as: ['alfonsina', 'storni']
  };

  let open = false;
  let started = false;
  let ctx = {sel: {}, cart: []};          // nombre, telefono, cart, sesion y lo elegido en sel (colegio, nivel, prenda...)
  let history = [];      // pasos visitados, para "Volver"
  let expect = null;     // 'nombre' cuando se espera texto

  /* ---------- Interfaz ---------- */
  const root = document.createElement('div');
  root.className = 'bot';
  const ICON = {
    back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    send: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6"/></svg>',
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>',
    wa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z"/></svg>'
  };
  root.innerHTML = `
    <button class="bot-fab" type="button" aria-expanded="false" aria-controls="bot-panel">
      ${ICON.chat}<span>Pedí tu presupuesto</span>
    </button>
    <section class="bot-panel" id="bot-panel" role="dialog" aria-label="Chat de Uniformes M" hidden>
      <header class="bot-head">
        <button type="button" class="bot-icon" data-nav="back" aria-label="Volver" title="Volver">${ICON.back}</button>
        <div class="bot-id">
          <span class="bot-avatar" aria-hidden="true">M</span>
          <div><strong>Uniformes M</strong><small><i aria-hidden="true"></i>Responde al instante</small></div>
        </div>
        <button type="button" class="bot-icon" data-nav="home" aria-label="Volver al inicio" title="Inicio">${ICON.home}</button>
        <button type="button" class="bot-icon bot-close" aria-label="Cerrar chat" title="Cerrar">${ICON.close}</button>
      </header>
      <div class="bot-progress" hidden><span></span><small></small></div>
      <div class="bot-log" role="log" aria-live="polite"></div>
      <button type="button" class="bot-fold" aria-controls="bot-chips" aria-expanded="true" hidden><span></span><i aria-hidden="true">${ICON.down}</i></button>
      <div class="bot-chips" id="bot-chips"></div>
      <div class="bot-foot">
        <button type="button" class="bot-human" data-nav="human">${ICON.wa}Atención personalizada</button>
        <form class="bot-form">
          <input type="text" maxlength="60" placeholder="Escribí tu consulta…" aria-label="Tu mensaje" autocomplete="off">
          <button type="submit" aria-label="Enviar">${ICON.send}</button>
        </form>
      </div>
    </section>`;
  document.body.append(root);
  const fab = root.querySelector('.bot-fab');
  const panel = root.querySelector('.bot-panel');
  const log = root.querySelector('.bot-log');
  const chipsBox = root.querySelector('.bot-chips');
  const fold = root.querySelector('.bot-fold');
  const input = root.querySelector('input');
  const backBtn = root.querySelector('[data-nav="back"]');
  const progress = root.querySelector('.bot-progress');

  /* En escritorio el chat se acomoda debajo del menú y desde donde empieza la ilustración del buzo. */
  function ubicarPanel() {
    const header = document.querySelector('header');
    const arte = document.querySelector('.hero-art');
    const top = header ? Math.round(header.getBoundingClientRect().bottom) : 87;
    const izquierda = arte ? Math.round(arte.getBoundingClientRect().left) - 60 : innerWidth * 0.48;
    root.style.setProperty('--bot-top', Math.max(0, top) + 'px');
    root.style.setProperty('--bot-left', Math.max(0, Math.min(izquierda, innerWidth - 440)) + 'px');
  }
  addEventListener('resize', () => { if (open) ubicarPanel(); });

  function toggle(force) {
    open = force ?? !open;
    if (open) { ubicarPanel(); despertarAPI(); }
    panel.hidden = !open;
    fab.setAttribute('aria-expanded', String(open));
    root.classList.toggle('is-open', open);
    /* En el teléfono el chat ocupa la pantalla: la página de atrás no scrollea. */
    document.documentElement.classList.toggle('bot-lock', open);
    if (open && !started) { started = true; home(); }
    if (open) setTimeout(() => input.focus(), 50);
  }
  fab.onclick = () => toggle();
  root.querySelector('.bot-close').onclick = () => { toggle(false); fab.focus(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open) { toggle(false); fab.focus(); } });

  function add(cls, html) {
    const el = document.createElement('div');
    el.className = 'bot-msg ' + cls;
    el.innerHTML = html;
    log.append(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }
  /* chips: lista de [texto, acción]. */
  let chipActions = [];
  function say(html, chips = [], mode) {
    const typing = add('from-bot typing', '<span></span><span></span><span></span>');
    setChips([]);
    setTimeout(() => {
      typing.classList.remove('typing');
      typing.innerHTML = html;
      typing.classList.toggle('wide', /bot-table/.test(html));
      setChips(chips, mode);
      /* Una respuesta larga (el presupuesto) se muestra desde arriba, no desde el final. */
      log.scrollTop = typing.offsetHeight > log.clientHeight - 40 ? typing.offsetTop - 16 : log.scrollHeight;
    }, 420);
  }
  /* Opciones largas (colegios) van en lista; muchas cortas (talles) en grilla.
     "offer" es la oferta de prendas: botones grandes y destacados. */
  const PRINCIPAL = ['🧾 Ver mi presupuesto', '📝 Necesito presupuesto'];
  /* Emoji de cada tipo de prenda (mismo criterio que el bot de WhatsApp). */
  const EMOJI_PRENDA = [
    [/^pantal|^equipo|^jogger/, '👖'], [/^buzo|^campera|^pullover|^chaleco|^canguro/, '🧥'], [/^remera|^chomba|^musculosa|^camisa/, '👕'],
    [/^short|^bermuda|^calza/, '🩳'], [/^pollera|^vestido|^jumper/, '👗'], [/^media/, '🧦'], [/^mochila|^morral|^bolso/, '🎒'],
    [/^delantal|^guardapolvo/, '🥼'], [/^accesorio|^numero|^vinilo/, '🏷️']
  ];
  const emojiDe = tipo => {
    const t = String(tipo).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return (EMOJI_PRENDA.find(([re]) => re.test(t)) || [null, '🔹'])[1];
  };
  const EMOJI_LINEA = {Premium: '⭐', 'Clásica': '✔️'};
  const sinEmoji = label => label.replace(/^\p{Extended_Pictographic}\uFE0F?\s/u, '');
  /* Con el presupuesto a la vista, las opciones se bajan y se suben con la barra de la flecha.
     En teléfonos y pantallas bajas arrancan minimizadas, para que el presupuesto se lea entero. */
  function plegar(cerrado) {
    panel.classList.toggle('is-folded', cerrado);
    fold.setAttribute('aria-expanded', String(!cerrado));
    fold.querySelector('span').textContent = cerrado ? 'Reservar, PDF y más opciones' : 'Ocultar opciones';
  }
  fold.onclick = () => plegar(!panel.classList.contains('is-folded'));
  function setChips(list, mode) {
    const plegable = mode === 'plegable';
    if (plegable) mode = 'list';
    fold.hidden = !plegable;
    plegar(plegable && matchMedia('(max-width:800px),(max-height:900px)').matches);
    chipActions = list;
    chipsBox.innerHTML = list.map(([label], i) =>
      `<button type="button" data-i="${i}"${PRINCIPAL.includes(label) ? ' class="primary"' : ''}>${esc(label)}</button>`).join('');
    const largas = list.length > 4 && list.some(([label]) => sinEmoji(label).length > 24);
    chipsBox.className = 'bot-chips ' + (mode || (largas ? 'list' : list.length > 8 ? 'grid' : ''));
  }
  chipsBox.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const [label, action] = chipActions[+b.dataset.i];
    add('from-user', esc(label));
    action();
  });
  const NAV_LABEL = {back: 'Volver', home: 'Inicio', human: 'Atención personalizada'};
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-nav]');
    if (!b || b.disabled) return;
    add('from-user', esc(NAV_LABEL[b.dataset.nav]));
    ({back, home, human: () => go('persona')})[b.dataset.nav]();
  });
  root.querySelector('.bot-form').addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    add('from-user', esc(text));
    /* Si en vez del nombre escribe una pregunta, se responde la pregunta. */
    if (expect === 'nombre' && !esPregunta(text)) return setNombre(text);
    if (expect === 'telefono' && /\d/.test(text)) return setTelefono(text);
    freeText(text);
  });

  /* ---------- Navegación entre pasos ---------- */
  function go(step, arg) {
    /* Guarda lo elegido hasta acá, para que "Volver" lo deshaga. */
    history.push({step, arg, sel: {...ctx.sel}});
    run(step, arg);
  }
  function run(step, arg) {
    expect = null;
    input.placeholder = 'Escribí tu consulta…';
    input.inputMode = 'text';
    STEPS[step](arg);
    backBtn.disabled = history.length < 2;
    actualizarProgreso();
  }
  /* "Paso X de 6": uno por columna de la lista. */
  function actualizarProgreso() {
    const {step, arg} = history[history.length - 1] || {};
    const i = step === 'pregunta' ? ORDEN.indexOf(arg) : ['cantidad', 'nombre', 'telefono'].includes(step) ? ORDEN.length : -1;
    progress.hidden = i < 0;
    if (i >= 0) {
      progress.querySelector('span').style.setProperty('--p', `${Math.min(1, (i + 1) / ORDEN.length) * 100}%`);
      progress.querySelector('small').textContent = i < ORDEN.length ? `Paso ${i + 1} de ${ORDEN.length}` : 'Ya casi terminamos';
    }
  }
  function back() {
    history.pop();
    const prev = history[history.length - 1];
    if (!prev) return home();
    ctx.sel = {...prev.sel};
    run(prev.step, prev.arg);
  }
  function home() {
    history = [];
    ctx = nuevoPedido();
    go('menu');
  }
  /* Pasos automáticos: reemplazan al actual para que "Volver" no rebote. */
  function replace(step, arg) {
    history[history.length - 1] = {step, arg, sel: {...ctx.sel}};
    run(step, arg);
  }
  /* Próxima pregunta. Si hay una sola opción queda elegida sin preguntar. */
  function siguiente() {
    for (const paso of ORDEN) {
      if (ctx.sel[paso] !== undefined) continue;
      const ops = PREGUNTAS[paso].opciones();
      if (ops.length !== 1) return go('pregunta', paso);
      ctx.sel[paso] = ops[0].valor;
    }
    go('cantidad');
  }
  function elegir(paso, valor) {
    ctx.sel[paso] = valor;
    siguiente();
  }
  /* El total se muestra con nombre y teléfono; el presupuesto cuenta una sola vez. */
  function verTotal() {
    if (!ctx.nombre) return go('nombre');
    if (!ctx.telefono) return go('telefono');
    if (!ctx.contado) { sumarIntento(); ctx.contado = true; }
    go('resumen');
  }

  /* ---------- Base de datos de clientes (API en server/, PostgreSQL en Docker) ----------
     En local usa http://localhost:3000. Para el sitio publicado, definir window.UM_API_URL
     con la dirección HTTPS donde quede la API. Sin API, el chat funciona igual. */
  const API_URL = (window.UM_API_URL || (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:3000' : '')).replace(/\/$/, '');
  function registrar(etapa, extra = {}) {
    if (!API_URL || !ctx.telefono || !ctx.sesion) return;
    const datos = {
      sesion: ctx.sesion, etapa, nombre: ctx.nombre, telefono: ctx.telefono,
      colegio: ctx.sel.colegio ? SCHOOLS[ctx.sel.colegio] : null, nivel: ctx.sel.nivel || null,
      talle: ctx.cart.length ? [...new Set(ctx.cart.map(it => PRODUCTS[it.id].talles[it.ti].t))].join(', ').slice(0, 12) : null, origen: location.hostname, ...extra
    };
    fetch(API_URL + '/api/leads', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(datos), keepalive: true
    }).catch(() => { /* sin conexión con la API: el chat sigue */ });
  }
  function datosPresupuesto() {
    const t = cartTotals();
    return {
      presupuesto: ctx.cart.map(it => {
        const p = PRODUCTS[it.id];
        return {prenda: p.nombre, linea: p.linea || null, talle: p.talles[it.ti].t, cantidad: it.qty, precio_lista: p.talles[it.ti].p};
      }),
      total_lista: t.lista, total_efectivo: t.efectivo, total_3_pagos: t.tresPagos,
      total_6_pagos: Math.round(t.lista * (100 - SEIS_PAGOS.descuento) / 100)
    };
  }
  log.addEventListener('click', e => {
    if (e.target.closest('.bot-wa a')) registrar('whatsapp', {abrio_whatsapp: true, ...(ctx.cart && ctx.cart.length ? datosPresupuesto() : {})});
  });
  /* En el plan gratuito de Render la API se duerme: se la despierta apenas se abre el chat,
     así ya está lista cuando la persona deja su teléfono. */
  let despierta = false;
  function despertarAPI() {
    if (despierta || !API_URL) return;
    despierta = true;
    fetch(API_URL + '/api/salud').catch(() => { despierta = false; });
  }

  /* ---------- WhatsApp: siempre la salida principal ---------- */
  function waMessage(extra) {
    const partes = [];
    partes.push(ctx.nombre ? `Hola, soy ${ctx.nombre}.` : 'Hola.');
    const {colegio, nivel} = ctx.sel;
    if (colegio) partes.push(`Consulto por uniformes de ${SCHOOLS[colegio]}${nivel ? ', ' + nivel : ''}.`);
    if (extra) partes.push(extra);
    return partes.join(' ');
  }
  /* Un solo botón principal; el segundo número queda como alternativa discreta. */
  function waButtons(extra, label = 'Seguir por WhatsApp') {
    const text = encodeURIComponent(waMessage(extra));
    return `<div class="bot-wa">
      <a class="bot-wa-main" href="https://wa.me/${WHATSAPP[0]}?text=${text}" target="_blank" rel="noopener">${ICON.wa}${esc(label)}</a>
      <a class="bot-wa-alt" href="https://wa.me/${WHATSAPP[1]}?text=${text}" target="_blank" rel="noopener">u otro número: 11 2347-7515</a>
    </div>`;
  }

  /* ---------- Límite de presupuestos (en este navegador) ---------- */
  function intentos() {
    try {
      const now = Date.now();
      return JSON.parse(localStorage.getItem(INTENTOS_KEY) || '[]').filter(t => now - t < VENTANA_MS);
    } catch (e) { return []; }
  }
  function sumarIntento() {
    try { localStorage.setItem(INTENTOS_KEY, JSON.stringify([...intentos(), Date.now()])); } catch (e) { /* sin almacenamiento */ }
  }

  /* ---------- Datos ---------- */
  /* En pantalones y equipos (talles 44, L, XL...) el M es el 44. */
  const es44M = (t, ts) => t === '44' && ts.some(x => x.t === 'L');
  const talleTxt = t => t === 'Único' ? 'talle único' : 'talle ' + t;
  /* Talles de la prenda para el nivel elegido (cada talle puede decir sus niveles en "n").
     Conservan "ti", su posición en p.talles, que es lo que guarda el pedido. */
  function tallesDe(p) {
    const {nivel} = ctx.sel;
    return p.talles.map((t, ti) => ({...t, ti})).filter(t => !nivel || !t.n || t.n.includes(nivel));
  }
  /* Prendas que quedan según lo elegido (más lo que se agregue en "extra"). */
  function prendasDe(extra) {
    const s = {...ctx.sel, ...extra};
    return LISTA.productos.filter(p => p.colegios.includes(s.colegio) &&
      (!s.nivel || !p.niveles || !p.niveles.length || p.niveles.includes(s.nivel)) &&
      (s.prenda === undefined || p.grupo === s.prenda) && (s.tipo === undefined || p.tipo === s.tipo) &&
      (s.calidad === undefined || p.linea === s.calidad) && tallesDe(p).length);
  }
  function desde(prods) {
    const ps = prods.flatMap(p => tallesDe(p).map(t => t.p));
    const min = Math.min(...ps);
    return (ps.some(p => p !== min) ? 'desde ' : '') + pesos(min);
  }
  const unicos = campo => [...new Set(prendasDe().map(p => p[campo]))];
  const describir = p => (p.grupo === 'Accesorios' ? p.tipo : [p.grupo, p.tipo, p.linea].filter(Boolean).join(' · '));
  function cartTotals() {
    return totals(ctx.cart.map(({id, ti, qty}) => ({id, ti, qty})));
  }

  /* Cada opción: valor, texto del botón y "claves" para reconocer lo que se escribe. */
  const PREGUNTAS = {
    colegio: {
      texto: () => '🏫 ¿De qué <b>colegio</b> es el uniforme?',
      opciones: () => SCHOOL_ORDER.map(id => ({valor: id, texto: SCHOOLS[id]}))
    },
    nivel: {
      texto: () => '🎒 ¿A qué <b>nivel</b> va?',
      opciones: () => (NIVELES[ctx.sel.colegio] || NIVELES_COMUNES).map(n => ({valor: n, texto: `${EMOJI_NIVEL[n]} ${n}`, clave: n}))
    },
    prenda: {
      texto: () => (ctx.cart.length ? '➕ ¿Qué otra <b>prenda</b> sumamos?' : '👕 ¿Qué <b>prenda</b> necesitás?'), modo: 'offer',
      opciones: () => unicos('grupo').sort((a, b) => lugar(ORDEN_PRENDAS, a) - lugar(ORDEN_PRENDAS, b)).map(g => ({valor: g, texto: `${emojiDe(g)} ${g}`, clave: g}))
    },
    tipo: {
      texto: () => (ctx.sel.prenda === 'Accesorios' ? '🏷️ ¿Qué <b>accesorio</b>?' : `${emojiDe(ctx.sel.prenda)} ¿De qué <b>tipo</b>?`), modo: 'list',
      opciones: () => unicos('tipo').map(t => ({valor: t, texto: `${t || 'Común'} · ${desde(prendasDe({tipo: t}))}`, clave: t || 'Común'}))
    },
    calidad: {
      texto: () => '⭐ ¿Qué <b>calidad</b> preferís?<br><small>Premium: tela de calidad superior.<br>Clásica: más económica.</small>', modo: 'list',
      opciones: () => unicos('linea').sort((a, b) => lugar(['Premium', 'Clásica'], a) - lugar(['Premium', 'Clásica'], b)).map(l => (
        {valor: l, texto: `${EMOJI_LINEA[l] || '🔹'} ${l || 'Común'} · ${desde(prendasDe({calidad: l}))}`, clave: l || 'Común'}))
    },
    talle: {
      texto: () => '📏 ¿Qué <b>talle</b>?', modo: 'offer',
      opciones: () => {
        const ts = tallesDe(prendasDe()[0]);
        return ts.map(t => ({valor: t.ti, texto: `${t.t}${es44M(t.t, ts) ? ' (M)' : ''} · ${pesos(t.p)}`, clave: t.t, m44: es44M(t.t, ts)}));
      }
    }
  };
  /* Lo que ya eligió, arriba de cada pregunta. */
  function elegido() {
    const {colegio, nivel, prenda, tipo, calidad} = ctx.sel;
    const l = [];
    if (colegio) l.push([SCHOOLS[colegio], nivel]);
    if (prenda) l.push(prenda === 'Accesorios' && tipo ? [tipo] : [prenda, tipo, calidad]);
    return l.length ? `<small>${l.map(x => '✅ ' + esc(x.filter(Boolean).join(' · '))).join('<br>')}</small><br>` : '';
  }
  /* Reconoce lo escrito: el número de la opción o sus palabras; en el talle, el talle. */
  const limpio = t => normal(t).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function reconocer(text, paso) {
    const ops = PREGUNTAS[paso].opciones();
    const q = limpio(text);
    if (paso === 'talle') {
      const t = q.replace(/\b(el|la|talle|es|un)\b/g, ' ').replace(/\s+/g, '').replace(/^([234])xl$/, (_, n) => 'x'.repeat(+n) + 'l');
      return ops.find(o => limpio(o.clave) === t) || (t === 'm' ? ops.find(o => o.m44) : undefined);
    }
    const n = (q.match(/^(?:el |la |opcion |numero )*(\d{1,2})$/) || [])[1];
    if (n) return ops[n - 1];
    if (paso === 'colegio') { const id = findSchool(q); return ops.find(o => o.valor === id); }
    if (q.length < 3) return undefined;
    const unico = f => { const h = ops.filter(o => f(limpio(o.clave))); return h.length === 1 ? h[0] : undefined; };
    return unico(x => x === q) || unico(x => new RegExp(`\\b${x}(s|es)?\\b`).test(q)) || unico(x => x.includes(q));
  }

  /* ---------- Pasos ---------- */
  const STEPS = {
    menu() {
      say('👋 ¡Hola! Soy el asistente automático de <b>Uniformes M</b> 🎒<br>Te ayudo con 💲 precios, 📏 talles, 🏷️ promociones, 🕒 horarios y 📍 cómo llegar.<br><br>¿Qué necesitás? 👇', [
        ['📝 Necesito presupuesto', () => go('presupuesto')],
        ['🏫 Con qué colegios trabajamos', () => go('colegios')],
        ['🕒 Horario', () => go('horario')],
        ['📍 Cómo llegar', () => go('llegar')],
        ['🏷️ Promociones', () => go('promos')],
        ['📣 Seguinos en nuestro canal para promociones exclusivas', () => go('canal')]
      ]);
    },
    colegios() {
      say('🏫 Trabajamos con estas instituciones. Tocá la tuya 👇', SCHOOL_ORDER.map(id => [SCHOOLS[id], () => go('colegioElegido', id)]));
    },
    colegioElegido(id) {
      say(`✅ Hacemos los uniformes de <b>${esc(SCHOOLS[id])}</b>.<br>¿Armamos tu presupuesto? 📝`, [
        ['📝 Necesito presupuesto', () => go('presupuesto', {colegio: id})]
      ]);
    },
    /* Solo decide a dónde ir: se reemplaza a sí mismo para que "Volver" no rebote acá. */
    presupuesto(arg = {}) {
      ctx = nuevoPedido(arg.colegio);
      if (intentos().length >= LIMITE) return replace('limite');
      history.pop();
      siguiente();
    },
    pregunta(paso) {
      const P = PREGUNTAS[paso];
      const chips = P.opciones().map(o => [o.texto, () => elegir(paso, o.valor)]);
      if (paso === 'talle') chips.push(['🤷 No sé el talle', () => go('noSe')]);
      /* Con prendas ya cargadas, "Ver mi presupuesto" va primero para que siempre se vea. */
      if (paso === 'prenda' && ctx.cart.length) chips.unshift(['🧾 Ver mi presupuesto', verTotal]);
      say(elegido() + P.texto(), chips, P.modo);
    },
    noSe() {
      const ps = tallesDe(prendasDe()[0]).map(t => t.p);
      const [min, max] = [Math.min(...ps), Math.max(...ps)];
      say(`🙂 No hay problema. ${min === max ? `Cuesta <b>${pesos(min)}</b> en todos los talles.` : `Según el talle, cuesta entre <b>${pesos(min)}</b> y <b>${pesos(max)}</b>.`}<br><br>
        👕 <b>Un truco:</b> fijate el talle en la etiqueta de una prenda que le quede bien.`, [
        ['📏 Ver los talles', () => go('pregunta', 'talle')],
        ['➕ Agregar otra prenda', otraPrenda],
        ['🙋 Que me ayude una persona', () => go('persona')]
      ]);
    },
    cantidad() {
      const p = prendasDe()[0];
      const t = p.talles[ctx.sel.talle];
      say(`${elegido()}📏 ${esc(talleTxt(t.t))} · 💲 <b>${pesos(t.p)}</b> de lista<br><br>🔢 ¿Qué <b>cantidad</b> necesitás?`,
        [1, 2, 3, 4, 5].map(n => [String(n), () => agregar(p.id, ctx.sel.talle, n)]));
    },
    nombre() {
      expect = 'nombre';
      input.placeholder = 'Tu nombre';
      say('😊 ¡Genial! Para mostrarte el total, ¿cómo te llamás?');
      setTimeout(() => input.focus(), 450);
    },
    telefono() {
      expect = 'telefono';
      input.placeholder = 'Ej.: 11 2345-6789';
      input.inputMode = 'tel';
      say(`🙌 Gracias, ${esc(ctx.nombre.split(' ')[0])}. ¿Cuál es tu número de teléfono? 📱<br><small>🔒 Lo usamos solo para contactarte por tu presupuesto.</small>`);
      setTimeout(() => input.focus(), 450);
    },
    agregado({id, ti, qty}) {
      const p = PRODUCTS[id];
      const n = ctx.cart.reduce((a, it) => a + it.qty, 0);
      say(`✅ ¡Listo! Agregué <b>${qty} × ${esc(describir(p))}</b> (${esc(talleTxt(p.talles[ti].t))}).<br>🛒 Llevás ${n} ${n === 1 ? 'prenda' : 'prendas'}.`, [
        ['🧾 Ver mi presupuesto', verTotal],
        ['➕ Agregar otra prenda', otraPrenda]
      ]);
    },
    resumen() {
      if (!ctx.cart.length) { history.pop(); return otraPrenda(); }
      registrar('presupuesto', datosPresupuesto());
      const t = cartTotals();
      const seis = Math.round(t.lista * (100 - SEIS_PAGOS.descuento) / 100);
      const filas = ctx.cart.map(it => {
        const p = PRODUCTS[it.id];
        const tl = p.talles[it.ti];
        return `<tr><th scope="row">${emojiDe(p.grupo)} ${it.qty} × ${esc(describir(p))}<small>${esc(talleTxt(tl.t))}</small></th><td>${pesos(tl.p * it.qty)}</td></tr>`;
      }).join('');
      const vence = ctx.cart.map(it => activePromo(PRODUCTS[it.id].promo)).map(p => p && p.vence).filter(Boolean).sort().map(shortDate);
      say(`<div class="bot-card"><strong>🧾 Tu presupuesto</strong><small>🏫 ${esc(SCHOOLS[ctx.sel.colegio])}${ctx.sel.nivel ? ' · ' + esc(ctx.sel.nivel) : ''}</small>
        <table class="bot-table ticket"><tbody>${filas}</tbody><tfoot>
          <tr><th scope="row">Precio de lista</th><td>${pesos(t.lista)}</td></tr>
          <tr class="total"><th scope="row">💵 Efectivo o transferencia${t.lista > t.efectivo ? `<small>🎉 Ahorrás ${pesos(t.lista - t.efectivo)}</small>` : ''}</th><td>${pesos(t.efectivo)}</td></tr>
          <tr><th scope="row">💳 En 3 pagos<small>3 pagos de ${pesos(t.tresPagos / 3)}</small></th><td>${pesos(t.tresPagos)}</td></tr>
          <tr><th scope="row">💳 En 6 pagos<small>6 pagos de ${pesos(seis / 6)}</small></th><td>${pesos(seis)}</td></tr>
        </tfoot></table>
        <small>${vence.length ? `⏳ Promoción válida hasta el ${vence[0]}. ` : ''}💳 ${COMERCIAL.TRES_PAGOS.texto}<br>📦 Confirmamos stock al reservar.</small></div>` +
        waButtons(detalleParaWhatsApp(t), 'Enviar presupuesto por WhatsApp'), [
        ['📦 Reserva', () => go('reserva')],
        ['📄 Descargar presupuesto en PDF', descargarPDF],
        ['➕ Agregar otra prenda', otraPrenda],
        ['➖ Quitar una prenda', () => go('quitar')],
        ['🔄 Quiero otro presupuesto', otroPresupuesto]
      ], 'plegable');
    },
    quitar() {
      say('➖ ¿Cuál quitamos?', ctx.cart.map((it, i) => {
        const p = PRODUCTS[it.id];
        return [`${it.qty} × ${describir(p)} (${talleTxt(p.talles[it.ti].t)})`, () => { ctx.cart.splice(i, 1); go('resumen'); }];
      }));
    },

    /* ----- Reserva ----- */
    reserva() {
      say('📦 ¿Cómo preferís recibirlo?', [
        ['🏬 Reservo y retiro en el local', () => go('reservaFin', 'retiro')],
        ['🚚 Reservo y me lo mandan (solo efectivo o transferencia)', () => go('reservaFin', 'envio')]
      ]);
    },
    reservaFin(modo) {
      const detalle = ctx.cart && ctx.cart.length ? ' ' + detalleParaWhatsApp(cartTotals()) : '';
      registrar('reserva', {reserva: modo === 'retiro' ? 'Retira en el local' : 'Envío (efectivo o transferencia)',
        ...(ctx.cart && ctx.cart.length ? datosPresupuesto() : {})});
      const texto = modo === 'retiro'
        ? `<div class="bot-card"><strong>🏬 Reservá y retirá</strong><small>📍 Te esperamos en ${INFO.direccion}.<br>🕒 ${INFO.horarios}</small></div>`
        : '<div class="bot-card"><strong>🚚 Reservá y te lo mandamos</strong><small>💵 Con envío, el pago es solo en efectivo o por transferencia. Coordinamos el envío por WhatsApp.</small></div>';
      const pedido = modo === 'retiro' ? 'Quiero reservar y retirar en el local.' : 'Quiero reservar y que me lo envíen (pago en efectivo o transferencia).';
      say(texto + waButtons(pedido + detalle, 'Reservar por WhatsApp'), [
        ['🕒 Horario', () => go('horario')],
        ['📍 Cómo llegar', () => go('llegar')]
      ]);
    },

    /* ----- Información ----- */
    horario() {
      say(`<div class="bot-card"><strong>🕒 Horario de atención</strong><small>${INFO.horarios.split(/\.\s*/).filter(Boolean).map(l => '📅 ' + l).join('<br>')}</small></div>`, [['📍 Cómo llegar', () => go('llegar')]]);
    },
    llegar() {
      say(`<div class="bot-card"><strong>📍 Cómo llegar</strong><small>🏬 ${INFO.direccion}</small><a href="${INFO.mapa}" target="_blank" rel="noopener">🗺️ Ver en Google Maps ↗</a></div>`, [['🕒 Horario', () => go('horario')]]);
    },
    promos() {
      const live = PROMO_ORDER.filter(g => activePromo(g)).map(g => PROMOS[g]);
      const promoTxt = live.length
        ? '<div class="bot-card"><strong>🏷️ Promociones vigentes</strong><table class="bot-table promo"><thead><tr><th></th><th scope="col">Efectivo</th><th scope="col">3 pagos</th><th scope="col">6 pagos</th></tr></thead><tbody>' +
          live.map(p => `<tr><th scope="row">${esc(p.nombre)}${p.vence ? `<small>⏳ Hasta el ${shortDate(p.vence)}</small>` : ''}</th><td>${p.efectivo}%</td><td>${p.tresPagos}%</td><td>${SEIS_PAGOS.descuento}%</td></tr>`).join('') +
          `</tbody></table><small>Efectivo incluye transferencia. Efectivo y 6 pagos: todos los días.<br>${COMERCIAL.TRES_PAGOS.texto}</small></div>`
        : `<div class="bot-card"><strong>💵 Descuento por pago</strong><small>🎉 <b>${SIN_PROMO.efectivo}% off</b> pagando en efectivo o transferencia.</small></div>`;
      say(promoTxt, [['📝 Necesito presupuesto', () => go('presupuesto')]]);
    },
    canal() {
      say(`<div class="bot-card"><strong>📣 Promociones exclusivas</strong><small>Seguinos en ${CANAL.nombre} y enterate antes que nadie 👇</small><a href="${CANAL.url}" target="_blank" rel="noopener">Ir a ${CANAL.nombre} ↗</a></div>`, []);
    },
    persona() {
      say('🙋 Te atiende una persona del local. Escribile con tu consulta ya armada 👇' + waButtons('Quiero atención personalizada.', 'Escribir por WhatsApp'), []);
    },
    limite() {
      say('🙌 Ya armaste 4 presupuestos. Para seguir, te ayudamos a elegir en persona 👇' +
        waButtons('Necesito ayuda para elegir las prendas.', 'Seguir por WhatsApp'), []);
    },
    respuesta(html) {
      say(html, [['📝 Necesito presupuesto', () => go('presupuesto')]]);
    }
  };

  /* "Quiero otro presupuesto": vuelve a elegir colegio (se mantiene el nombre). */
  function otroPresupuesto() {
    go('presupuesto');
  }
  /* Otra prenda del mismo colegio y nivel. */
  function otraPrenda() {
    ctx.sel = {colegio: ctx.sel.colegio, nivel: ctx.sel.nivel};
    siguiente();
  }
  function agregar(id, ti, qty) {
    const found = ctx.cart.find(it => it.id === id && it.ti === ti);
    if (found) found.qty += qty;
    else ctx.cart.push({id, ti, qty});
    ctx.sel = {colegio: ctx.sel.colegio, nivel: ctx.sel.nivel};
    history = [{step: 'menu', sel: {}}, {step: 'pregunta', arg: 'prenda', sel: {...ctx.sel}}];
    go('agregado', {id, ti, qty});
  }
  function detalleParaWhatsApp(t) {
    const lineas = ctx.cart.map(it => {
      const p = PRODUCTS[it.id];
      return `- ${it.qty} x ${describir(p)}, ${talleTxt(p.talles[it.ti].t)}`;
    }).join('\n');
    return `Mi presupuesto:\n${lineas}\nEfectivo o transferencia: ${pesos(t.efectivo)}. En 3 pagos: ${pesos(t.tresPagos)}.`;
  }
  /* Reutiliza el PDF tipo factura de pdf.js con los datos del chat. */
  async function descargarPDF() {
    state.school = ctx.sel.colegio;
    state.items = ctx.cart.map(({id, ti, qty}) => ({id, ti, qty}));
    state.nombre = ctx.nombre;
    state.detalle = ctx.sel.nivel || '';
    try {
      const {doc, filename} = await buildBudgetPDF();
      doc.save(filename);
      registrar('pdf', {descargo_pdf: true, ...datosPresupuesto()});
      say('📄 ¡Listo! Se descargó tu presupuesto en PDF. ¿Lo reservamos? 📦', [
        ['📦 Reserva', () => go('reserva')],
        ['🧾 Ver mi presupuesto', () => go('resumen')]
      ]);
    } catch (e) {
      say('😕 No pudimos generar el PDF. Revisá tu conexión, o te lo mandamos por WhatsApp.' + waButtons(detalleParaWhatsApp(cartTotals())), [
        ['🧾 Ver mi presupuesto', () => go('resumen')]
      ]);
    }
  }
  /* Cada presupuesto es un pedido nuevo; nombre y teléfono se conservan. */
  function nuevoPedido(colegio) {
    return {nombre: ctx.nombre, telefono: ctx.telefono, sel: colegio ? {colegio} : {}, cart: [], sesion: nuevaSesion()};
  }
  function nuevaSesion() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  }
  /* Teléfono argentino: de 8 a 13 dígitos (con o sin 54, 9 y código de área). */
  function setTelefono(text) {
    const digitos = text.replace(/\D/g, '');
    if (digitos.length < 8 || digitos.length > 13) {
      say('🤔 Ese número no parece completo. Escribilo con código de área, por ejemplo 11 2345-6789.');
      setTimeout(() => { expect = 'telefono'; }, 0);
      return;
    }
    ctx.telefono = digitos;
    input.inputMode = 'text';
    registrar('contacto');
    verTotal();
  }
  function setNombre(text) {
    if (text.length < 2) { say('😊 ¿Me decís tu nombre?'); setTimeout(() => { expect = 'nombre'; }, 0); return; }
    /* "juan pérez" → "Juan Pérez" */
    ctx.nombre = text.replace(/\s+/g, ' ').slice(0, 60).toLowerCase().replace(/(^|\s)\p{L}/gu, c => c.toUpperCase());
    verTotal();
  }

  /* ---------- Texto libre: respuestas cortas y siempre con salida a WhatsApp ---------- */
  const has = (q, ...words) => words.some(w => new RegExp('\\b' + w).test(q));
  function findSchool(q) {
    const exact = SCHOOL_ORDER.find(id => q.includes(normal(SCHOOLS[id])) && id !== 'ijh');
    if (exact) return exact;
    const hits = Object.entries(ALIAS).filter(([, al]) => al.some(a => new RegExp('\\b' + a + '\\b').test(q))).map(([id]) => id);
    return hits.length === 1 ? hits[0] : '';
  }
  const PALABRAS_CONSULTA = ['horario', 'abren', 'direccion', 'donde', 'whatsapp', 'telefono', 'persona', 'promo', 'descuento',
    'pago', 'cuota', 'tarjeta', 'envio', 'reserva', 'precio', 'cuanto', 'presupuesto', 'talle', 'colegios'];
  function esPregunta(text) {
    const q = normal(text);
    return text.includes('?') || q.split(' ').length > 4 || has(q, ...PALABRAS_CONSULTA);
  }
  /* Contestar escribiendo en vez de tocar el botón. Devuelve true si lo entendió. */
  function respuestaEscrita(text) {
    const {step, arg} = history[history.length - 1] || {};
    const q = limpio(text);
    if (step === 'pregunta') {
      if (arg === 'talle' && /^no (lo |la )?(se|tengo idea)\b/.test(q)) { go('noSe'); return true; }
      const o = reconocer(text, arg);
      if (o) { elegir(arg, o.valor); return true; }
    }
    if (step === 'cantidad' && /^\d{1,2}$/.test(q) && +q >= 1 && +q <= 50) { agregar(prendasDe()[0].id, ctx.sel.talle, +q); return true; }
    if (step === 'agregado' && /^(si|otra)\b/.test(q)) { otraPrenda(); return true; }
    if (step === 'agregado' && /^(no|nada|total)\b/.test(q)) { verTotal(); return true; }
    return false;
  }
  function freeText(text) {
    if (respuestaEscrita(text)) return;
    const q = normal(text);
    if (has(q, 'colegios', 'instituciones', 'trabajan con')) return go('colegios');
    if (has(q, 'horario', 'abren', 'abierto', 'cierran', 'atienden')) return go('horario');
    if (has(q, 'direccion', 'donde', 'ubicacion', 'como llego', 'llegar', 'local', 'mapa')) return go('llegar');
    if (has(q, 'persona', 'humano', 'asesor', 'vendedor', 'whatsapp', 'telefono', 'llamar', 'contacto')) return go('persona');
    if (has(q, 'promo', 'descuento', 'oferta', 'pago', 'pagar', 'cuota', 'tarjeta', 'transferencia', 'efectivo')) return go('promos');
    if (has(q, 'envio', 'envian', 'interior', 'reserva', 'reservar', 'apartar', 'retiro')) return go('reserva');
    if (has(q, 'canal', 'instagram', 'novedades')) return go('canal');
    const colegio = findSchool(q);
    if (colegio || has(q, 'presupuesto', 'precio', 'cuanto', 'sale', 'cuesta', 'valor', 'talle', 'uniforme', 'pantalon', 'buzo', 'campera', 'remera', 'chomba', 'pollera')) {
      /* En medio de un presupuesto no se pierde lo elegido: se repite la pregunta. */
      const actual = history[history.length - 1] || {};
      if (!colegio && ctx.sel.colegio && ['pregunta', 'cantidad', 'agregado'].includes(actual.step)) return run(actual.step, actual.arg);
      return go('presupuesto', colegio ? {colegio} : {});
    }
    go('respuesta', 'Eso te lo responde mejor una persona del local.' + waButtons(`Consulta: ${text}`));
  }

  /* ---------- Entrada desde el sitio ---------- */
  window.abrirAsistente = (flujo, opts = {}) => {
    started = true;
    toggle(true);
    history = [];
    ctx = nuevoPedido();
    if (flujo === 'presupuesto') {
      add('from-user', esc(opts.colegio ? `Presupuesto para ${SCHOOLS[opts.colegio]}` : 'Necesito presupuesto'));
      go('presupuesto', opts);
    } else home();
  };
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-bot]');
    if (!a) return;
    e.preventDefault();
    window.abrirAsistente(a.dataset.bot);
  });
})();
