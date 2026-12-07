/** 日本語 — traducción parcial: lo que falte cae a inglés, nunca a español. */
import type { Clave } from '../claves.ts';

export const ja: Partial<Record<Clave, string>> = {
  'meta.title': 'Klinario Replay — オフラインで手動リプレイ・トレード日誌・ライセンス',
  'meta.desc':
    '手動のマーケットリプレイ、トレード日誌、ライセンス。すべて端末内で完結。アカウントもインターネットも不要です。',
  'meta.ogTitle': 'Klinario Replay — オフラインで練習',
  'meta.ogDesc': '手動リプレイ、トレード日誌、アカウント不要。オフラインで動き、どこにも送信しません。',

  'head.sub': 'すべて端末内 · オフライン',
  'head.cambiarActivo': '銘柄を切り替え',
  'head.replay': '手動リプレイ',
  'head.diario': 'トレード日誌',
  'head.importar': 'CSV を読み込む',

  'hero.title': 'マーケットを、\nその手に。',
  'hero.lead': '本格的なリプレイ、日誌、ライセンス。すべて端末内で、サーバーはありません。',
  'hero.cargar': '銘柄を読み込む',
  'hero.abrir': 'チャートを開く',
  'hero.verGrafico': 'チャートを見る',
  'hero.chipLocal': '100 % 端末内',
  'hero.chipOffline': 'オフライン',
  'hero.chipReplay': '手動リプレイ',
  'hero.sinActivo': '銘柄が読み込まれていません',

  'sub.activo': '{n} 本の {tf} 足 · {desde} → {hasta}',
  'empty.title': 'インターネットなしで使えるチャート',
  'empty.lead':
    '.csv.gz または .csv ファイルを 1 つずつ、または複数まとめて読み込めます。データはこの端末に残り、どのサーバーにも送信されません。',
  'empty.elegir': 'ファイルを選ぶ',
  'empty.li1': '一度読み込めば、スマートフォンに保存されます。',
  'empty.li2': '複数の銘柄を読み込み、名前から切り替えられます。',
  'empty.li3': '基本の時間足（M1、M5、H4…）はファイルから自動で判定します。',
  'empty.li4': '損切り・利確・エントリーは常に手動です。',
  'empty.leyendo': '読み込み中…',

  'diario.title': '日誌',
  'diario.lead': 'あなたのトレード日誌。',
  'diario.abrir': '日誌を開く',
  'coach.kicker': 'コーチ',
  'biblio.title': 'ライブラリ',
  'biblio.lead': '保存した銘柄。',
  'biblio.abrir': 'ライブラリを開く',


  'ajustes.title': '設定',
  'ajustes.lead': 'アカウントの設定。',
  'ajustes.idioma': '言語',
  'ajustes.idiomaAyuda': 'この端末に保存されます。サーバーには送信しません。',

  'nav.inicio': 'ホーム',
  'nav.grafico': 'チャート',
  'nav.diario': '日誌',
  'nav.biblioteca': 'ライブラリ',
  'nav.mas': 'その他',
  'nav.principal': 'メインナビゲーション',

  'ops.capital': '初期資金',
  'ops.exportar': 'JSON を書き出す',
  'ops.borrar': '日誌を削除',
  'ops.vacio': '決済済みのトレードはまだありません。',
  'ops.cierra': '決済すると日誌に記録されます。',
  'ops.confirmarBorrar': 'トレード日誌をすべて削除しますか？',

  'lib.titulo': '銘柄',
  'lib.cerrar': '閉じる',
  'lib.vacia': 'まだ銘柄を読み込んでいません。',
  'lib.descargar': 'データをダウンロード',
  'lib.importar': 'ファイルを読み込む',
  'lib.mt5': 'MT5 に接続',
  'lib.vaciar': 'すべて削除',
  'lib.borrarUno': '{symbol} をスマートフォンから削除しますか？ファイルは再度読み込めます。',
  'lib.borrarTodo': 'この端末のすべての銘柄と日誌を削除しますか？',

  'dl.titulo': 'データをダウンロード',
  'dl.buscarPlaceholder': '銘柄を検索（EURUSD、BTC…）',
  'dl.buscar': '検索',
  'dl.pie': '30 日分の M1 足をスマートフォンに保存します。',
  'dl.sinFuente': 'ダウンロードできるデータ源がありません。',
  'dl.sinResultados': '検索に一致する銘柄はありません。',
  'dl.errorFuente': 'データ源に問い合わせできませんでした。',
  'dl.descargando': '{symbol} をダウンロード中…',
  'dl.guardado': '{symbol} をライブラリに保存しました。',
  'dl.modoLectura': '読み取り専用モード：データをダウンロードできません。',

  'coach.sinVeredicto': '判断するにはまだサンプルが足りません。',
  'corp.errDividendo': '配当はマイナスにできません。',
  'mt5.probando': 'ブリッジを確認中...',
  'mt5.buscando': '検索中...',

  'card.grafico': 'あなたのチャート',
  'card.sinActivo': '銘柄が読み込まれていません',
  'card.verGrafico': 'チャートを見る',
  'card.verDiario': '日誌を見る',
  'card.abrirAjustes': '設定を開く',
  'card.fuentes': '利用できるデータ源：{n}',
  'cmdk.activo': '銘柄',
  'card.diario': 'トレード日誌',
  'card.sinOperaciones': 'トレードなし',
  'card.biblioteca': '銘柄ライブラリ',
  'card.descargar': 'データをダウンロード',
  'card.descargarBoton': 'ダウンロード',
  'card.ajustes': '設定',

  'cmdk.placeholder': 'ページまたは銘柄を検索…',
  'cmdk.aria': 'クイック検索',

  'lp.copiado': 'コピーしました',
  'lp.miCodigo': 'マイコード',
  'lp.copiarCodigo': 'コードをコピー',
  'lp.compartir': 'リンクを共有',
  'lp.cerrar': '閉じる',
  'lp.sinCodigo': 'まだコードがありません。紹介経由で購入すると割り当てられます。',

  'share.titulo': 'コードを共有',
  'share.texto':
    'Klinario Replay で練習しています。私のコード {codigo} を使うと購入時に追加日数がもらえます：{url}',
};
