/**
 * Português (Brasil). Traducción parcial **a propósito**: lo que falta cae a
 * inglés, nunca a español. `cobertura()` dice cuánto hay y la prueba de
 * cobertura lo vigila. Completar = añadir claves, sin tocar código.
 */
import type { Clave } from '../claves.ts';

export const pt: Partial<Record<Clave, string>> = {
  'meta.title': 'Klinario Replay — replay manual, diário e licença offline',
  'meta.desc':
    'Replay manual do mercado, diário de operações e licença. 100 % no seu aparelho, sem conta e sem internet.',
  'meta.ogTitle': 'Klinario Replay — pratique offline',
  'meta.ogDesc':
    'Replay manual, diário de operações e sem conta: funciona sem internet e não envia nada para nenhum servidor.',

  'head.sub': 'tudo local · sem conexão',
  'head.cambiarActivo': 'Trocar de ativo',
  'head.replay': 'Replay manual',
  'head.diario': 'Diário de operações',
  'head.importar': 'Importar CSV',

  'hero.title': 'O mercado,\nna sua mão.',
  'hero.lead': 'Replay profissional, diário e licença. Tudo no seu aparelho, sem servidores.',
  'hero.cargar': 'Carregar ativo',
  'hero.abrir': 'Abrir gráfico',
  'hero.verGrafico': 'Ver gráfico',
  'hero.chipLocal': '100 % local',
  'hero.chipOffline': 'Sem conexão',
  'hero.chipReplay': 'Replay manual',
  'hero.sinActivo': 'Nenhum ativo carregado',

  'sub.activo': '{n} velas {tf} · {desde} → {hasta}',
  'empty.title': 'Seu gráfico, sem internet',
  'empty.lead':
    'Carregue seus arquivos .csv.gz ou .csv, um de cada vez ou vários juntos. Tudo fica neste aparelho: nada é enviado para nenhum servidor.',
  'empty.elegir': 'Escolher arquivos',
  'empty.li1': 'São importados uma única vez e ficam guardados no celular.',
  'empty.li2': 'Você pode carregar vários ativos e trocar entre eles pelo nome.',
  'empty.li3': 'A temporalidade base (M1, M5, H4…) é detectada do próprio arquivo.',
  'empty.li4': 'SL, TP e entradas sempre à mão.',
  'empty.leyendo': 'Lendo…',

  'diario.title': 'Diário',
  'diario.lead': 'Seu diário de operações.',
  'diario.abrir': 'Abrir diário',
  'coach.kicker': 'Coach',
  'biblio.title': 'Biblioteca',
  'biblio.lead': 'Seus ativos guardados.',
  'biblio.abrir': 'Abrir biblioteca',


  'pago.boton': 'Assinatura',
  'pago.titulo': 'Assinatura',
  'pago.planesTitulo': 'Escolha seu plano. Preço por mês.',
  'pago.mes': 'mês',
  'pago.comprar': 'Comprar',
  'pago.pulsoDesc': 'Conta papel completa e exportação do diário.',
  'pago.precisionDesc': 'Tudo do Pulso, mais o coach.',
  'pago.arsenalDesc': 'Tudo do Precisão, mais script e ponte MT5.',
  'pago.creando': 'Criando a ordem de pagamento…',
  'pago.abierta': 'Pagamento aberto no navegador. Volte aqui ao terminar.',
  'pago.error': 'Não foi possível criar a ordem de pagamento. Tente de novo.',
  'pago.sinPlanes': 'Nenhum plano disponível no momento.',
  'pago.sinCuenta': 'Para comprar, você precisa de uma conta: entre com seu e-mail ou sua passkey e volte aqui.',
  'pago.sinServidor': 'O pagamento não está disponível nesta versão.',

  'ajustes.title': 'Ajustes',
  'ajustes.lead': 'Configuração da conta.',
  'ajustes.idioma': 'Idioma',
  'ajustes.idiomaAyuda': 'Guardado neste aparelho. Não é enviado a nenhum servidor.',

  'nav.inicio': 'Início',
  'nav.grafico': 'Gráfico',
  'nav.diario': 'Diário',
  'nav.biblioteca': 'Biblioteca',
  'nav.mas': 'Mais',
  'nav.principal': 'Navegação principal',

  'ops.capital': 'Capital inicial',
  'ops.exportar': 'Exportar JSON',
  'ops.borrar': 'Apagar diário',
  'ops.vacio': 'Ainda não há operações fechadas.',
  'ops.cierra': 'Feche a operação para que ela entre no diário.',
  'ops.confirmarBorrar': 'Apagar todo o diário de operações?',

  'lib.titulo': 'Ativos',
  'lib.cerrar': 'Fechar',
  'lib.vacia': 'Você ainda não importou nenhum ativo.',
  'lib.descargar': 'Baixar dados',
  'lib.importar': 'Importar arquivos',
  'lib.mt5': 'Conectar MT5',
  'lib.vaciar': 'Apagar tudo',
  'lib.borrarUno': 'Apagar {symbol} do celular? Os arquivos podem ser importados de novo.',
  'lib.borrarTodo': 'Apagar todos os ativos e o diário deste celular?',

  'dl.titulo': 'Baixar dados',
  'dl.buscarPlaceholder': 'Buscar ativo (EURUSD, BTC…)',
  'dl.buscar': 'Buscar',
  'dl.pie': '30 dias de velas M1, guardados no celular.',
  'dl.sinFuente': 'Nenhuma fonte disponível para baixar.',
  'dl.sinResultados': 'Nenhum ativo corresponde à busca.',
  'dl.errorFuente': 'Não foi possível consultar a fonte.',
  'dl.descargando': 'Baixando {symbol}…',
  'dl.guardado': '{symbol} guardado na biblioteca.',
  'dl.modoLectura': 'Modo leitura: você não pode baixar dados.',

  'coach.sinVeredicto': 'Ainda não há amostra suficiente para um veredito.',
  'corp.errDividendo': 'Dividendo não pode ser negativo.',
  'mt5.probando': 'Testando a ponte...',
  'mt5.buscando': 'Buscando...',

  'card.grafico': 'Seu gráfico',
  'card.sinActivo': 'Nenhum ativo carregado',
  'card.verGrafico': 'Ver gráfico',
  'card.verDiario': 'Ver diário',
  'card.abrirAjustes': 'Abrir ajustes',
  'card.fuentes': 'Fontes disponíveis: {n}',
  'cmdk.activo': 'Ativo',
  'card.diario': 'Diário de operações',
  'card.sinOperaciones': 'Sem operações',
  'card.biblioteca': 'Biblioteca de ativos',
  'card.descargar': 'Baixar dados',
  'card.descargarBoton': 'Baixar',
  'card.ajustes': 'Ajustes',

  'cmdk.placeholder': 'Buscar seção ou ativo…',
  'cmdk.aria': 'Busca rápida',

  'lp.copiado': 'Copiado',
  'lp.miCodigo': 'Meu código',
  'lp.copiarCodigo': 'Copiar código',
  'lp.compartir': 'Compartilhar link',
  'lp.cerrar': 'Fechar',
  'lp.sinCodigo': 'Você ainda não tem código: ele é atribuído ao comprar com um indicador.',

  'share.titulo': 'Compartilhe seu código',
  'share.texto':
    'Estou usando o Klinario Replay para praticar. Com meu código {codigo} você ganha dias extras na compra: {url}',
};
