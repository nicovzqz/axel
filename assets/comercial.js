/* Datos comerciales que comparten el sitio y el bot de WhatsApp (server/src/whatsapp).
   PROMOCIONES (Promociones_Uniformes_M_final2026.xlsx): editá estos valores cuando cambien.
   El grupo de cada prenda (A o C) lo asigna scripts/lista_web.py.
   Efectivo, transferencia y 6 pagos valen todos los días. Si una promo tiene fecha de fin,
   agregarle vence: 'AAAA-MM-DD' (último día inclusive). */
window.COMERCIAL = {
  PROMOS: {
    A: {nombre: 'Pantalones, buzos y camperas Premium', efectivo: 45, tresPagos: 25},
    C: {nombre: 'Resto de las prendas, Premium y Clásica', efectivo: 35, tresPagos: 20}
  },
  /* Orden en que se muestran las promos. */
  PROMO_ORDER: ['A', 'C'],
  /* El descuento en 3 pagos vale solo algunos días (0 = domingo … 6 = sábado) y hasta una fecha.
     Sin días por delante, 3 pagos va a precio de lista y se muestra "despues".
     Cuando estén los días de 2027: cambiar dias, texto y hasta. */
  TRES_PAGOS: {
    dias: [3, 5, 6], texto: 'miércoles, viernes y sábados', hasta: '2026-12-31',
    despues: 'Descuento en 3 pagos: pronto confirmamos los días de 2027.'
  },
  /* Descuento cuando la promo de una prenda está vencida. */
  SIN_PROMO: {efectivo: 20, tresPagos: 0},
  SEIS_PAGOS: {descuento: 5},
  /* ¿Queda algún día con descuento en 3 pagos, desde "hoy" (AAAA-MM-DD) hasta la fecha final? */
  tresPagosVigente(hoy) {
    const {dias, hasta} = this.TRES_PAGOS;
    const d = new Date(hoy + 'T12:00:00Z');
    for (let i = 0; i < 7; i++, d.setUTCDate(d.getUTCDate() + 1)) {
      if (d.toISOString().slice(0, 10) <= hasta && dias.includes(d.getUTCDay())) return true;
    }
    return false;
  },
  notaTresPagos(hoy) {
    const {texto, hasta, despues} = this.TRES_PAGOS;
    return this.tresPagosVigente(hoy)
      ? `Descuento en 3 pagos: ${texto}, hasta el ${hasta.split('-').reverse().slice(0, 2).join('/')}.` : despues;
  },
  /* WhatsApp de atención personalizada del local. */
  WHATSAPP: ['541128963629', '541123477515'],
  /* Datos del local. */
  LOCAL: {
    direccion: 'Almirante Brown 3091, Villa Ballester (entre Artigas y Agüer)',
    horarios: 'Lunes a viernes de 9:30 a 13:30 y de 15:30 a 19:30. Sábados de 10 a 14.',
    mapa: 'https://maps.app.goo.gl/UkL2oTv5u8oP5boS9'
  }
};
