// Conversación del bot de WhatsApp, pensada para gente que usa poco la tecnología:
// una pregunta por mensaje, con botones grandes o una lista numerada, y siempre se puede
// contestar escribiendo el número o la palabra. El orden es el de las columnas de la lista de Axel:
// colegio → nivel → prenda → tipo → calidad → talle → cantidad → total.
// Es una función pura sobre un "estado" serializable: no sabe nada de Meta ni de la base,
// así se puede probar simulando mensajes. registrar() guarda el cliente (lo inyecta index.js).
const crypto = require('crypto');

/* Cambiar este número cuando cambie la forma del estado: las conversaciones viejas empiezan de cero. */
const VERSION = 2;
/* Colegio → nombre corto (entra en los 24 caracteres de una fila) y niveles que se preguntan. */
const COLEGIOS = [
  ['cjh', 'Colegio José Hernández', ['Jardín', 'Primaria', 'Secundaria']],
  ['ib', 'Instituto Ballester', ['Jardín', 'Primaria', 'Secundaria']],
  ['sj', 'San Joaquín', ['Jardín', 'Primaria', 'Secundaria']],
  ['lm', 'La Merced', ['Jardín', 'Primaria', 'Secundaria']],
  ['isa', 'Santa Ana', ['Jardín', 'Primaria', 'Secundaria']],
  ['rd', 'Rubén Darío', ['Primaria', 'Secundaria']],
  ['jn', 'Jardín Nenelandya', ['Jardín']],
  ['ijh', 'Instituto J. Hernández', ['Primaria', 'Secundaria']],
  ['aguer', 'Fernando Aguer', ['Primaria', 'Secundaria']],
  ['prof', 'Profesorado Ed. Física', ['Profesorado']],
  ['jb', 'Jardín Belén', ['Jardín']],
  ['el', 'Emilio Lamarca', ['Jardín', 'Primaria', 'Secundaria']],
  ['as', 'Alfonsina Storni', ['Jardín', 'Primaria', 'Secundaria']]
];
const CORTO = Object.fromEntries(COLEGIOS.map(([id, corto]) => [id, corto]));
const NIVELES = Object.fromEntries(COLEGIOS.map(([id, , niveles]) => [id, niveles]));
const ALIAS = {
  cjh: ['colegio jose hernandez'], ijh: ['instituto jose hernandez', 'instituto j'], prof: ['profesorado'], ib: ['instituto ballester', 'ballester'],
  sj: ['san joaquin', 'joaquin'], lm: ['merced'], isa: ['santa ana', 'isa'], rd: ['ruben dario', 'dario'], jn: ['nenelandya'],
  aguer: ['aguer'], jb: ['belen'], el: ['lamarca'], as: ['alfonsina', 'storni']
};

const ORDEN = ['colegio', 'nivel', 'prenda', 'tipo', 'calidad', 'talle'];
const LIMITE = 4;
const VENTANA_MS = 72 * 60 * 60 * 1000;
const PIE = 'Escribí VOLVER o MENÚ cuando quieras';
/* Emoji de cada prenda, para reconocerla de un vistazo. */
const EMOJI_PRENDA = [
  [/^pantal|^equipo/, '👖'], [/^buzo|^campera|^pullover|^chaleco/, '🧥'], [/^remera|^chomba/, '👕'],
  [/^short|^bermuda|^calza/, '🩳'], [/^pollera/, '👗'], [/^delantal/, '🥼'], [/^accesorio/, '🧦']
];
/* Las prendas se muestran en el orden de la lista de Axel. */
const ORDEN_PRENDAS = ['Pantalón', 'Remera', 'Buzo', 'Campera', 'Short', 'Pollera pantalón', 'Pollera', 'Chomba', 'Pullover', 'Chaleco',
  'Campera de abrigo', 'Equipo de gimnasia', 'Pantalón de vestir', 'Bermuda', 'Calza', 'Delantal'];
const lugar = (orden, x) => (orden.includes(x) ? orden.indexOf(x) : orden.length);
const EMOJI_NIVEL = {'Jardín': '🧸', Primaria: '✏️', Secundaria: '🎓', Profesorado: '🎓'};
const CALIDADES = {
  Premium: {emoji: '⭐', texto: 'Tela de calidad superior'},
  'Clásica': {emoji: '✔️', texto: 'Más económica'}
};

const normal = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const emojiDe = prenda => (EMOJI_PRENDA.find(([re]) => re.test(normal(prenda))) || [null, '🔹'])[1];
/* Los límites de Meta cuentan unidades UTF-16, igual que .length. */
const corta = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…');
const has = (q, ...words) => words.some(w => new RegExp('\\b' + w).test(q));
const numero = n => (n === 10 ? '🔟' : String(n).replace(/\d/g, d => d + '\uFE0F\u20E3'));

