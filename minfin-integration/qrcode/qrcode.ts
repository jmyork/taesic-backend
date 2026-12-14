/**
 * O QR Code obrigatório nos documentos de facturação electrónica impressos.
 *
 * Fonte: página "Especificações do QR Code" do Portal do Parceiro da AGT, v2.
 * O PDF v1.5 não tinha nada sobre isto — é requisito novo, e é o único
 * requisito da API que se materializa em PAPEL.
 *
 * ── O que este ficheiro faz, e o que não faz ──────────────────────────────────
 *
 * Faz o **conteúdo**: o URL exacto que tem de ser codificado. É a única parte que
 * é regra fiscal, e é por isso que vive no backend, ao lado do resto da
 * integração — o URL tem de ser o mesmo no ecrã, no PDF e no talão térmico, e a
 * forma de garantir isso é haver uma função só.
 *
 * NÃO faz a **imagem**. Desenhar o QR (versão 4, correcção M, 350×350 px, PNG,
 * com o logótipo da AGT a ocupar menos de 20% da área) é trabalho de quem
 * renderiza o documento. As constantes com essas exigências estão exportadas
 * abaixo para que quem o faça não tenha de as ir procurar à documentação.
 */

/** Base do quiosque público da AGT onde o documento é consultável. */
export const BASE_DO_QUIOSQUE =
  'https://quiosqueagt.minfin.gov.ao/facturacao-eletronica/consultar-fe'

/**
 * O URL a codificar no QR Code.
 *
 * `emissor` é o NIF de quem emitiu, `document` é o `documentNo` tal como foi
 * comunicado à AGT.
 *
 * ── A regra de codificação, à letra ──────────────────────────────────────────
 *
 * A página do QR Code diz uma coisa só sobre isto: **«Cada espaço deve ser
 * substituído pela sequência `%20`»**. Não diz "codifique o URL"; nomeia um
 * carácter e a substituição dele.
 *
 * E o exemplo oficial confirma que é mesmo à letra. Descodificado o QR que a AGT
 * publica na própria página, o conteúdo é:
 *
 *     ...?emissor=123456789&document=FE%201232005/1
 *                                      ↑↑↑        ↑
 *                                      espaço     barra LITERAL
 *
 * A barra **não** vai codificada. Por isso este URL não usa `encodeURIComponent`
 * no `documentNo`: essa função produziria `FE%201232005%2F1`, que decodifica para
 * a mesma coisa mas **não é a cadeia que a AGT escreve** — e um quiosque que
 * compare texto em vez de descodificar não encontra o documento. Num software
 * que vai a validação, não se aposta em qual das duas leituras eles fizeram.
 *
 * ── O que ainda assim se codifica, e porquê ─────────────────────────────────
 *
 * `%`, `&`, `#` e `?`. Nenhum deles aparece num `documentNo` de SAF-T, mas
 * qualquer um partiria a própria estrutura do URL — o `&` inventaria um
 * parâmetro, o `#` cortaria o resto fora. Deixá-los literais não seria fidelidade
 * à especificação, seria produzir um endereço que não é sequer analisável. O `%`
 * vai primeiro, senão codificaria os `%20` que se acabaram de escrever.
 *
 * O NIF continua com `encodeURIComponent`: é alfanumérico, portanto a função não
 * lhe toca, e a garantia sai de graça.
 */
export function urlDoQrCode(nifEmissor: string, documentNo: string): string {
  const emissor = encodeURIComponent(nifEmissor.trim())

  const documento = documentNo
    .trim()
    .replace(/%/g, '%25')
    .replace(/ /g, '%20')
    .replace(/&/g, '%26')
    .replace(/#/g, '%23')
    .replace(/\?/g, '%3F')

  return `${BASE_DO_QUIOSQUE}?emissor=${emissor}&document=${documento}`
}

/**
 * As exigências de desenho, para quem renderiza o documento.
 *
 * Exportadas como dados e não escritas em prosa num README porque quem desenha o
 * QR precisa delas em código — e porque uma constante partilhada não diverge do
 * que o backend assume.
 */
export const ESPECIFICACAO_DO_QR = {
  modelo: 'QR Code Model 2',

  /**
   * ⚠️ A documentação diz **versão 4**, e a versão 4 não chega — ver #V2-19.
   *
   * Medido, não deduzido. Uma versão 4 com correcção M guarda 62 bytes em modo
   * Byte. O URL mais curto que este ficheiro consegue produzir — NIF de 10
   * dígitos e o `documentNo` no mínimo de 8 caracteres que o próprio Blueprint
   * impõe — tem 105 bytes, e exige **versão 6**. Com um `documentNo` real
   * (`FT FT2026/14`) são 113 bytes e **versão 7**; no máximo de 60 caracteres,
   * **versão 8**.
   *
   * Não há aqui nenhuma escolha a fazer: forçar a versão 4 não dá um QR pior, dá
   * um erro — o codificador recusa-se a produzir imagem nenhuma. As duas
   * exigências da mesma página são incompatíveis, e a que cede é a versão,
   * porque a outra (o conteúdo) é a que o quiosque tem de ler.
   *
   * `null` significa: **a versão mínima que couber**. Um leitor de QR descobre a
   * versão pelo próprio símbolo — nenhum precisa de saber qual é de antemão.
   */
  versao: null,

  /**
   * Nível M — 15% de recuperação. Este mantém-se tal como está escrito.
   *
   * É o parâmetro que decide se o código ainda lê com o papel dobrado, o toner a
   * acabar ou o talão térmico a desvanecer, que é a condição normal de um
   * documento fiscal em papel. Ao contrário da versão, é uma exigência que se
   * pode cumprir.
   */
  correccaoDeErro: 'M',

  modoDeDados: 'Byte',
  codificacao: 'UTF-8',
  formato: 'PNG',
  larguraPx: 350,
  alturaPx: 350,
  /** O logótipo da AGT pode ser sobreposto, ocupando menos de 20% da área. */
  areaMaximaDoLogotipo: 0.2,
} as const
