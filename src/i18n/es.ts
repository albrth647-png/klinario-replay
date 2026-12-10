/**
 * Diccionario fuente (español). Es la única lista de claves que existe:
 * `Clave` se deriva de aquí y cualquier otro idioma está tipado contra ella,
 * así que una cadena nueva sin traducir rompe el build, no la app.
 *
 * Reglas de redacción (valen para todos los idiomas):
 * - Se escribe para el usuario, no para el código: los códigos de error
 *   (`CONTENIDO`, `venta_no_registrada`…) no se traducen nunca.
 * - Los parámetros van entre llaves: `{n}`, `{symbol}`. No se anidan frases.
 * - Nada de concatenar trozos traducidos: en alemán y en japonés el orden
 *   cambia y la frase se rompe. Cada mensaje es una cadena completa.
 */
export const es = {
  // ------------------------------------------------------------ metadatos
  'meta.title': 'Klinario Replay — replay manual y diario sin conexión',
  'meta.desc':
    'Replay manual del mercado y diario de operaciones. 100 % en tu dispositivo, sin cuenta y sin internet.',
  'meta.ogTitle': 'Klinario Replay — practica sin conexión',
  'meta.ogDesc':
    'Replay manual, diario de operaciones y sin cuenta: funciona sin internet y no sube nada a ningún servidor.',

  // ---------------------------------------------------------------- cabecera
  'head.sub': 'todo local · sin conexión',
  'head.cambiarActivo': 'Cambiar de activo',
  'head.replay': 'Replay manual',
  'head.diario': 'Diario de operaciones',
  'head.importar': 'Importar CSV',

  // ------------------------------------------------------- barra del gráfico
  'dock.aria': 'Herramientas del gráfico',
  'dock.mover': 'Mover barra de herramientas',
  'dock.replay': 'Replay',
  'dock.operar': 'Operar',
  'dock.script': 'Script',
  'dock.captura': 'Captura',
  'dock.coach': 'Coach',
  'dock.diario': 'Diario',
  'dock.capturaOk': 'Captura guardada.',

  // ------------------------------------------------------ panel de operaciones
  'trade.titulo': 'Nueva operación',
  'trade.vender': 'Vender',
  'trade.comprar': 'Comprar',
  'trade.capital': 'Capital',
  'trade.riesgo': 'Riesgo',
  'trade.stop': 'Stop loss',
  'trade.target': 'Take profit',
  'trade.lotaje': 'Lotaje',
  'trade.lotes': 'lotes',
  'trade.unidades': 'unidades',
  'trade.auto': 'Auto',
  'trade.beneficio': 'Beneficio',
  'trade.simulada': 'Cuenta simulada · la operación se registra en el diario.',
  'trade.sinDatos': 'Carga un activo para operar.',
  'trade.sinPrecio': 'El gráfico todavía no tiene precio de mercado.',
  'trade.errorCantidad': 'El lotaje debe ser mayor que cero.',
  'trade.errorNivelesCompra': 'En una compra, el stop loss va por debajo y el take profit por encima.',
  'trade.errorNivelesVenta': 'En una venta, el stop loss va por encima y el take profit por debajo.',
  'trade.error': 'No se pudo enviar: {detalle}',
  'trade.ok': 'Operación enviada al diario.',
  'trade.pips': 'pips',
  'trade.puntos': 'puntos',
  'trade.enviarCompra': 'Comprar {cantidad} {symbol}',
  'trade.enviarVenta': 'Vender {cantidad} {symbol}',
  'trade.riesgoRealMayor': 'El lote mínimo arriesga {real} en vez de {buscado}.',
  'trade.sinMargen': 'Aviso de margen: este lotaje necesita {necesita} y el libre es {libre}. Si envías, el papel puede rechazarlo.',
  'trade.tipo': 'Tipo de orden',
  'trade.tipoMercado': 'A mercado',
  'trade.tipoLimite': 'Límite',
  'trade.tipoStop': 'Stop',
  'trade.tipoStopLimite': 'Stop límite',
  'trade.precioObjetivo': 'Precio de la orden',
  'trade.precioStop': 'Precio activación',
  'trade.trailing': 'Trailing stop',
  'trade.ticks': 'ticks',
  'trade.errorPrecioObjetivo': 'Indica el precio de la orden (mayor que cero).',
  'trade.errorLimiteCompra': 'En una compra límite, el precio va por debajo del mercado.',
  'trade.errorLimiteVenta': 'En una venta límite, el precio va por encima del mercado.',
  'trade.errorStopCompra': 'En una compra stop, el precio va por encima del mercado.',
  'trade.errorStopVenta': 'En una venta stop, el precio va por debajo del mercado.',
  'trade.errorPrecioStop': 'Indica el precio de activación (mayor que cero).',
  'trade.errorStopLimiteCompra': 'En una compra stop límite, la activación supera el mercado y el límite va por encima o en la activación.',
  'trade.errorStopLimiteVenta': 'En una venta stop límite, la activación queda por debajo del mercado y el límite va por debajo o en la activación.',
  'trade.intencion': 'Intención (opcional)',
  'trade.setup': 'Setup',
  'trade.invalidacion': 'Invalidación',
  'trade.nota': 'Nota',
  'trade.cuenta': 'Cuenta simulada',
  'trade.cuentaSaldo': 'Saldo',
  'trade.cuentaEquity': 'Equity',
  'trade.cuentaPnl': 'P&L flotante',
  'trade.cuentaMargenUsado': 'Margen usado',
  'trade.cuentaMargenLibre': 'Margen libre',
  'trade.cuentaNivel': 'Nivel de margen',

  // -------------------------------------------------------------------- pwa
  'pwa.actualizacion': 'Nueva versión disponible',
  'pwa.actualizar': 'Actualizar',
  'pwa.actualizando': 'Actualizando…',

  // -------------------------------------------------------------------- home
  'hero.title': 'El mercado,\nen tus manos.',
  'hero.lead': 'Replay profesional y diario de operaciones. Todo en tu dispositivo.',
  'hero.cargar': 'Cargar activo',
  'hero.abrir': 'Abrir gráfico',
  'hero.verGrafico': 'Ver gráfico',
  'hero.chipLocal': '100 % local',
  'hero.chipOffline': 'Sin conexión',
  'hero.chipReplay': 'Replay manual',
  'hero.sinActivo': 'Sin activo cargado',

  // ------------------------------------------------------------- gráfico vacío
  'sub.activo': '{n} velas {tf} · {desde} → {hasta}',
  'empty.title': 'Tu gráfico, sin internet',
  'empty.lead':
    'Carga tus archivos .csv.gz o .csv, de uno en uno o varios a la vez. Todo se queda en este dispositivo: nada se sube a ningún servidor.',
  'empty.elegir': 'Elegir archivos',
  'empty.li1': 'Se importan una sola vez y quedan guardados en el móvil.',
  'empty.li2': 'Puedes cargar varios activos y cambiar entre ellos desde el nombre.',
  'empty.li3': 'La temporalidad base (M1, M5, H4…) se detecta del propio archivo.',
  'empty.li4': 'SL, TP y entradas siempre a mano.',
  'empty.leyendo': 'Leyendo…',

  // ------------------------------------------------------------------ diario
  'diario.title': 'Diario',
  'diario.lead': 'Tu diario de operaciones.',
  'diario.abrir': 'Abrir diario',
  'coach.kicker': 'Coach',

  // -------------------------------------------------------------- biblioteca
  'biblio.title': 'Biblioteca',
  'biblio.lead': 'Tus activos guardados.',
  'biblio.abrir': 'Abrir biblioteca',

  // ---------------------------------------------------------------- suscripción
  // ----------------------------------------------------------------- ajustes
  'ajustes.title': 'Ajustes',
  'ajustes.lead': 'Configuración de la cuenta.',
  'ajustes.idioma': 'Idioma',
  'ajustes.idiomaAyuda': 'Se guarda en este dispositivo. No se envía a ningún servidor.',

  // ------------------------------------------------------------- navegación
  'nav.inicio': 'Inicio',
  'nav.grafico': 'Gráfico',
  'nav.diario': 'Diario',
  'nav.biblioteca': 'Biblioteca',
  'nav.mas': 'Más',
  'nav.principal': 'Navegación principal',

  // ------------------------------------------------------- diario (modal ops)
  'ops.capital': 'Capital inicial',
  'ops.exportar': 'Exportar JSON',
  'ops.borrar': 'Borrar diario',
  'ops.instrumento': 'Instrumento',
  'ops.sesion': 'Sesión',
  'ops.ajusta': 'Ajusta los valores a tu bróker. Spread, deslizamiento y comisión se descuentan al cerrar. Cambiar la sesión rehace el gráfico.',
  'ops.loteMin': 'Lote mín.',
  'ops.comision': 'Comisión',
  'stat.rentab': 'Rentab.',
  'stat.aciertos': 'Aciertos',
  'stat.pf': 'Profit factor',
  'stat.rTotal': 'R total',
  'stat.rMedio': 'R medio',
  'stat.racha': 'Mejor racha',
  'spec.tick': 'Tick',
  'spec.multiplicador': 'Multiplicador',
  'spec.loteMin': 'Lote mín.',
  'spec.spread': 'Spread',
  'spec.comision': 'Comisión',
  'spec.desliz': 'Desliz. (ticks)',
  'ses.forex': '24/5 (forex)',
  'ses.equityUs': 'RTH EE. UU.',
  'ses.equityEu': 'RTH Europa',
  'dl.buscando': 'Buscando…',
  'ops.capitalStat': 'Capital',
  'ops.sinCambioUno':
    '{n} operación sin tipo de cambio: se suma 1:1. Escribe el cambio arriba para que el neto y el drawdown sean reales.',
  'ops.sinCambioVarios':
    '{n} operaciones sin tipo de cambio: se suman 1:1. Escribe el cambio arriba para que el neto y el drawdown sean reales.',
  'ops.cierra': 'Cierra la operación para que quede en el diario.',
  'ops.vacio': 'Todavía no hay operaciones cerradas.',
  'ops.confirmarBorrar': '¿Borrar todo el diario de operaciones?',

  // ---------------------------------------------------------- ajustes corporativos
  'corp.titulo': 'Ajustes corporativos · opcional',
  'corp.tipo': 'Tipo de ajuste',
  'corp.fecha': 'Fecha del ajuste',
  'corp.valor': 'Valor del ajuste',
  'corp.placeholderValor': 'ratio / importe / salto',
  'corp.anadir': 'Añadir',
  'corp.quitar': 'Quitar {etiqueta}',
  'corp.ayuda':
    'Se aplican al próximo archivo que importes. Split: ratio (2 = 2:1). Dividendo: importe por acción. Rollover: salto de precio entre contratos.',
  'corp.split': 'Split',
  'corp.dividendo': 'Dividendo',
  'corp.rollover': 'Rollover',
  'corp.errFecha': 'Indica una fecha válida para el ajuste.',
  'corp.errValor': 'Indica un valor numérico para el ajuste.',
  'corp.errRatio': 'El ratio del split debe ser mayor que 0.',
  'corp.errDividendo': 'El dividendo no puede ser negativo.',
  'corp.errRollover': 'El salto del rollover no puede ser 0.',

  // ------------------------------------------------------ biblioteca (modal lib)
  'lib.titulo': 'Activos',
  'lib.cerrar': 'Cerrar',
  'lib.vacia': 'Todavía no has importado ningún activo.',
  'lib.descargar': 'Descargar datos',
  'lib.importar': 'Importar archivos',
  'lib.mt5': 'Conectar MT5',
  'lib.vaciar': 'Vaciar todo',
  'lib.borrarUno': '¿Borrar {symbol} del móvil? Se pueden volver a importar los archivos.',
  'lib.borrarTodo': '¿Borrar todos los activos y el diario de este móvil?',
  'lib.borrarAria': 'Borrar {symbol}',
  'lib.uno': '{n} activo guardado',
  'lib.varios': '{n} activos guardados',

  // ----------------------------------------------------------- descarga
  'dl.titulo': 'Descargar datos',
  'dl.buscarPlaceholder': 'Buscar activo (EURUSD, BTC…)',
  'dl.buscar': 'Buscar',
  'dl.pie': '30 días de velas M1, guardados en el móvil.',
  'dl.soloPersonal': 'solo uso personal, sin reventa',
  'dl.comercial': 'uso comercial permitido',
  'dl.fuente': 'Fuente: {nombre} · {uso}',
  'dl.sinFuente': 'No hay fuente disponible para descargar.',
  'dl.sinResultados': 'Ningún activo coincide con la búsqueda.',
  'dl.errorFuente': 'No se pudo consultar la fuente.',
  'dl.descargando': 'Descargando {symbol}…',
  'dl.velas': '{symbol}: {n} velas…',
  'dl.listo': '{symbol}: {n} velas de {dias} días',
  'dl.guardado': '{symbol} guardado en la biblioteca.',
  // ------------------------------------------------------- puente MT5
  'mt5.titulo': 'Conectar MT5',
  'mt5.ayuda': 'El puente MT5 corre en tu PC. Arráncalo con:',
  'mt5.inversor': '💡 Usa la contraseña de inversor (solo lectura) por seguridad.',
  'mt5.probar': 'Probar conexión',
  'mt5.probando': 'Probando puente...',
  'mt5.buscando': 'Buscando...',
  'mt5.puenteOk': '✅ Puente disponible. No conectado al broker.',
  'mt5.puenteError': '❌ Puente respondió con error.',
  'mt5.puenteCaido': '❌ No se pudo conectar al puente. ¿Está corriendo?',
  'mt5.faltanCampos': 'Rellena todos los campos.',
  'mt5.conectando': 'Conectando al broker...',
  'mt5.conectado': '✅ Conectado a {cuenta}. Moneda: {moneda}',
  'mt5.buscarPlaceholder': 'Buscar símbolo (ej. EUR, XAU, US30)',
  'mt5.selecciona': 'Busca y selecciona los símbolos que quieres descargar.',
  'mt5.sinSimbolos': 'No se encontraron símbolos.',
  'mt5.encontrados': '{n} símbolos encontrados.',
  'mt5.eligeUno': 'Selecciona al menos un símbolo.',
  'mt5.descargando': 'Descargando M1 de {n} símbolo(s)...',
  'mt5.descargandoUno': 'Descargando...',
  'mt5.velas': '{n} velas...',
  'mt5.listo': '✅ {n} velas de 30 días',
  'mt5.guardado': 'Datos MT5 guardados. Elige el activo en la biblioteca.',
  'mt5.descargarSel': 'Descargar seleccionados',

  // -------------------------------------------------------------- coach
  'coach.muestraCorta': 'Sin operaciones cerradas todavía: el coach analizará la primera.',
  'coach.resumen': '{n} operaciones cerradas · confianza {confianza}.',
  'coach.resumenUno': '{n} operación cerrada · confianza {confianza}.',
  'coach.confianzaOrientativa': 'orientativa',
  'coach.confianzaProvisional': 'provisional',
  'coach.confianzaRazonable': 'razonable',
  'coach.confianzaConsolidada': 'consolidada',
  'coach.fraseInferidaTodas':
    'Explica {explicadas} de {total} operaciones con el primer toque a tu {dibujo}. No queda ninguna operación sin explicar.',
  'coach.fraseInferidaResto':
    'Explica {explicadas} de {total} operaciones con el primer toque a tu {dibujo}. Las otras {resto} no las explica ningún dibujo tuyo.',
  'coach.fraseInferidaRestoUno':
    'Explica {explicadas} de {total} operaciones con el primer toque a tu {dibujo}. La otra operación no la explica ningún dibujo tuyo.',
  'coach.dibujoTend': 'línea de tendencia',
  'coach.dibujoCana': 'canal',
  'coach.dibujoHori': 'soporte o resistencia',
  'coach.dibujoRang': 'rango',
  'coach.dibujoAban': 'abanico',
  'coach.lecturaGanadas': 'Ganaste {ganadas} de tus últimas {total} operaciones cerradas.',
  'coach.lecturaGanadasUna': 'Ganaste {ganadas} de tu única operación cerrada.',
  'coach.lecturaEmpatadas':
    'Ganaste {ganadas} de tus últimas {total} operaciones cerradas: el resultado está empatado.',
  'coach.accionMantener': 'Mantén la regla y sigue registrando para consolidar la muestra.',
  'coach.accionRevisar':
    'Revisa las pérdidas más grandes del diario y anota qué tenían en común.',
  'coach.accionMasMuestra': 'Necesitas más muestra antes de cambiar la regla.',
  'coach.accionPrimera': 'El coach analizará tu primera operación en cuanto la cierres.',
  'coach.accionFaltan':
    'Cierra {n} operación(es) más para que el coach pueda analizar tu regla.',
  'coach.sinVeredicto': 'Aún no hay muestra suficiente para un veredicto.',
  'coach.sinDibujos': 'Dibuja la línea que usas para entrar y vuelve.',
  'coach.sinDibujosEstado': 'Sin dibujos que analizar.',
  'coach.sinRegla': 'No he podido deducir una regla de tus dibujos.',
  'coach.sinParametros': 'La rejilla no generó operaciones suficientes.',
  'coach.estadoValida': 'La regla aguanta fuera de muestra.',
  'coach.estadoFragil': 'Funciona, pero depende del instante exacto.',
  'coach.estadoOrientativo': 'Orientativo: aún no hay fuera de muestra para confirmar.',
  'coach.estadoNoConcluyente': 'No concluyente: falta muestra o confianza.',
  'coach.estadoDescartada': 'Descartada: no supera las puertas de validación.',
  'coach.otros': 'Otros hallazgos',
  'coach.nuevo': 'Nuevo',
  'coach.focoSinDibujosTitulo': 'Falta el dibujo que usas para entrar',
  'coach.focoSinReglaTitulo': 'Aún no puedo deducir tu regla',
  'coach.focoSinParametrosTitulo': 'La regla necesita más muestra',
  'coach.focoRefuerzoTitulo': 'Esto está funcionando',
  'coach.focoRefuerzoTexto': 'La regla aguanta con la muestra actual. Mantén el proceso y registra la próxima operación.',
  'coach.focoAccionDatos': 'Completa este dato y vuelve: sin él no puedo analizar.',
  'coach.focoAccionRiesgo': 'Revisa las operaciones de esta tarjeta antes de cambiar la regla.',
  'coach.focoAccionRevisar': 'Abre las operaciones de esta tarjeta y compara lo que hiciste con lo que planeaste.',
  'coach.focoAccionRefuerzo': 'Sigue igual y registra la próxima para confirmar.',
  'coach.feedbackUtil': 'Útil',
  'coach.feedbackNoUtil': 'No útil',
  'coach.feedbackYaSabia': 'Ya lo sabía',
  'coach.intencionEstado': 'Plan declarado: riesgo {r}:1 · {n} operaciones.',
  'coach.intencionEstadoFlecha':
    'Plan declarado: zona y dirección de la flecha · {n} operaciones.',
  'coach.intencionValida':
    'Tu plan declarado aguantó: el objetivo llegó antes que el stop en {ok} de {n} operaciones.',
  'coach.intencionDescartada':
    'Tu plan declarado no aguantó: el stop llegó antes en {stop} de {n} operaciones; el objetivo, en {ok}.',
  'coach.intencionCorta':
    'Aún no puedo comprobar tu plan declarado: {n} operaciones coinciden con la entrada (mínimo 5).',
  'coach.intencionFlecha':
    'Tus {n} operaciones caen en la zona y la dirección de la flecha.',
  'coach.intencionStop': 'En {n} operaciones el stop real quedó más cerca que el dibujado.',
  'coach.intencionAccion': 'Mantén el stop declarado y registra la próxima.',
  'coach.intencionAccionRevisar':
    'Revisa las operaciones que no respetaron el stop declarado.',
  'coach.exportar': 'Exportar informe',
  'coach.velas': '{n} velas',
  'coach.velasUno': '{n} vela',
  'coach.reglaPips': 'Regla de pips',
  'coach.exportarSin': 'Necesitas un análisis con veredicto para exportar.',
  'coach.exportarListo': 'Informe exportado.',
  'coach.exportarPdf': 'Si el navegador bloqueó la pestaña, usa la imagen descargada.',
  'coach.informe.pie':
    'Esto no es una predicción: es lo que hizo tu regla en {n} operaciones de historia.',
  'coach.informe.pieUno':
    'Esto no es una predicción: es lo que hizo tu regla en {n} operación de historia.',
  'coach.informe.operaciones': '{n} operaciones',
  'coach.informe.operacionesUno': '{n} operación',
  'coach.informe.media': 'Resultado medio: {r}R por operación',
  'coach.informe.toquesUno': 'Toque del dibujo: barra {barras}.',
  'coach.informe.toques': 'Toques del dibujo: {n} · barras {barras}.',
  'coach.informe.ganancia': 'Por cada 100 que pierdes, ganas {n}',
  'hallazgo.H-01.titulo': 'Tu línea no pasa donde pasó el precio',
  'hallazgo.H-01.texto':
    'Vi que el trazo se separa {distancia} de los puntos que dice tocar.\nMedí esa desviación sobre {n} operaciones.\nPropongo mover la línea a los extremos reales y volver a probar.',
  'hallazgo.H-01.textoUno':
    'Vi que el trazo se separa {distancia} de los puntos que dice tocar.\nMedí esa desviación sobre {n} operación.\nPropongo mover la línea a los extremos reales y volver a probar.',
  'hallazgo.H-02.titulo': 'Tu stop te saca antes de tiempo',
  'hallazgo.H-02.texto':
    'Vi que el stop queda a {distancia} de la entrada.\nMedí {n} operaciones ganadoras con ese margen.\nPropongo darle más aire, justo detrás del último pivote, y comparar.',
  'hallazgo.H-03.titulo': 'Sales antes de que el movimiento se complete',
  'hallazgo.H-03.texto':
    'Vi que el precio llegó a avanzar {recorrido}R a tu favor de media.\nMedí que capturas el {captura} % de ese recorrido.\nPropongo probar una salida más lejana y medir la diferencia.',
  'hallazgo.H-04.titulo': 'Gana en el tramo que ya viste, pierde en el que no',
  'hallazgo.H-04.texto':
    'Vi {is}R por operación en el tramo de calibración.\nMedí {oos}R en el tramo que no se usó para elegir.\nPropongo no confiar en esta regla hasta que el tramo nuevo acompañe.',
  'hallazgo.H-05.titulo': 'Los costes se comen la ventaja',
  'hallazgo.H-05.texto':
    'Vi {bruta}R por operación antes de costes.\nMedí {neta}R después de spread, deslizamiento y comisión.\nPropongo ajustar el objetivo o la frecuencia antes de operarla.',
  'hallazgo.H-06.titulo': 'Dos puntos no sostienen una línea',
  'hallazgo.H-06.texto':
    'Vi una línea trazada con solo dos toques.\nMedí que explica el {cobertura} % de tus entradas.\nPropongo añadir un tercer toque real y volver a dibujarla.',
  'hallazgo.H-07.titulo': 'Entras mejor en el primer toque',
  'hallazgo.H-07.texto':
    'Vi que el primer toque supera a la ruptura por {diferencia}R.\nMedí ambas entradas sobre la misma línea.\nPropongo quedarte con el toque y dejar la ruptura para otro dibujo.',
  'hallazgo.H-08.titulo': 'Hay operaciones sin dibujo detrás',
  'hallazgo.H-08.texto':
    'Vi {n} de {total} operaciones que tu dibujo no explica.\nMedí que quedan fuera del primer toque.\nPropongo revisar esas entradas: casi siempre son impulsos.',
  'hallazgo.H-08.textoUno':
    'Vi {n} de {total} operación que tu dibujo no explica.\nMedí que queda fuera del primer toque.\nPropongo revisar esa entrada: casi siempre son impulsos.',
  'hallazgo.H-09.titulo': 'Tu objetivo declarado no se alcanza',
  'hallazgo.H-09.texto':
    'Vi {r1}R con una salida de 1R frente a {r2}R con 2R.\nMedí ambas sobre la misma entrada y stop.\nPropongo bajar el objetivo o mejorar la entrada antes de exigir más.',
  'hallazgo.H-10.titulo': 'El resultado depende del instante exacto',
  'hallazgo.H-10.texto':
    'Vi {normal}R entrando en el toque.\nMedí {retraso}R entrando una vela más tarde.\nPropongo no operar esta regla si el edge desaparece al esperar.',
  'hallazgo.H-11.titulo': 'No hay nada que arreglar',
  'hallazgo.H-11.texto':
    'Vi que ganas {ganancia} por cada 100 que pierdes en {n} operaciones.\nMedí el histórico completo.\nPropongo no tocar la regla: el hallazgo es dejarla como está.',
  'hallazgo.H-11.textoSinPerdidas':
    'Vi que no hay ninguna operación perdedora en el histórico.\nMedí el resultado completo.\nPropongo no tocar la regla: el hallazgo es dejarla como está.',
  'hallazgo.H-11.textoUno':
    'Vi que ganas {ganancia} por cada 100 que pierdes en {n} operación.\nMedí el histórico completo.\nPropongo no tocar la regla: el hallazgo es dejarla como está.',
  'hallazgo.H-12.titulo': 'Esto es lo que parece que haces',
  'hallazgo.H-12.texto':
    'Vi {n} operaciones cerradas.\nMedí una muestra todavía corta.\nPropongo seguir registrando antes de convertir esto en una conclusión.',
  'hallazgo.H-12.textoUno':
    'Vi {n} operación cerrada.\nMedí una muestra todavía corta.\nPropongo seguir registrando antes de convertir esto en una conclusión.',
  // ------------------------------------------------------------ tarjetas home
  'card.grafico': 'Tu gráfico',
  'card.sinActivo': 'Sin activo cargado',
  'card.verGrafico': 'Ver gráfico',
  'card.diario': 'Diario de operaciones',
  'card.operaciones': '{n} operaciones · {neto}',
  'card.sinOperaciones': 'Sin operaciones',
  'card.biblioteca': 'Biblioteca de activos',
  'card.referidos': 'Referidos',
  'card.descargar': 'Descargar datos',
  'card.descargarBoton': 'Descargar',
  'card.ajustes': 'Ajustes',
  'card.moneda': 'Moneda de cuenta: {moneda}',
  'card.verDiario': 'Ver diario',
  'card.abrirAjustes': 'Abrir ajustes',
  'card.fuentes': 'Fuentes disponibles: {n}',
  'cmdk.activo': 'Activo',
  'card.velasListas': '{symbol} · {n} velas listas',

  // ------------------------------------------------------------ paleta (cmdk)
  'cmdk.placeholder': 'Buscar sección o activo…',
  'cmdk.aria': 'Búsqueda rápida',
  'cmdk.inicioHint': 'Pantalla principal',
  'cmdk.graficoHint': 'Tu gráfico',
  'cmdk.diarioHint': 'Diario de operaciones',
  'cmdk.bibliotecaHint': 'Activos guardados',
  'cmdk.ajustesHint': 'Configuración',

  // ---------------------------------------------------------------- importación
  'imp.leyendo': 'Leyendo {nombre}{etiqueta}…',
  'imp.guardando': 'Guardando {symbol} · {n} velas{etiqueta}…',
  'imp.sinDatos': 'No hay datos que guardar.',
  'imp.falloUno': '{ok} de {total} archivos importados. Falló: {error}',
  'imp.unaLinea': '{n} velas · {fuente}',
  'imp.varias': '{n} activos guardados',
  'imp.avisosUno': ' · {n} aviso de calidad',
  'imp.avisosVarios': ' · {n} avisos de calidad',
  'imp.error': 'Error al importar',
  'imp.csvIlegible': 'No se pudo leer el CSV',

  // ------------------------------------------------------------- calidad CSV
  'q.huecoUno': '{n} hueco',
  'q.huecos': '{n} huecos',
  'q.duplicadoUno': '{n} duplicado',
  'q.duplicados': '{n} duplicados',
  'q.invalidaUna': '{n} vela inválida',
  'q.invalidas': '{n} velas inválidas',
  'q.desordenadas': 'fechas desordenadas',
  'q.sinIncidencias': 'sin incidencias',

  // ---------------------------------------------------------------- lectura
  'lectura.replay': 'Modo lectura: no puedes usar el replay.',
  'lectura.exportar': 'Modo lectura: no puedes exportar.',
  'lectura.cargaActivo': 'Carga un activo para usar el replay.',
  'dl.modoLectura': 'Modo lectura: no puedes descargar datos.',

  // ------------------------------------------------------------ referidos (ui.ts)
  'lp.copiado': 'Copiado',
  'lp.miCodigo': 'Mi código',
  'lp.copiarCodigo': 'Copiar código',
  'lp.compartir': 'Compartir enlace',
  'lp.cerrar': 'Cerrar',
  'lp.sinCodigo': 'Todavía no tienes código; vuelve a abrir esta pantalla.',
  'lp.noCopiar': 'No se pudo copiar; selecciona el código y cópialo a mano.',
  'lp.enlaceCopiado': 'Enlace copiado: pégalo donde quieras compartirlo.',
  'lp.noCompartir': 'No se pudo compartir; copia el código a mano.',
  'lp.codigoRoto': 'El código guardado no es válido; avisa a soporte.',
  'lp.verificando': 'Verificando token…',
  // ------------------------------------------------ comisiones por referidos
  'rf.titulo': 'Comisiones por referidos',
  'rf.sinAcumulado': 'Aún no hay acumulado cargado: pídele el archivo a @klinario_admin.',
  'rf.cargar': 'Cargar acumulado (.klrsnap)',
  'rf.usdt': 'Disponible {disponible} USDT · en espera {pendiente} USDT · ya cobrado {pagado} USDT.',
  'rf.dias': 'Días ganados por referidos: {n}.',
  'rf.cobrar': 'Cómo cobrar',
  'rf.telegramAntes': 'Para cobrar tus comisiones, escribe por Telegram a',
  'rf.telegramDespues': '.',
  'rf.condicionesTitulo': 'Condiciones para reclamar',
  'rf.condiciones':
    'Se paga el 20 % del primer pago de cada amigo, una sola vez por persona y solo si escribió tu código junto al TXID. En modo días: 5 días por venta durante la prueba, con tope de 45 al año. El pago va en USDT BEP-20 a tu dirección cuando el acumulado llega a 10 USDT y no caduca; la comisión de red la paga Klinario. No hay cobro automático: escríbele a @klinario_admin para reclamarlo. Recomendarte a ti mismo no cuenta y un abuso detectado antes del pago anula ese devengo.',
  'rf.cargado': 'Acumulado cargado y verificado.',
  'rf.errorFormato': 'El archivo no tiene el formato de acumulado (.klrsnap).',
  'rf.errorFirma': 'El archivo no es auténtico: la firma no coincide.',
  'rf.errorCodigo': 'Ese acumulado es de otro código; pide el tuyo.',
  'rf.errorIncoherente': 'El acumulado no cuadra con sus movimientos; no se muestra.',
  'rf.errorLeer': 'No se pudo leer el archivo.',
  'rf.avisar': 'Avisar a {usuario} por Telegram',
  'rf.avisarImportar': 'No puedo importar: avisar a {usuario}',
  'rf.pedirAcumulado': 'Pedir mi acumulado',
  'rf.ayuda': 'Ayuda por Telegram',

  // --------------------------------------------------------------- script
  'script.kicker': 'Script',
  'script.sinAplicar': 'Sin aplicar',
  'script.abrir': 'Abrir script',
  'script.cerrar': 'Cerrar script',
  'script.lead': 'Pega el JSON del script de 8 campos y aplícalo sobre este replay.',
  'script.placeholder': 'Pega aquí el JSON del script',
  'script.ejemplo': 'Ejemplo',
  'script.aplicar': 'Aplicar',
  'script.quitar': 'Quitar',
  'script.sinDatos': 'Carga un activo antes de aplicar el script.',
  'script.aplicado': 'Aplicado sobre {n} velas',
  'script.resumen': '{n} operaciones · aciertos {aciertos} · R medio {r} · PF {pf}',
  'script.error': 'No se pudo aplicar: {detalle}',
  'script.sinOperaciones': 'Aplicado, pero sin operaciones: revisa el disparador o la caducidad.',
  'script.descartada': '{id} descartada · {motivo}',
  'script.trade.stop': 'stop',
  'script.trade.objetivo': 'objetivo',
  'script.trade.caducidad': 'caducidad',
  // ----------------------------------------------------------- compartir
  'share.titulo': 'Comparte tu código',
  'share.texto':
    'Estoy usando Klinario Replay para practicar. Con mi código {codigo} te dan días extra al comprar: {url}',
} as const;