function crearFlujo(datos, {registrar = () => {}, ahora = () => new Date()} = {}) {
  const {PROMOS, PROMO_ORDER, SIN_PROMO, SEIS_PAGOS, WHATSAPP, LOCAL, LISTA, SCHOOLS, PRODUCTS} = datos;

  /* ---------- Precios y promos (mismas reglas que assets/app.js) ---------- */
  const hoyAR = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Argentina/Buenos_Aires'}).format(ahora());
  const activePromo = g => (PROMOS[g] && (!PROMOS[g].vence || hoyAR() <= PROMOS[g].vence) ? PROMOS[g] : null);
  const pesos = n => '$' + Math.round(n).toLocaleString('es-AR');
  const fecha = iso => iso.split('-').reverse().slice(0, 2).join('/');
  function precios(lista, g) {
    const d = activePromo(g) || SIN_PROMO;
    const tresPagos = datos.tresPagosVigente(hoyAR()) ? d.tresPagos : 0;
    return {
      lista,
      efectivo: Math.round(lista * (100 - d.efectivo) / 100),
      tresPagos: Math.round(lista * (100 - tresPagos) / 100),
      seisPagos: Math.round(lista * (100 - SEIS_PAGOS.descuento) / 100)
    };
  }

  /* ---------- Mensajes ---------- */
  const texto = t => ({tipo: 'texto', texto: t});
  const botones = (encabezado, t, lista) => ({tipo: 'botones', encabezado, texto: t, pie: PIE, botones: lista});
  /* Botón que abre un link (WhatsApp del local, mapa). */
  const enlace = (encabezado, t, boton, url) => ({tipo: 'enlace', encabezado, texto: t, pie: PIE, boton, url});
  const MENU = {id: 'nav:menu', titulo: '🏠 Menú'};
  const PERSONA = {id: 'm:persona', titulo: '🙋 Una persona'};
  const OTRA = {id: 'r:otra', titulo: '➕ Otra prenda'};
  /* Lista de WhatsApp (máximo 10 filas). Si no entran, se pagina; "fijas" aparecen en todas las páginas. */
  function filas(e, opciones, fijas = []) {
    const lugar = 10 - fijas.length;
    if (opciones.length <= lugar) return [...opciones, ...fijas];
    const porPagina = lugar - 2;
    const n = Math.ceil(opciones.length / porPagina);
    const pag = Math.min(e.pagina || 0, n - 1);
    return [
      ...opciones.slice(pag * porPagina, (pag + 1) * porPagina),
      ...(pag > 0 ? [{id: 'mas:' + (pag - 1), titulo: '⬅️ Ver anteriores'}] : []),
      ...(pag < n - 1 ? [{id: 'mas:' + (pag + 1), titulo: '➡️ Ver más'}] : []),
      ...fijas
    ];
  }
  const lista = (e, encabezado, t, boton, opciones, fijas) => ({
    tipo: 'lista', encabezado, texto: t, pie: PIE, boton,
    filas: filas(e, opciones, fijas).map(f => ({id: f.id, titulo: corta(f.titulo, 24), descripcion: f.descripcion ? corta(f.descripcion, 72) : undefined}))
  });

  /* ---------- Prendas que quedan según lo elegido ---------- */
  function tallesDe(p, sel) {
    return p.talles.filter(t => !sel.nivel || !t.n || t.n.includes(sel.nivel));
  }
  function prendasDe(sel) {
    return LISTA.productos.filter(p => p.colegios.includes(sel.colegio) &&
      (!sel.nivel || !p.niveles.length || p.niveles.includes(sel.nivel)) &&
      (sel.prenda === undefined || p.grupo === sel.prenda) &&
      (sel.tipo === undefined || p.tipo === sel.tipo) &&
      (sel.calidad === undefined || p.linea === sel.calidad) && tallesDe(p, sel).length);
  }
  function desde(prods, sel) {
    const ps = prods.flatMap(p => tallesDe(p, sel).map(t => t.p));
    const min = Math.min(...ps);
    return (ps.some(p => p !== min) ? 'desde ' : '') + pesos(min);
  }
  /* En pantalones y equipos (talles 44, L, XL...) el M es el 44. */
  const es44M = (t, ts) => t === '44' && ts.some(x => x.t === 'L');
  const talleTxt = t => (t === 'Único' ? 'Talle único' : 'Talle ' + t);
  /* "Pantalón Fino Premium": lo elegido, con las palabras de las opciones. */
  const describir = p => (p.grupo === 'Accesorios' ? p.tipo : [p.grupo, p.tipo, p.linea].filter(Boolean).join(' · '));
  const precioDe = it => PRODUCTS[it.id].talles.find(t => t.t === it.t).p;

  /* ---------- Preguntas del presupuesto ----------
     opciones(sel): lo que se puede elegir. Cada una: valor, titulo, descripcion, detalle (en el texto) y claves (para reconocer lo escrito). */
  const unicos = (prods, campo) => [...new Set(prods.map(p => p[campo]))];
  const PREGUNTAS = {
    colegio: {
      pregunta: '🏫 ¿De qué *colegio* es el uniforme?', boton: 'Ver colegios',
      opciones: () => COLEGIOS.map(([id, corto]) => ({valor: id, titulo: corto, descripcion: SCHOOLS[id] === corto ? '' : SCHOOLS[id], claves: [SCHOOLS[id]]}))
    },
    nivel: {
      pregunta: '🎒 ¿A qué *nivel* va?', boton: 'Ver niveles',
      opciones: sel => NIVELES[sel.colegio].map(n => ({valor: n, titulo: `${EMOJI_NIVEL[n]} ${n}`}))
    },
    prenda: {
      pregunta: '👕 ¿Qué *prenda* necesitás?', boton: 'Ver prendas',
      opciones: sel => unicos(prendasDe(sel), 'grupo').sort((a, b) => lugar(ORDEN_PRENDAS, a) - lugar(ORDEN_PRENDAS, b)).map(g => ({
        valor: g, titulo: `${emojiDe(g)} ${g}`, descripcion: g === 'Accesorios' ? 'Medias, mochilas y otros' : cap(desde(prendasDe({...sel, prenda: g}), sel))
      }))
    },
    tipo: {
      pregunta: sel => (sel.prenda === 'Accesorios' ? '🧦 ¿Qué *accesorio*?' : `${emojiDe(sel.prenda)} ¿De qué *tipo*?`), boton: 'Ver tipos',
      opciones: sel => unicos(prendasDe(sel), 'tipo').map(t => {
        const prods = prendasDe({...sel, tipo: t});
        const d = desde(prods, sel);
        return {valor: t, titulo: t || 'Común', detalle: d, descripcion: [cap(d), sel.prenda === 'Accesorios' ? '' : prods[0].detalle].filter(Boolean).join(' · ')};
      })
    },
    calidad: {
      pregunta: '⭐ ¿Qué *calidad* preferís?', boton: 'Ver calidades',
      opciones: sel => unicos(prendasDe(sel), 'linea').sort((a, b) => lugar(['Premium', 'Clásica'], a) - lugar(['Premium', 'Clásica'], b)).map(l => {
        const c = CALIDADES[l] || {emoji: '🔹', texto: ''};
        const d = desde(prendasDe({...sel, calidad: l}), sel);
        return {valor: l, titulo: `${c.emoji} ${l || 'Común'}`, detalle: [c.texto, d].filter(Boolean).join(', '), descripcion: d};
      })
    },
    talle: {
      pregunta: '📏 ¿Qué *talle*?', boton: 'Ver talles',
      opciones: sel => {
        const ts = tallesDe(prendasDe(sel)[0], sel);
        return ts.map(t => ({valor: t.t, titulo: talleTxt(t.t) + (es44M(t.t, ts) ? ' (M)' : ''), corto: t.t + (es44M(t.t, ts) ? ' (M)' : ''), detalle: pesos(t.p), descripcion: pesos(t.p)}));
      }
    }
  };
  function cap(s) { return s[0].toUpperCase() + s.slice(1); }
  const idOpcion = (paso, valor) => `o:${paso}:${valor}`;

  /* Lo que ya eligió, arriba de cada pregunta, como un presupuesto que se va llenando: un dato por renglón. */
  const RAYA = '➖➖➖➖➖➖➖➖';
  function elegido(sel, extra = []) {
    if (!sel.colegio) return '';
    const accesorio = sel.prenda === 'Accesorios' && sel.tipo;
    const datos = [
      ['🏫', 'Colegio', CORTO[sel.colegio].replace(/^Colegio /, '')],
      ['🎒', 'Nivel', sel.nivel],
      [emojiDe(sel.prenda), 'Prenda', accesorio || sel.prenda],
      ['🧵', 'Tipo', accesorio ? '' : sel.tipo],
      ['⭐', 'Calidad', sel.calidad],
      ['📏', 'Talle', sel.talle],
      ...extra
    ];
    return `🧾 *TU PEDIDO*\n${datos.filter(d => d[2]).map(([emoji, dato, valor]) => `${emoji} ${dato}: *${valor}*`).join('\n')}\n${RAYA}\n\n`;
  }
  function progreso(paso) {
    const i = ORDEN.indexOf(paso);
    return `Paso ${i + 1} de ${ORDEN.length}  ${'🟢'.repeat(i + 1)}${'⚪'.repeat(ORDEN.length - i - 1)}`;
  }
  function preguntar(e, paso) {
    const P = PREGUNTAS[paso];
    const sel = e.ctx.sel;
    const ops = P.opciones(sel);
    const n = e.ctx.cart.reduce((a, it) => a + it.qty, 0);
    const titulo = elegido(sel, n ? [['🛒', 'Ya anotaste', `${n} ${n === 1 ? 'prenda' : 'prendas'}`]] : []) + (typeof P.pregunta === 'function' ? P.pregunta(sel) : P.pregunta);
    const conId = ops.map(o => ({...o, id: idOpcion(paso, o.valor)}));
    if (paso === 'talle') {
      const ejemplo = ops[Math.min(3, ops.length - 1)].valor;
      return lista(e, progreso(paso), `${titulo}\n\n${ops.map(o => `▫️ *${o.corto}*  ${o.detalle}`).join('\n')}\n\n👉 *Escribí el talle* (por ejemplo: ${ejemplo}) o tocá *${P.boton}*.\n🤷 ¿No sabés cuál? Escribí *no sé*.`,
        P.boton, conId, [{id: 'nose', titulo: '🤷 No sé el talle', descripcion: 'Te ayudamos a elegirlo'}]);
    }
    const renglones = ops.map((o, i) => `${numero(i + 1)} ${o.titulo}${o.detalle ? `\n      ${o.detalle}` : ''}`).join('\n\n');
    if (ops.length <= 3 && ops.every(o => o.titulo.length <= 20)) {
      return botones(progreso(paso), `${titulo}\n\n${ops.some(o => o.detalle) ? renglones + '\n\n' : ''}👇 *Tocá un botón*`, conId);
    }
    return lista(e, progreso(paso), `${titulo}\n\n${renglones}\n\n👉 *Escribí el número* o tocá *${P.boton}*.`, P.boton, conId);
  }

  /* ---------- Total ---------- */
  function totales(cart) {
    return cart.reduce((a, it) => {
      const pr = precios(precioDe(it), PRODUCTS[it.id].promo);
      for (const k of Object.keys(a)) a[k] += pr[k] * it.qty;
      return a;
    }, {lista: 0, efectivo: 0, tresPagos: 0, seisPagos: 0});
  }
  function datosPresupuesto(ctx) {
    const t = totales(ctx.cart);
    return {
      presupuesto: ctx.cart.map(it => {
        const p = PRODUCTS[it.id];
        return {prenda: p.nombre, linea: p.linea || null, talle: it.t, cantidad: it.qty, precio_lista: precioDe(it)};
      }),
      total_lista: t.lista, total_efectivo: t.efectivo, total_3_pagos: t.tresPagos, total_6_pagos: t.seisPagos
    };
  }
  /* Link al WhatsApp del local con el pedido ya escrito. */
  function linkLocal(e, extra, conPedido = true) {
    const {nombre, sel, cart} = e.ctx;
    const partes = [nombre ? `Hola, soy ${nombre}.` : 'Hola.'];
    if (sel.colegio) partes.push(`Consulto por uniformes de ${SCHOOLS[sel.colegio]}${sel.nivel ? ', ' + sel.nivel : ''}.`);
    partes.push(extra);
    const renglones = cart.map(it => `- ${it.qty} x ${describir(PRODUCTS[it.id])}, ${talleTxt(it.t).toLowerCase()}`);
    const link = n => {
      const resto = renglones.length - n;
      const pedido = conPedido && cart.length
        ? `\n${renglones.slice(0, n).join('\n')}${resto ? `\n(y ${resto} más)` : ''}\nTotal en efectivo o transferencia: ${pesos(totales(cart).efectivo)}` : '';
      return `https://wa.me/${WHATSAPP[0]}?text=${encodeURIComponent(partes.join(' ') + pedido)}`;
    };
    /* Un link demasiado largo no lo acepta Meta: en pedidos enormes se resume. */
    let n = renglones.length;
    while (n > 0 && link(n).length > 1900) n--;
    return link(n);
  }
  const OTRO_NUMERO = '📱 También podés escribir o llamar al 11 2347-7515.';

  /* ---------- Pantallas ---------- */
  const R = {
    menu(e) {
      const nombre = (e.ctx.nombre || '').split(' ')[0];
      return [botones('Uniformes M', `👋 ¡Hola${nombre ? ' ' + nombre : ''}! Soy el asistente de *Uniformes M*.\n\nTe digo los precios paso a paso. Es fácil: *yo pregunto y vos tocás un botón*.\n\n¿Qué necesitás?`, [
        {id: 'm:presupuesto', titulo: '💲 Ver precios'}, {id: 'm:local', titulo: '📍 Local y horario'}, PERSONA
      ])];
    },
    pregunta: (e, paso) => [preguntar(e, paso)],
    noSe(e) {
      const p = prendasDe(e.ctx.sel)[0];
      const ps = tallesDe(p, e.ctx.sel).map(t => t.p);
      const [min, max] = [Math.min(...ps), Math.max(...ps)];
      return [botones('No hay problema 🙂', `${elegido(e.ctx.sel)}${min === max ? `Cuesta *${pesos(min)}* en todos los talles.` : `Según el talle, cuesta entre *${pesos(min)}* y *${pesos(max)}*.`}\n\n👕 *Un truco:* fijate el talle en la etiqueta de una prenda que le quede bien.\n\nSi preferís, te ayuda una persona del local.`,
        [{id: 'nav:talles', titulo: '📏 Ver los talles'}, PERSONA, OTRA])];
    },
    cantidad(e) {
      const {sel} = e.ctx;
      const p = prendasDe(sel)[0];
      return [botones('Ya casi terminamos', `${elegido(sel, [['💲', 'Precio por unidad', pesos(precioDe({id: p.id, t: sel.talle}))]])}🔢 ¿Qué *cantidad* necesitás?\n\n👇 *Tocá un botón* o escribí la cantidad.`,
        [1, 2, 3].map(n => ({id: 'cant:' + n, titulo: String(n)})))];
    },
    agregado(e, {id, t, qty}) {
      const n = e.ctx.cart.reduce((a, it) => a + it.qty, 0);
      const p = PRODUCTS[id];
      const ficha = elegido({...e.ctx.sel, prenda: p.grupo, tipo: p.tipo, calidad: p.linea, talle: t},
        [['🔢', 'Cantidad', String(qty)], ['💲', 'Precio', pesos(precioDe({id, t}) * qty)]]);
      return [botones('¡Listo! Anotado ✅', `${ficha}🛒 Llevás ${n} ${n === 1 ? 'prenda' : 'prendas'}.\n\n¿Necesitás algo más?`,
        [OTRA, {id: 'r:ver', titulo: '🧾 Ver el total'}])];
    },
    resumen(e) {
      const ctx = e.ctx;
      const t = totales(ctx.cart);
      const vence = ctx.cart.map(it => activePromo(PRODUCTS[it.id].promo)).map(p => p && p.vence).filter(Boolean).sort();
      if (!ctx.contado) { e.intentos.push(ahora().getTime()); ctx.contado = true; }
      registrar(lead(e, 'presupuesto', datosPresupuesto(ctx)));
      const items = ctx.cart.map(it => {
        const p = PRODUCTS[it.id];
        return `${emojiDe(p.grupo)} *${it.qty} × ${describir(p)}*\n      ${talleTxt(it.t)}: ${pesos(precioDe(it) * it.qty)}`;
      });
      return [
        texto([
          `🧾 *TU PRESUPUESTO*\n🏫 ${SCHOOLS[ctx.sel.colegio]}${ctx.sel.nivel ? '\n🎒 ' + ctx.sel.nivel : ''}`,
          items.join('\n\n'),
          `${RAYA}\n💵 *EFECTIVO O TRANSFERENCIA*\n*${pesos(t.efectivo)}*${t.lista > t.efectivo ? `\n🎉 Ahorrás ${pesos(t.lista - t.efectivo)}` : ''}`,
          `💳 *TARJETA*\n3 pagos de ${pesos(t.tresPagos / 3)} (total ${pesos(t.tresPagos)})\n6 pagos de ${pesos(t.seisPagos / 6)} (total ${pesos(t.seisPagos)})\n🗓️ ${datos.notaTresPagos(hoyAR())}`,
          (vence.length ? `⏳ Promoción válida hasta el ${fecha(vence[0])}.\n` : '') + '📦 Te confirmamos si hay stock al reservar.'
        ].join('\n\n')),
        botones('¿Cómo seguimos?', '👇 *Tocá un botón*', [{id: 'r:reservar', titulo: '📦 Reservar'}, OTRA, {id: 'r:cambiar', titulo: '✏️ Cambiar algo'}])
      ];
    },
    cambiar: () => [botones('Cambiar algo', '¿Qué querés hacer?\n\n👇 *Tocá un botón*', [
      {id: 'r:quitar', titulo: '➖ Quitar prenda'}, {id: 'm:presupuesto', titulo: '🔄 Empezar de nuevo'}, PERSONA])],
    quitar(e) {
      const ops = e.ctx.cart.map((it, i) => ({id: `q:${i}:${it.id}:${it.t}`, titulo: `${it.qty} × ${PRODUCTS[it.id].grupo === 'Accesorios' ? PRODUCTS[it.id].tipo : PRODUCTS[it.id].grupo}`, descripcion: `${describir(PRODUCTS[it.id])}, ${talleTxt(it.t).toLowerCase()}`}));
      return [lista(e, 'Quitar una prenda', `¿Cuál quitamos?\n\n${corta(ops.map((o, i) => `${numero(i + 1)} ${o.titulo}\n      ${o.descripcion}`).join('\n\n'), 850)}\n\n👉 *Escribí el número* o tocá *Ver prendas*.`, 'Ver prendas', ops)];
    },
    reserva: () => [botones('Reservar', '📦 ¿Cómo preferís recibirlo?\n\n🏬 *Lo retiro:* pasás por el local de Villa Ballester.\n🚚 *Con envío:* se paga en efectivo o por transferencia.\n\n👇 *Tocá un botón*', [
      {id: 'rv:retiro', titulo: '🏬 Lo retiro'}, {id: 'rv:envio', titulo: '🚚 Con envío'}])],
    reservaFin(e, modo) {
      const retiro = modo === 'retiro';
      registrar(lead(e, 'reserva', {reserva: retiro ? 'Retira en el local' : 'Envío (efectivo o transferencia)', ...(e.ctx.cart.length ? datosPresupuesto(e.ctx) : {})}));
      return [enlace('Último paso', `${retiro ? `🏬 *Lo retirás en el local*\n📍 ${LOCAL.direccion}\n🕒 ${LOCAL.horarios}` : '🚚 *Te lo enviamos*\n💵 Se paga en efectivo o por transferencia.'}\n\nPara confirmar:\n${numero(1)} Tocá el botón de abajo.\n${numero(2)} Se abre un chat con el local y *tu pedido ya escrito*.\n${numero(3)} Tocá *enviar* ➤\n\n${OTRO_NUMERO}`,
        '✅ Confirmar reserva', linkLocal(e, retiro ? 'Quiero reservar y retirar en el local:' : 'Quiero reservar con envío (pago en efectivo o transferencia):'))];
    },
    local: () => [
      enlace('Local y horario', `📍 *Dirección*\n${LOCAL.direccion}\n\n🕒 *Horario*\n${LOCAL.horarios.split(/\.\s*/).filter(Boolean).join('\n')}`, '🗺️ Abrir el mapa', LOCAL.mapa),
      botones('¿Algo más?', '👇 *Tocá un botón*', [{id: 'm:presupuesto', titulo: '💲 Ver precios'}, {id: 'm:promos', titulo: '🏷️ Promociones'}, PERSONA])
    ],
    colegios: () => [botones('Nuestros colegios', `🏫 Hacemos los uniformes de:\n\n${COLEGIOS.map(([id]) => '▫️ ' + SCHOOLS[id]).join('\n')}`, [{id: 'm:presupuesto', titulo: '💲 Ver precios'}, PERSONA, MENU])],
    promos() {
      const live = PROMO_ORDER.filter(activePromo).map(g => PROMOS[g]);
      const tres = datos.tresPagosVigente(hoyAR());
      const cuerpo = live.length
        ? live.map(p => `🎉 *${p.nombre}*\n💵 *${p.efectivo}% menos* en efectivo o transferencia${tres ? `\n💳 *${p.tresPagos}% menos* en 3 pagos` : ''}\n💳 *${SEIS_PAGOS.descuento}% menos* en 6 pagos${p.vence ? `\n⏳ Hasta el ${fecha(p.vence)}` : ''}`).join('\n\n') +
          `\n\n✅ Efectivo, transferencia y 6 pagos: todos los días.\n🗓️ ${datos.notaTresPagos(hoyAR())}`
        : `💵 *${SIN_PROMO.efectivo}% menos* pagando en efectivo o por transferencia.`;
      return [botones('Promociones', `${cuerpo}\n\n📣 Más novedades en nuestro Instagram: instagram.com/uniformescolegialesm`, [{id: 'm:presupuesto', titulo: '💲 Ver precios'}, PERSONA, MENU])];
    },
    persona: e => [enlace('Te atiende una persona', `🙋 Tocá el botón de abajo. Se abre un chat con el local y *tu consulta ya escrita*: solo tenés que enviarla ➤\n\n${OTRO_NUMERO}\n\n🕒 ${LOCAL.horarios}`, '💬 Escribir al local', linkLocal(e, 'Necesito que me ayude una persona.'))],
    limite: e => [enlace('Te ayudamos en persona', `🙌 Ya armaste ${LIMITE} presupuestos. Para seguir, te ayuda una persona del local.\n\n${OTRO_NUMERO}`, '💬 Escribir al local', linkLocal(e, 'Necesito ayuda para elegir las prendas.', false))]
  };

  /* ---------- Navegación ---------- */
  function lead(e, etapa, extra = {}) {
    const {sel, cart, sesion, nombre} = e.ctx;
    return {sesion, etapa, nombre: nombre || null, telefono: e.telefono, colegio: sel.colegio ? SCHOOLS[sel.colegio] : null,
      nivel: sel.nivel || null, talle: cart.length ? [...new Set(cart.map(it => it.t))].join(', ').slice(0, 12) : null, origen: 'whatsapp', ...extra};
  }
  const nuevoCtx = e => ({nombre: e.ctx && e.ctx.nombre, sel: {}, cart: [], sesion: crypto.randomUUID()});
  function mostrar(e, out) {
    const {paso, arg} = e.pila[e.pila.length - 1];
    out.push(...R[paso](e, arg));
  }
  /* Cada pantalla guarda lo elegido hasta ahí, para que "volver" lo deshaga. */
  function ir(e, out, paso, arg) {
    e.pagina = 0;
    e.pila = [...e.pila, {paso, arg, sel: {...e.ctx.sel}}].slice(-30);
    mostrar(e, out);
  }
  function inicio(e, out) {
    e.ctx = nuevoCtx(e);
    e.pila = [];
    ir(e, out, 'menu');
  }
  function volver(e, out) {
    e.pila.pop();
    if (!e.pila.length) return inicio(e, out);
    e.pagina = 0;
    e.ctx.sel = {...e.pila[e.pila.length - 1].sel};
    mostrar(e, out);
  }
  function presupuesto(e, out, colegio) {
    e.intentos = e.intentos.filter(t => ahora().getTime() - t < VENTANA_MS);
    if (e.intentos.length >= LIMITE) return ir(e, out, 'limite');
    e.ctx = nuevoCtx(e);
    if (colegio) return elegir(e, out, 'colegio', colegio);
    siguiente(e, out);
  }
  /* Próxima pregunta. Si hay una sola opción no se pregunta: queda elegida y se ve en el resumen de arriba. */
  function siguiente(e, out) {
    const {sel} = e.ctx;
    for (const paso of ORDEN) {
      if (sel[paso] !== undefined) continue;
      const ops = PREGUNTAS[paso].opciones(sel);
      if (ops.length !== 1 || paso === 'colegio') return ir(e, out, 'pregunta', paso);
      sel[paso] = ops[0].valor;
    }
    ir(e, out, 'cantidad');
  }
  /* También sirve si toca un botón de un mensaje viejo: se retoma desde esa pregunta. */
  function elegir(e, out, paso, valor) {
    const {sel} = e.ctx;
    const i = ORDEN.indexOf(paso);
    if (i < 0 || (i > 0 && !sel.colegio)) return siguiente(e, out);
    const antes = Object.fromEntries(ORDEN.slice(0, i).filter(k => sel[k] !== undefined).map(k => [k, sel[k]]));
    if (ORDEN.slice(0, i).some(k => antes[k] === undefined) || !PREGUNTAS[paso].opciones(antes).some(o => o.valor === valor)) {
      out.push(texto('🙂 Esa opción era de una pregunta anterior. Seguimos por acá 👇'));
      return mostrar(e, out);
    }
    /* Otro colegio u otro nivel con prendas ya cargadas: es otro presupuesto. */
    if (i < 2 && e.ctx.cart.length) e.ctx = nuevoCtx(e);
    e.ctx.sel = {...antes, [paso]: valor};
    if (e.ctx.sel.colegio && i < 2) {
      if (NIVELES[e.ctx.sel.colegio].length === 1) e.ctx.sel.nivel = NIVELES[e.ctx.sel.colegio][0];
      if (e.ctx.sel.nivel) registrar(lead(e, 'datos'));
    }
    siguiente(e, out);
  }
  function agregar(e, out, qty) {
    const {sel, cart} = e.ctx;
    if (sel.talle === undefined) return siguiente(e, out);
    const id = prendasDe(sel)[0].id;
    const it = cart.find(x => x.id === id && x.t === sel.talle);
    if (it) it.qty += qty;
    else cart.push({id, t: sel.talle, qty});
    const arg = {id, t: sel.talle, qty};
    e.ctx.sel = {colegio: sel.colegio, nivel: sel.nivel};
    e.pila = [{paso: 'menu', sel: {}}, {paso: 'pregunta', arg: 'prenda', sel: {...e.ctx.sel}}];
    ir(e, out, 'agregado', arg);
  }

  /* ---------- Lo que manda la persona ---------- */
  function manejarOpcion(e, out, id) {
    const [tipo, a, ...resto] = id.split(':');
    const b = resto.join(':');
    const {ctx} = e;
    const conCarrito = f => (ctx.cart.length ? f() : siguiente(e, out));
    switch (tipo) {
      case 'mas': e.pagina = Number(a) || 0; return mostrar(e, out);
      case 'o': return elegir(e, out, a, b);
      case 'm': return a === 'presupuesto' ? presupuesto(e, out) : ir(e, out, ['local', 'promos', 'persona', 'colegios'].includes(a) ? a : 'menu');
      case 'nose': return prendaElegida(ctx.sel) ? ir(e, out, 'noSe') : siguiente(e, out);
      case 'cant': return agregar(e, out, Math.min(50, Math.max(1, Number(a) || 1)));
      case 'r':
        if (a === 'otra') { ctx.sel = {colegio: ctx.sel.colegio, nivel: ctx.sel.nivel}; return siguiente(e, out); }
        return conCarrito(() => ir(e, out, {ver: 'resumen', reservar: 'reserva', cambiar: 'cambiar', quitar: 'quitar'}[a] || 'resumen'));
      case 'q': {
        const [pid, t] = b.split(':');
        ctx.cart = ctx.cart.filter(it => !(it.id === pid && it.t === t));
        return conCarrito(() => ir(e, out, 'resumen'));
      }
      case 'rv': return conCarrito(() => ir(e, out, 'reservaFin', a === 'retiro' ? 'retiro' : 'envio'));
      case 'nav':
        if (a === 'talles' && prendaElegida(ctx.sel)) return ir(e, out, 'pregunta', 'talle');
        return a === 'volver' ? volver(e, out) : inicio(e, out);
      default: return inicio(e, out);
    }
  }
  const prendaElegida = sel => sel.calidad !== undefined && sel.talle === undefined;

  /* Preguntas sueltas en cualquier momento; devuelve true si las respondió. */
  function preguntaSuelta(e, out, q) {
    if (has(q, 'colegios', 'instituciones', 'trabajan con')) { ir(e, out, 'colegios'); return true; }
    if (has(q, 'horario', 'abren', 'abierto', 'cierran', 'atienden', 'direccion', 'donde', 'ubicacion', 'como llego', 'llegar', 'mapa')) { ir(e, out, 'local'); return true; }
    if (has(q, 'promo', 'descuento', 'oferta', 'cuota', 'tarjeta')) { ir(e, out, 'promos'); return true; }
    if (has(q, 'reserva') && e.ctx.cart.length) { ir(e, out, 'reserva'); return true; }
    const hits = Object.entries(ALIAS).filter(([, al]) => al.some(a => new RegExp('\\b' + a + '\\b').test(q))).map(([id]) => id);
    if (hits.length === 1) { presupuesto(e, out, hits[0]); return true; }
    if (!has(q, 'presupuesto', 'precio', 'cuanto', 'cuesta', 'valor', 'uniforme')) return false;
    /* En medio de un presupuesto no se pierde lo elegido: se repite la pregunta. */
    if (e.ctx.sel.colegio) { out.push(texto('💲 El precio te lo digo cuando terminemos de elegir. Seguimos 👇')); mostrar(e, out); }
    else presupuesto(e, out);
    return true;
  }
  /* Reconoce la opción por su número o por las palabras ("2", "la 2", "secundaria", "pantalon"). */
  const limpio = s => normal(s).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function reconocer(q, ops, porNumero = true) {
    const l = limpio(q);
    const n = porNumero && (l.match(/^(?:el |la |opcion |numero )*(\d{1,2})$/) || [])[1];
    if (n) return ops[Number(n) - 1];
    if (l.length < 3) return undefined;
    const nombres = ops.map(o => [o.titulo, ...(o.claves || [])].map(limpio));
    const unico = f => { const h = ops.filter((o, i) => nombres[i].some(f)); return h.length === 1 ? h[0] : undefined; };
    /* Exacta, después la opción dentro de lo escrito ("quiero un pantalon") y por último lo escrito dentro de la opción. */
    return unico(x => x === l) || unico(x => x && new RegExp(`\\b${x}(s|es)?\\b`).test(l)) || unico(x => x.includes(l));
  }
  function reconocerTalle(q, ops) {
    const l = limpio(q).replace(/\b(el|la|talle|es|un)\b/g, ' ').replace(/\s+/g, '').toUpperCase().replace(/^2XL$/, 'XXL').replace(/^3XL$/, 'XXXL').replace(/^4XL$/, 'XXXXL');
    return ops.find(o => o.valor.toUpperCase() === l) || (l === 'M' ? ops.find(o => o.corto.endsWith('(M)')) : undefined);
  }
  const NUMEROS = {un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6};

  function manejarTexto(e, out, original) {
    const q = limpio(original);
    const {paso, arg} = e.pila[e.pila.length - 1];
    const seguir = f => { e.errores = 0; return f(); };
    if (/^(menu|inicio|hola|holis|buenas|buen dia|buenos dias|empezar)\b/.test(q) && q.length < 25) return seguir(() => inicio(e, out));
    if (/^(volver|atras)\b/.test(q)) return seguir(() => volver(e, out));
    if (has(q, 'persona', 'humano', 'asesor', 'vendedor', 'atencion personalizada', 'ayuda')) return seguir(() => ir(e, out, 'persona'));

    if (paso === 'pregunta') {
      const ops = PREGUNTAS[arg].opciones(e.ctx.sel);
      if (arg === 'talle' && /^no (lo |la )?(se|tengo idea)\b/.test(q)) return seguir(() => ir(e, out, 'noSe'));
      const o = arg === 'talle' ? reconocerTalle(original, ops) : reconocer(original, ops);
      if (o) return seguir(() => elegir(e, out, arg, o.valor));
    } else if (paso === 'cantidad') {
      const n = Number((q.match(/^(\d{1,2})\b/) || [])[1]) || NUMEROS[q.split(' ')[0]];
      if (n >= 1 && n <= 50) return seguir(() => agregar(e, out, n));
    } else {
      /* En el resto de las pantallas se contesta con las palabras o el número de los botones. */
      const m = R[paso](e, arg).find(x => x.botones || x.filas);
      const ops = m ? m.botones || m.filas : [];
      const o = reconocer(original, ops) || (paso === 'agregado' && (/^(si|otra)\b/.test(q) ? ops[0] : /^(no|nada|total)\b/.test(q) ? ops[1] : undefined));
      if (o) return seguir(() => manejarOpcion(e, out, o.id));
    }
    if (preguntaSuelta(e, out, q)) { e.errores = 0; return; }
    noEntendi(e, out, '🙂 No te entendí. Probemos de nuevo 👇');
  }
  /* Al segundo tropiezo seguido se ofrece una persona. */
  function noEntendi(e, out, aviso) {
    e.errores = (e.errores || 0) + 1;
    if (e.errores >= 2) {
      e.errores = 0;
      out.push(botones('¿Te ayudo?', '🙂 Sigo sin entenderte, perdón. Si querés, te ayuda una persona del local.\n\n👇 *Tocá un botón*', [PERSONA, {id: 'nav:seguir', titulo: '▶️ Seguir acá'}, MENU]));
      return;
    }
    out.push(texto(aviso));
    mostrar(e, out);
  }

  /* entrada: {tipo: 'texto', texto} | {tipo: 'opcion', id} | {tipo: 'otro'} (audio, foto...).
     Devuelve el estado nuevo y los mensajes a enviar. */
  function procesar(estadoPrevio, entrada, {telefono, nombre} = {}) {
    const previo = estadoPrevio || {};
    const e = previo.v === VERSION ? JSON.parse(JSON.stringify(previo)) : {v: VERSION, pila: [], ctx: null, intentos: previo.intentos || [], pagina: 0};
    if (!e.ctx) e.ctx = nuevoCtx(e);
    e.telefono = telefono;
    /* Nombre del perfil de WhatsApp: así no hace falta preguntarlo. */
    const n = String(nombre || '').replace(/[^\p{L}\s'.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
    e.ctx.nombre = /\p{L}{2}/u.test(n) ? n : e.ctx.nombre;
    /* Si cambió la lista de precios en el medio, se descarta lo que ya no existe. */
    e.ctx.cart = e.ctx.cart.filter(it => PRODUCTS[it.id] && PRODUCTS[it.id].talles.some(t => t.t === it.t));
    const out = [];
    const nueva = !e.pila.length;
    if (nueva) e.pila = [{paso: 'menu', sel: {}}];
    if (entrada.tipo === 'otro') noEntendi(e, out, '🎤 Perdón, todavía no puedo escuchar audios ni ver fotos. Contestame *tocando una opción* o *escribiendo* 👇');
    else if (entrada.tipo === 'opcion' && entrada.id === 'nav:seguir') mostrar(e, out);
    else if (entrada.tipo === 'opcion') { e.errores = 0; manejarOpcion(e, out, entrada.id); }
    else if (nueva) { if (!preguntaSuelta(e, out, limpio(entrada.texto))) inicio(e, out); }
    else manejarTexto(e, out, entrada.texto || '');
    return {estado: e, mensajes: out};
  }

  return {procesar};
}

module.exports = {crearFlujo};
