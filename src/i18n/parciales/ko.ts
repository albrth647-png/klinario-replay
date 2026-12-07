/** 한국어 — traducción parcial: lo que falte cae a inglés, nunca a español. */
import type { Clave } from '../claves.ts';

export const ko: Partial<Record<Clave, string>> = {
  'meta.title': 'Klinario Replay — 오프라인 수동 리플레이, 매매 일지, 라이선스',
  'meta.desc':
    '수동 시장 리플레이, 매매 일지, 라이선스. 모두 기기 안에서 처리됩니다. 계정도 인터넷도 필요 없습니다.',
  'meta.ogTitle': 'Klinario Replay — 오프라인 연습',
  'meta.ogDesc': '수동 리플레이, 매매 일지, 계정 불필요. 오프라인에서 작동하며 어디에도 전송하지 않습니다.',

  'head.sub': '모두 기기 안 · 오프라인',
  'head.cambiarActivo': '종목 전환',
  'head.replay': '수동 리플레이',
  'head.diario': '매매 일지',
  'head.importar': 'CSV 가져오기',

  'hero.title': '시장을,\n손안에.',
  'hero.lead': '전문 리플레이, 일지, 라이선스. 모두 기기 안에서, 서버 없이.',
  'hero.cargar': '종목 불러오기',
  'hero.abrir': '차트 열기',
  'hero.verGrafico': '차트 보기',
  'hero.chipLocal': '100 % 기기 안',
  'hero.chipOffline': '오프라인',
  'hero.chipReplay': '수동 리플레이',
  'hero.sinActivo': '불러온 종목 없음',

  'sub.activo': '{n}개 {tf} 봉 · {desde} → {hasta}',
  'empty.title': '인터넷 없이 쓰는 차트',
  'empty.lead':
    '.csv.gz 또는 .csv 파일을 하나씩 또는 여러 개 한꺼번에 불러오세요. 모든 데이터는 이 기기에 남고 어떤 서버로도 전송되지 않습니다.',
  'empty.elegir': '파일 선택',
  'empty.li1': '한 번만 가져오면 휴대폰에 저장됩니다.',
  'empty.li2': '여러 종목을 불러오고 이름에서 전환할 수 있습니다.',
  'empty.li3': '기본 주기(M1, M5, H4…)는 파일에서 자동으로 판별합니다.',
  'empty.li4': '손절, 익절, 진입은 항상 직접 지정합니다.',
  'empty.leyendo': '읽는 중…',

  'diario.title': '일지',
  'diario.lead': '나의 매매 일지.',
  'diario.abrir': '일지 열기',
  'coach.kicker': '코치',
  'biblio.title': '라이브러리',
  'biblio.lead': '저장한 종목.',
  'biblio.abrir': '라이브러리 열기',


  'ajustes.title': '설정',
  'ajustes.lead': '계정 설정.',
  'ajustes.idioma': '언어',
  'ajustes.idiomaAyuda': '이 기기에 저장되며 서버로 전송되지 않습니다.',

  'nav.inicio': '홈',
  'nav.grafico': '차트',
  'nav.diario': '일지',
  'nav.biblioteca': '라이브러리',
  'nav.mas': '더보기',
  'nav.principal': '기본 탐색',

  'ops.capital': '초기 자본',
  'ops.exportar': 'JSON 내보내기',
  'ops.borrar': '일지 삭제',
  'ops.vacio': '아직 종료된 매매가 없습니다.',
  'ops.cierra': '포지션을 종료해야 일지에 기록됩니다.',
  'ops.confirmarBorrar': '매매 일지를 모두 삭제할까요?',

  'lib.titulo': '종목',
  'lib.cerrar': '닫기',
  'lib.vacia': '아직 가져온 종목이 없습니다.',
  'lib.descargar': '데이터 내려받기',
  'lib.importar': '파일 가져오기',
  'lib.mt5': 'MT5 연결',
  'lib.vaciar': '모두 삭제',
  'lib.borrarUno': '{symbol}을(를) 휴대폰에서 삭제할까요? 파일은 다시 가져올 수 있습니다.',
  'lib.borrarTodo': '이 기기의 모든 종목과 일지를 삭제할까요?',

  'dl.titulo': '데이터 내려받기',
  'dl.buscarPlaceholder': '종목 검색(EURUSD, BTC…)',
  'dl.buscar': '검색',
  'dl.pie': '30일치 M1 봉을 휴대폰에 저장합니다.',
  'dl.sinFuente': '내려받을 수 있는 데이터 원본이 없습니다.',
  'dl.sinResultados': '검색과 일치하는 종목이 없습니다.',
  'dl.errorFuente': '데이터 원본에 연결하지 못했습니다.',
  'dl.descargando': '{symbol} 내려받는 중…',
  'dl.guardado': '{symbol}을(를) 라이브러리에 저장했습니다.',
  'dl.modoLectura': '읽기 전용 모드: 데이터를 내려받을 수 없습니다.',

  'coach.sinVeredicto': '판단하기에는 아직 표본이 부족합니다.',
  'corp.errDividendo': '배당은 음수일 수 없습니다.',
  'mt5.probando': '브리지를 확인하는 중...',
  'mt5.buscando': '검색 중...',

  'card.grafico': '내 차트',
  'card.sinActivo': '불러온 종목 없음',
  'card.verGrafico': '차트 보기',
  'card.verDiario': '일지 보기',
  'card.abrirAjustes': '설정 열기',
  'card.fuentes': '사용 가능한 데이터 원본: {n}',
  'cmdk.activo': '종목',
  'card.diario': '매매 일지',
  'card.sinOperaciones': '매매 없음',
  'card.biblioteca': '종목 라이브러리',
  'card.descargar': '데이터 내려받기',
  'card.descargarBoton': '내려받기',
  'card.ajustes': '설정',

  'cmdk.placeholder': '화면이나 종목 검색…',
  'cmdk.aria': '빠른 검색',

  'lp.copiado': '복사됨',
  'lp.miCodigo': '내 코드',
  'lp.copiarCodigo': '코드 복사',
  'lp.compartir': '링크 공유',
  'lp.cerrar': '닫기',
  'lp.sinCodigo': '아직 코드가 없습니다. 추천으로 구매하면 부여됩니다.',

  'share.titulo': '코드 공유',
  'share.texto':
    'Klinario Replay로 연습하고 있습니다. 제 코드 {codigo}를 쓰면 구매할 때 추가 일수를 받습니다: {url}',
};
