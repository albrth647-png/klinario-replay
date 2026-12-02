/**
 * English. Tipado como `Record<Clave, string>`: si `es.ts` gana una cadena y
 * aquí falta, **no compila**. Ese es el seguro contra la traducción a medias.
 *
 * No es una traducción literal: se redacta como texto propio en inglés, con
 * los mismos hechos (7 días de prueba, 10 USDT de mínimo, modo lectura…).
 */
import type { Clave } from './claves.ts';

export const en: Record<Clave, string> = {
  // ------------------------------------------------------------ metadatos
  'meta.title': 'Klinario Replay — offline manual replay, journal and license',
  'meta.desc':
    'Manual market replay, trade journal and license. 100% on your device, no account, no internet needed.',
  'meta.ogTitle': 'Klinario Replay — practise offline',
  'meta.ogDesc':
    'Manual replay, trade journal and no account: it works offline and uploads nothing to any server.',

  // ---------------------------------------------------------------- cabecera
  'head.sub': 'all local · offline',
  'head.cambiarActivo': 'Switch instrument',
  'head.replay': 'Manual replay',
  'head.diario': 'Trade journal',
  'head.licencia': 'License',
  'head.importar': 'Import CSV',

  // -------------------------------------------------------------------- pwa
  'pwa.actualizacion': 'New version available',
  'pwa.actualizar': 'Update',
  'pwa.actualizando': 'Updating…',

  // -------------------------------------------------------------------- home
  'hero.title': 'The market,\nin your hands.',
  'hero.lead': 'Professional replay, journal and license. All on your device, no servers.',
  'hero.cargar': 'Load instrument',
  'hero.abrir': 'Open chart',
  'hero.verGrafico': 'View chart',
  'hero.chipLocal': '100% local',
  'hero.chipOffline': 'Works offline',
  'hero.chipReplay': 'Manual replay',
  'hero.sinActivo': 'No instrument loaded',

  // ------------------------------------------------------------- gráfico vacío
  'sub.activo': '{n} {tf} bars · {desde} → {hasta}',
  'empty.title': 'Your chart, without internet',
  'empty.lead':
    'Load your .csv.gz or .csv files, one at a time or several together. Everything stays on this device: nothing is uploaded to any server.',
  'empty.elegir': 'Choose files',
  'empty.li1': 'They are imported once and stay on your phone.',
  'empty.li2': 'You can load several instruments and switch between them from the name.',
  'empty.li3': 'The base timeframe (M1, M5, H4…) is read from the file itself.',
  'empty.li4': 'SL, TP and entries always by hand.',
  'empty.leyendo': 'Reading…',

  // ------------------------------------------------------------------ diario
  'diario.title': 'Journal',
  'diario.lead': 'Your trade journal.',
  'diario.abrir': 'Open journal',
  'coach.kicker': 'Coach',

  // -------------------------------------------------------------- biblioteca
  'biblio.title': 'Library',
  'biblio.lead': 'Your saved instruments.',
  'biblio.abrir': 'Open library',

  // ---------------------------------------------------------------- licencia
  'lic.title': 'License',
  'lic.kicker': 'Your license',
  'lic.comprobando': 'Checking…',
  'lic.lead': 'All local, no servers.',
  'lic.gestionar': 'Manage license',
  'lic.li1': '7-day trial with every feature.',
  'lic.li2': 'Payment in USDT over TRC-20 or BEP-20.',
  'lic.li3': 'When it expires, read-only mode: your data stays on your phone.',

  // ----------------------------------------------------------------- ajustes
  'ajustes.title': 'Settings',
  'ajustes.lead': 'Account settings.',
  'ajustes.idioma': 'Language',
  'ajustes.idiomaAyuda': 'Saved on this device. Never sent to a server.',

  // ------------------------------------------------------------- navegación
  'nav.inicio': 'Home',
  'nav.grafico': 'Chart',
  'nav.diario': 'Journal',
  'nav.biblioteca': 'Library',
  'nav.mas': 'More',
  'nav.principal': 'Main navigation',

  // ------------------------------------------------------- diario (modal ops)
  'ops.capital': 'Starting capital',
  'ops.exportar': 'Export JSON',
  'ops.borrar': 'Delete journal',
  'ops.instrumento': 'Instrument',
  'ops.sesion': 'Session',
  'ops.ajusta': 'Match these values to your broker. Spread, slippage and commission are deducted on close. Changing the session rebuilds the chart.',
  'ops.loteMin': 'Min. lot',
  'ops.comision': 'Commission',
  'stat.rentab': 'Return',
  'stat.aciertos': 'Win rate',
  'stat.pf': 'Profit factor',
  'stat.rMedio': 'Avg R',
  'stat.racha': 'Best streak',
  'spec.tick': 'Tick',
  'spec.multiplicador': 'Multiplier',
  'spec.loteMin': 'Min. lot',
  'spec.spread': 'Spread',
  'spec.comision': 'Commission',
  'spec.desliz': 'Slippage (ticks)',
  'ses.forex': '24/5 (forex)',
  'ses.equityUs': 'US RTH',
  'ses.equityEu': 'EU RTH',
  'dl.buscando': 'Searching…',
  'ops.capitalStat': 'Capital',
  'ops.sinCambioUno':
    '{n} trade without an exchange rate: it is added 1:1. Enter the rate above so net and drawdown are real.',
  'ops.sinCambioVarios':
    '{n} trades without an exchange rate: they are added 1:1. Enter the rate above so net and drawdown are real.',
  'ops.cierra': 'Close the trade so it lands in the journal.',
  'ops.vacio': 'No closed trades yet.',
  'ops.confirmarBorrar': 'Delete the whole trade journal?',

  // ---------------------------------------------------------- ajustes corporativos
  'corp.titulo': 'Corporate actions · optional',
  'corp.tipo': 'Action type',
  'corp.fecha': 'Action date',
  'corp.valor': 'Action value',
  'corp.placeholderValor': 'ratio / amount / gap',
  'corp.anadir': 'Add',
  'corp.quitar': 'Remove {etiqueta}',
  'corp.ayuda':
    'They apply to the next file you import. Split: ratio (2 = 2:1). Dividend: amount per share. Rollover: price gap between contracts.',
  'corp.split': 'Split',
  'corp.dividendo': 'Dividend',
  'corp.rollover': 'Rollover',
  'corp.errFecha': 'Enter a valid date for the action.',
  'corp.errValor': 'Enter a numeric value for the action.',
  'corp.errRatio': 'The split ratio must be greater than 0.',
  'corp.errDividendo': 'The dividend cannot be negative.',
  'corp.errRollover': 'The rollover gap cannot be 0.',

  // ------------------------------------------------------ biblioteca (modal lib)
  'lib.titulo': 'Instruments',
  'lib.cerrar': 'Close',
  'lib.vacia': 'You have not imported any instrument yet.',
  'lib.descargar': 'Download data',
  'lib.importar': 'Import files',
  'lib.mt5': 'Connect MT5',
  'lib.vaciar': 'Wipe everything',
  'lib.borrarUno': 'Delete {symbol} from this phone? You can import the files again.',
  'lib.borrarTodo': 'Delete every instrument and the journal from this phone?',
  'lib.borrarAria': 'Delete {symbol}',
  'lib.uno': '{n} saved instrument',
  'lib.varios': '{n} saved instruments',

  // ----------------------------------------------------------- descarga
  'dl.titulo': 'Download data',
  'dl.buscarPlaceholder': 'Search instrument (EURUSD, BTC…)',
  'dl.buscar': 'Search',
  'dl.pie': '30 days of M1 bars, saved on your phone.',
  'dl.soloPersonal': 'personal use only, no resale',
  'dl.comercial': 'commercial use allowed',
  'dl.fuente': 'Source: {nombre} · {uso}',
  'dl.sinFuente': 'No source available for download.',
  'dl.sinResultados': 'No instrument matches the search.',
  'dl.errorFuente': 'Could not reach the source.',
  'dl.descargando': 'Downloading {symbol}…',
  'dl.velas': '{symbol}: {n} bars…',
  'dl.listo': '{symbol}: {n} bars from {dias} days',
  'dl.guardado': '{symbol} saved to the library.',
  'dl.modoLectura': 'Read-only mode: you cannot download data.',

  // ------------------------------------------------------- puente MT5
  'mt5.titulo': 'Connect MT5',
  'mt5.ayuda': 'The MT5 bridge runs on your PC. Start it with:',
  'mt5.inversor': '💡 Use the investor password (read-only) for safety.',
  'mt5.probar': 'Test connection',
  'mt5.probando': 'Testing the bridge...',
  'mt5.buscando': 'Searching...',
  'mt5.puenteOk': '✅ Bridge available. Not connected to the broker.',
  'mt5.puenteError': '❌ The bridge returned an error.',
  'mt5.puenteCaido': '❌ Could not reach the bridge. Is it running?',
  'mt5.faltanCampos': 'Fill in every field.',
  'mt5.conectando': 'Connecting to the broker...',
  'mt5.conectado': '✅ Connected to {cuenta}. Currency: {moneda}',
  'mt5.buscarPlaceholder': 'Search symbol (e.g. EUR, XAU, US30)',
  'mt5.selecciona': 'Search and pick the symbols you want to download.',
  'mt5.sinSimbolos': 'No symbols found.',
  'mt5.encontrados': '{n} symbols found.',
  'mt5.eligeUno': 'Pick at least one symbol.',
  'mt5.descargando': 'Downloading M1 for {n} symbol(s)...',
  'mt5.descargandoUno': 'Downloading...',
  'mt5.velas': '{n} bars...',
  'mt5.listo': '✅ {n} bars from 30 days',
  'mt5.descargarSel': 'Download selected',
  'mt5.guardado': 'MT5 data saved. Pick the instrument in the library.',

  // -------------------------------------------------------------- coach
  'coach.muestraCorta': 'No closed trades yet: the coach will analyze your first one.',
  'coach.resumen': '{n} closed trades · confidence {confianza}.',
  'coach.resumenUno': '{n} closed trade · confidence {confianza}.',
  'coach.confianzaOrientativa': 'indicative',
  'coach.confianzaProvisional': 'provisional',
  'coach.confianzaRazonable': 'reasonable',
  'coach.confianzaConsolidada': 'consolidated',
  'coach.fraseInferidaTodas':
    'It explains {explicadas} of {total} trades with the first touch of your {dibujo}. No trade is left unexplained.',
  'coach.fraseInferidaResto':
    'It explains {explicadas} of {total} trades with the first touch of your {dibujo}. The other {resto} are not explained by any of your drawings.',
  'coach.fraseInferidaRestoUno':
    'It explains {explicadas} of {total} trades with the first touch of your {dibujo}. The other trade is not explained by any of your drawings.',
  'coach.dibujoTend': 'trend line',
  'coach.dibujoCana': 'channel',
  'coach.dibujoHori': 'support or resistance',
  'coach.dibujoRang': 'range',
  'coach.dibujoAban': 'fan',
  'coach.lecturaGanadas': 'You won {ganadas} of your last {total} closed trades.',
  'coach.lecturaGanadasUna': 'You won {ganadas} of your only closed trade.',
  'coach.lecturaEmpatadas':
    'You won {ganadas} of your last {total} closed trades: the result is tied.',
  'coach.accionMantener': 'Keep the rule and keep logging to consolidate the sample.',
  'coach.accionRevisar': 'Review the biggest losses in the journal and note what they had in common.',
  'coach.accionMasMuestra': 'You need more sample before changing the rule.',
  'coach.accionPrimera': 'The coach will analyse your first trade as soon as you close it.',
  'coach.accionFaltan': 'Close {n} more trade(s) so the coach can analyse your rule.',
  'coach.sinVeredicto': 'Not enough of a sample for a verdict yet.',
  'coach.sinDibujos': 'Draw the line you use to enter and come back.',
  'coach.sinDibujosEstado': 'No drawings to analyse.',
  'coach.sinRegla': 'I could not infer a rule from your drawings.',
  'coach.sinParametros': 'The grid did not produce enough trades.',
  'coach.estadoValida': 'The rule holds out of sample.',
  'coach.estadoFragil': 'It works, but it depends on the exact moment.',
  'coach.estadoOrientativo': 'Indicative: there is no out-of-sample proof yet.',
  'coach.estadoNoConcluyente': 'Inconclusive: not enough sample or confidence.',
  'coach.estadoDescartada': 'Discarded: it fails the validation gates.',
  'coach.otros': 'Other findings',
  'coach.nuevo': 'New',
  'coach.focoSinDibujosTitulo': 'Missing the drawing you use to enter',
  'coach.focoSinReglaTitulo': 'I still cannot infer your rule',
  'coach.focoSinParametrosTitulo': 'The rule needs more sample',
  'coach.focoRefuerzoTitulo': 'This is working',
  'coach.focoRefuerzoTexto': 'The rule holds with the current sample. Keep the process and log the next trade.',
  'coach.focoAccionDatos': 'Complete this data and come back: without it I cannot analyze.',
  'coach.focoAccionRiesgo': 'Review the trades on this card before changing the rule.',
  'coach.focoAccionRevisar': 'Open the trades on this card and compare what you did with what you planned.',
  'coach.focoAccionRefuerzo': 'Keep going and log the next trade to confirm.',
  'coach.feedbackUtil': 'Useful',
  'coach.feedbackNoUtil': 'Not useful',
  'coach.feedbackYaSabia': 'Already knew',
  'coach.intencionEstado': 'Declared plan: {r}:1 risk · {n} trades.',
  'coach.intencionEstadoFlecha': 'Declared plan: arrow zone and direction · {n} trades.',
  'coach.intencionValida':
    'Your declared plan held: the target came before the stop in {ok} of {n} trades.',
  'coach.intencionDescartada':
    'Your declared plan did not hold: the stop came first in {stop} of {n} trades; the target, in {ok}.',
  'coach.intencionCorta':
    'I cannot check your declared plan yet: {n} trades match the entry (minimum 5).',
  'coach.intencionFlecha': 'Your {n} trades fall in the arrow zone and direction.',
  'coach.intencionStop': 'In {n} trades the real stop was tighter than the drawn one.',
  'coach.intencionAccion': 'Keep the declared stop and log the next trade.',
  'coach.intencionAccionRevisar': 'Review the trades that did not respect the declared stop.',
  'coach.exportar': 'Export report',
  'coach.velas': '{n} bars',
  'coach.velasUno': '{n} bar',
  'coach.reglaPips': 'Pip ruler',
  'coach.exportarSin': 'You need an analysis with a verdict to export.',
  'coach.exportarListo': 'Report exported.',
  'coach.exportarPdf': 'If the browser blocked the tab, use the downloaded image.',
  'coach.informe.pie':
    'This is not a prediction: it is what your rule did across {n} trades of history.',
  'coach.informe.pieUno':
    'This is not a prediction: it is what your rule did across {n} trade of history.',
  'coach.informe.operaciones': '{n} trades',
  'coach.informe.operacionesUno': '{n} trade',
  'coach.informe.toquesUno': 'Drawing touch: bar {barras}.',
  'coach.informe.toques': 'Drawing touches: {n} · bars {barras}.',
  'coach.informe.media': 'Average result: {r}R per trade',
  'coach.informe.ganancia': 'For every 100 you lose, you gain {n}',
  'hallazgo.H-01.titulo': 'Your line does not pass where price did',
  'hallazgo.H-01.texto':
    'I saw the line drift {distancia} from the points it claims to touch.\nI measured that drift across {n} trades.\nI suggest moving the line to the real extremes and testing again.',
  'hallazgo.H-01.textoUno':
    'I saw the line drift {distancia} from the points it claims to touch.\nI measured that drift across {n} trade.\nI suggest moving the line to the real extremes and testing again.',
  'hallazgo.H-02.titulo': 'Your stop takes you out too early',
  'hallazgo.H-02.texto':
    'I saw the stop sitting {distancia} from entry.\nI measured {n} winning trades with that margin.\nI suggest giving it more room, just behind the last pivot, and comparing.',
  'hallazgo.H-03.titulo': 'You exit before the move completes',
  'hallazgo.H-03.texto':
    'I saw price run {recorrido}R in your favour on average.\nI measured that you capture {captura}% of that run.\nI suggest testing a further exit and measuring the difference.',
  'hallazgo.H-04.titulo': 'It wins where you looked, loses where you did not',
  'hallazgo.H-04.texto':
    'I saw {is}R per trade in the calibration stretch.\nI measured {oos}R in the stretch not used to choose.\nI suggest not trusting this rule until the new stretch agrees.',
  'hallazgo.H-05.titulo': 'Costs eat the edge',
  'hallazgo.H-05.texto':
    'I saw {bruta}R per trade before costs.\nI measured {neta}R after spread, slippage and commission.\nI suggest adjusting the target or frequency before trading it.',
  'hallazgo.H-06.titulo': 'Two points do not hold a line',
  'hallazgo.H-06.texto':
    'I saw a line drawn with only two touches.\nI measured that it explains {cobertura}% of your entries.\nI suggest adding a real third touch and drawing it again.',
  'hallazgo.H-07.titulo': 'You enter better on the first touch',
  'hallazgo.H-07.texto':
    'I saw the first touch beat the breakout by {diferencia}R.\nI measured both entries on the same line.\nI suggest keeping the touch and leaving the breakout for another drawing.',
  'hallazgo.H-08.titulo': 'Some trades have no drawing behind them',
  'hallazgo.H-08.texto':
    'I saw {n} of {total} trades your drawing does not explain.\nI measured that they fall outside the first touch.\nI suggest reviewing those entries: they are usually impulses.',
  'hallazgo.H-08.textoUno':
    'I saw {n} of {total} trade your drawing does not explain.\nI measured that it falls outside the first touch.\nI suggest reviewing that entry: they are usually impulses.',
  'hallazgo.H-09.titulo': 'Your stated target is not reached',
  'hallazgo.H-09.texto':
    'I saw {r1}R with a 1R exit versus {r2}R with 2R.\nI measured both on the same entry and stop.\nI suggest lowering the target or improving entry before demanding more.',
  'hallazgo.H-10.titulo': 'The result depends on the exact moment',
  'hallazgo.H-10.texto':
    'I saw {normal}R entering on the touch.\nI measured {retraso}R entering one bar later.\nI suggest not trading this rule if the edge disappears when you wait.',
  'hallazgo.H-11.titulo': 'There is nothing to fix',
  'hallazgo.H-11.texto':
    'I saw {ganancia} gained for every 100 lost across {n} trades.\nI measured the full history.\nI suggest leaving the rule alone: that is the finding.',
  'hallazgo.H-11.textoSinPerdidas':
    'I saw no losing trade in the history.\nI measured the full result.\nI suggest leaving the rule alone: that is the finding.',
  'hallazgo.H-11.textoUno':
    'I saw {ganancia} gained for every 100 lost across {n} trade.\nI measured the full history.\nI suggest leaving the rule alone: that is the finding.',
  'hallazgo.H-12.titulo': 'This is what you seem to be doing',
  'hallazgo.H-12.texto':
    'I saw {n} closed trades.\nI measured a sample that is still short.\nI suggest keeping a record before turning this into a conclusion.',
  'hallazgo.H-12.textoUno':
    'I saw {n} closed trade.\nI measured a sample that is still short.\nI suggest keeping a record before turning this into a conclusion.',
  'coach.detallePrueba': '{n} days left with every feature.',
  'coach.detalleLicencia': 'Valid until {fecha}.',
  'coach.detalleLectura': 'No replay, download, export or coach.',
  'coach.activa': 'License active',
  'coach.pruebaActiva': 'Trial active',
  'coach.sinDatos': 'No license data',
  'coach.todoLocal': 'All local, no servers.',
  'coach.prueba': 'Trial: {n} days left',
  'coach.licenciaHasta': 'License active until {fecha}',
  'coach.modoLecturaCorto': 'Read-only mode',
  'coach.detallePruebaDias': 'Days left with every feature: {n}.',
  'coach.modoLectura': 'Read-only mode: no replay, no download, no export, no coach.',

  // ------------------------------------------------------------ tarjetas home
  'card.grafico': 'Your chart',
  'card.sinActivo': 'No instrument loaded',
  'card.verGrafico': 'View chart',
  'card.diario': 'Trade journal',
  'card.operaciones': '{n} trades · {neto}',
  'card.sinOperaciones': 'No trades',
  'card.biblioteca': 'Instrument library',
  'card.descargar': 'Download data',
  'card.descargarBoton': 'Download',
  'card.licencia': 'License',
  'card.ajustes': 'Settings',
  'card.moneda': 'Account currency: {moneda}',
  'card.verDiario': 'View journal',
  'card.verLicencia': 'View license',
  'card.abrirAjustes': 'Open settings',
  'card.fuentes': 'Available sources: {n}',
  'cmdk.activo': 'Instrument',
  'card.velasListas': '{symbol} · {n} bars ready',

  // ------------------------------------------------------------ paleta (cmdk)
  'cmdk.placeholder': 'Search section or instrument…',
  'cmdk.aria': 'Quick search',
  'cmdk.inicioHint': 'Main screen',
  'cmdk.graficoHint': 'Your chart',
  'cmdk.diarioHint': 'Trade journal',
  'cmdk.bibliotecaHint': 'Saved instruments',
  'cmdk.licenciaHint': 'License status',
  'cmdk.ajustesHint': 'Settings',

  // ---------------------------------------------------------------- importación
  'imp.leyendo': 'Reading {nombre}{etiqueta}…',
  'imp.guardando': 'Saving {symbol} · {n} bars{etiqueta}…',
  'imp.sinDatos': 'There is nothing to save.',
  'imp.falloUno': '{ok} of {total} files imported. Failed: {error}',
  'imp.unaLinea': '{n} bars · {fuente}',
  'imp.varias': '{n} instruments saved',
  'imp.avisosUno': ' · {n} quality warning',
  'imp.avisosVarios': ' · {n} quality warnings',
  'imp.error': 'Import failed',
  'imp.csvIlegible': 'Could not read the CSV',

  // ------------------------------------------------------------- calidad CSV
  'q.huecoUno': '{n} gap',
  'q.huecos': '{n} gaps',
  'q.duplicadoUno': '{n} duplicate',
  'q.duplicados': '{n} duplicates',
  'q.invalidaUna': '{n} invalid bar',
  'q.invalidas': '{n} invalid bars',
  'q.desordenadas': 'dates out of order',
  'q.sinIncidencias': 'no issues',

  // ---------------------------------------------------------------- lectura
  'lectura.replay': 'Read-only mode: you cannot use the replay.',
  'lectura.exportar': 'Read-only mode: you cannot export.',
  'lectura.cargaActivo': 'Load an instrument to use the replay.',

  // ------------------------------------------------------------ licencia (ui.ts)
  'lp.titulo': 'License',
  'lp.plan': 'Plan',
  'lp.mesUno': '{plan} — {n} month ({dias} days)',
  'lp.meses': '{plan} — {n} months ({dias} days)',
  'lp.red': 'Network',
  'lp.bep20': 'BEP-20 (USDT) — recommended',
  'lp.trc20': 'TRC-20 (USDT)',
  'lp.direccion': 'Address',
  'lp.copiarDireccion': 'Copy address',
  'lp.copiado': 'Copied',
  'lp.monto': 'Exact amount',
  'lp.unidades': '{n} smallest units',
  'lp.miCodigo': 'My code',
  'lp.copiarCodigo': 'Copy code',
  'lp.compartir': 'Share link',
  'lp.tengo': 'I have a code',
  'lp.ayudaCodigo':
    'If someone gave you one, type it here and paste it next to the TXID: without the code the purchase cannot be attributed.',
  'lp.txidPlaceholder': '0x… (BEP-20) or 64-hex hash (TRC-20)',
  'lp.verificar': 'Verify payment',
  'lp.recuperar': 'Recover purchase',
  'lp.varios': 'I already paid (several TXIDs)',
  'lp.comprobante': 'Copy receipt',
  'lp.importar': 'Import .lic',
  'lp.cancelar': 'Cancel',
  'lp.pie': 'The trial lasts 7 days; after that, read-only mode.',
  'lp.cerrar': 'Close',
  'lp.comisionBep20':
    'BEP-20 network fee: you pay it (a few cents), it is not refunded. Finality in ~1 s.',
  'lp.comisionTrc20':
    'TRC-20 network fee: you pay it (higher), it is not refunded. Finality in ~1 min.',
  'lp.codigoInvalido': 'That code is not valid: check the letters and dashes.',
  'lp.codigoAnotado': 'Code saved: {codigo}. Paste it in the message next to the TXID.',
  'lp.sinCodigo': 'You have no code yet; reopen this screen.',
  'lp.noCopiar': 'Could not copy; select the code and copy it by hand.',
  'lp.enlaceCopiado': 'Link copied: paste it wherever you want to share it.',
  'lp.noCompartir': 'Could not share; copy the code by hand.',
  'lp.codigoRoto': 'The saved code is not valid; contact support.',
  'lp.comprobanteCopiado': 'Receipt copied. Send it to the seller together with the TXID.',
  'lp.esperandoTrc': 'Waiting for finality on TRON (~1 min)…',
  'lp.esperandoBep': 'Waiting for confirmation on BSC (~1 s)…',
  'lp.pagado': 'Payment confirmed. License active until {fecha}.',
  'lp.excedente':
    ' You paid {pagado} USDT ({esperado} expected); the excess is not refunded.',
  'lp.enviaComprobante':
    ' Copy the receipt and send it to the seller so they add the referral days.',
  'lp.cancelada': 'Verification cancelled. You can recover the purchase later.',
  'lp.errorVerificar': 'Verification failed',
  'lp.pegaTxid': 'Paste the payment TXID.',
  'lp.variosPrompt': 'Paste the TXIDs separated by commas or line breaks:',
  'lp.activados': 'Activated {ok}/{total}.',
  'lp.verificando': 'Verifying token…',
  'lp.importada':
    'License imported ({plan}): issued {emitida}, valid from {desde}, active until {hasta}.',
  'lp.equipo': 'Device: {equipo}.',
  'lp.portatil': 'laptop',
  'lp.pagoUno': '1 payment',
  'lp.pagos': '{n} payments',
  'lp.extra': ' Includes {n} referral days ({total} in total).',
  'lp.tokenInvalido': 'Invalid token',
  'lp.comprobando': 'Checking license…',
  'lp.relojAtras': 'Warning: the clock was turned back; the last known date was used.',
  'lp.pruebaDias': 'Trial active: {n} days left.',
  'lp.activaHasta': 'License active until {fecha}.',
  'lp.lectura': 'Read-only mode: no replay, no download, no export, no coach.',
  'lp.noLeer': 'Could not read the license.',
  'lp.pendiente': 'Pending: {txid}… ({red}, {plan})',
  'lp.atribuido': 'Code of the person who referred you: {codigo}.',
  'lp.quedaraHasta': 'It will stay active until {fecha}.',

  // ------------------------------------------------ referral commissions
  'rf.titulo': 'Referral commissions',
  'rf.sinAcumulado': 'No balance loaded yet: ask @klinario_admin for the file.',
  'rf.cargar': 'Load balance (.klrsnap)',
  'rf.usdt': 'Available {disponible} USDT · pending {pendiente} USDT · already paid {pagado} USDT.',
  'rf.dias': 'Days earned through referrals: {n}.',
  'rf.cobrar': 'How to get paid',
  'rf.telegramAntes': 'To collect your commissions, message',
  'rf.telegramDespues': ' on Telegram.',
  'rf.condicionesTitulo': 'Conditions to claim',
  'rf.condiciones':
    'You earn 20% of each friend’s first payment, once per person and only if they wrote your code next to the TXID. In days mode: 5 days per sale during the trial, capped at 45 per year. Payment is sent in BEP-20 USDT to your address once the balance reaches 10 USDT and it never expires; Klinario pays the network fee. There is no automatic payout: message @klinario_admin to claim it. Referring yourself does not count, and abuse detected before payment cancels that accrual.',
  'rf.cargado': 'Balance loaded and verified.',
  'rf.errorFormato': 'That file is not a balance file (.klrsnap).',
  'rf.errorFirma': 'The file is not authentic: the signature does not match.',
  'rf.errorCodigo': 'That balance belongs to another code; ask for yours.',
  'rf.errorIncoherente': 'The balance does not match its movements, so it is not shown.',
  'rf.errorLeer': 'The file could not be read.',

  // ----------------------------------------------------------- compartir
  'share.titulo': 'Share your code',
  'share.texto':
    "I'm using Klinario Replay to practise. With my code {codigo} you get extra days when you buy: {url}",
};
