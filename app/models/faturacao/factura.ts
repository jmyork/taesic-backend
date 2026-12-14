import { DateTime } from 'luxon'
import { BaseModel, column, computed, beforeCreate, belongsTo } from '@adonisjs/lucid/orm'
import { randomUUID } from 'node:crypto'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import Empresa from '#models/empresa'
import {
  type CategoriaDocumento,
  type FacturaTipo,
  TIPOS_DE_DOCUMENTO,
  referenciaDe,
} from '../../helpers/tipos_de_documento.js'
import { mencaoDeIsencao } from '../../../minfin-integration/dominio/isencoes.js'
import { urlDoQrCode } from '../../../minfin-integration/qrcode/qrcode.js'
import vendas from './vendas.js'

export type { FacturaTipo }
export type FacturaStatus = 'emitida' | 'anulada'

/** `I` — incorrecta identificação do adquirente; `N` — não enviado ao adquirente. */
export type MotivoAnulacao = 'I' | 'N'

export default class factura extends BaseModel {
  static table = 'factura'

  @column({ isPrimary: true })
  declare id: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @column.dateTime()
  declare deletedAt: DateTime | null

  @beforeCreate()
  static uuid(model: factura) {
    model.id ??= randomUUID()
  }

  @column()
  declare empresa_id: string

  @belongsTo(() => Empresa, { foreignKey: 'empresa_id' })
  declare empresa: BelongsTo<typeof Empresa>

  /**
   * Anulável: recibos, avisos de cobrança, notas de crédito autónomas e facturas
   * de adiantamento nascem sem venda, e a factura global tem várias (nenhuma delas
   * «a» venda).
   */
  @column()
  declare venda_id: string | null

  @belongsTo(() => vendas, { foreignKey: 'venda_id' })
  declare venda: BelongsTo<typeof vendas>

  /**
   * Quem emitiu o documento — não confundir com quem vendeu.
   *
   * O vendedor resolve-se por `venda → caixa → user` e só existe nos tipos que
   * nascem de uma venda. Uma nota de crédito, um recibo ou um aviso de cobrança
   * não têm venda nenhuma por trás, e ficavam sem ninguém identificado.
   *
   * Nulo nos documentos emitidos pela varredura de avisos de cobrança, que não
   * tem utilizador — quem lê mostra "Sistema".
   */
  @column()
  declare emitido_por_user_id: string | null

  /**
   * Sequencial DENTRO da série — não por empresa.
   *
   * Sozinho não identifica nada: pode haver uma `NC` n.º 14 e uma `FT` n.º 14 na
   * mesma empresa, no mesmo ano, e ambas correctas. Quem precisa de identificar um
   * documento usa `referencia`.
   */
  @column()
  declare numero: number

  @column()
  declare serie: string | null

  @column()
  declare ano: number | null

  @column()
  declare tipo: FacturaTipo

  @column()
  declare status: FacturaStatus

  /**
   * Porque é que foi anulado. `I` — incorrecta identificação do adquirente;
   * `N` — documento não enviado ao adquirente. Os dois únicos motivos que os
   * n.ºs 8 e 9 do art.º 8.º admitem, e os mesmos que a AGT aceita.
   */
  @column()
  declare motivo_anulacao: MotivoAnulacao | null

  /**
   * O documento que este rectifica ou liquida — obrigatório nas notas de crédito
   * (E13 da AGT), nos recibos e nos avisos de cobrança. Ver `exigeOrigem` em
   * `app/helpers/tipos_de_documento.ts`.
   */
  @column()
  declare documento_origem_id: string | null

  @belongsTo(() => factura, { foreignKey: 'documento_origem_id' })
  declare documento_origem: BelongsTo<typeof factura>

  @column()
  declare cliente_nome: string | null

  @column()
  declare cliente_nif: string | null

  /** Sede ou domicílio do adquirente (art.º 10.º), copiado no momento da emissão. */
  @column()
  declare cliente_morada: string | null

  @column()
  declare total: number

  @column.dateTime()
  declare data_emissao: DateTime

  /**
   * Data, hora e local da OPERAÇÃO (art.º 10.º) — distintos da emissão, que o
   * art.º 8.º permite até ao quinto dia útil seguinte.
   */
  @column.dateTime()
  declare data_operacao: DateTime | null

  @column()
  declare local_operacao: string | null

  /**
   * A data em que este documento tem de estar pago.
   *
   * **É a coluna que define uma conta a receber.** Preenchida só nos documentos
   * que nascem em dívida (a `Factura` do fluxo a crédito, e a factura global de um
   * período por liquidar); nula em tudo o que é pago no acto e em tudo o que não
   * titula uma dívida. A regra completa está em `estaEmDivida()`, em
   * `app/helpers/regras_de_emissao.ts`:
   *
   *     está em dívida  ⇔  tem `data_vencimento`  e  não tem recibo por cima
   */
  @column.date()
  declare data_vencimento: DateTime | null

  /** Período coberto — só na factura global (art.º 8.º, periodicidade máxima mensal). */
  @column.date()
  declare periodo_inicio: DateTime | null

  @column.date()
  declare periodo_fim: DateTime | null

  /**
   * Código hash e identificação do software validado (art.º 10.º). Nulos enquanto a
   * comunicação à AGT não estiver ligada — um documento sem hash é um documento por
   * comunicar, e é assim que se lê a coluna vazia.
   */
  @column()
  declare hash: string | null

  @column()
  declare software_id: string | null

  @column()
  declare observacoes: string | null

  /* ── O tipo, explícito ────────────────────────────────────────────────────────
   *
   * Os três campos abaixo são derivados e vão em TODAS as respostas da API. Existem
   * para que nenhum consumidor — ecrã, PDF, talão térmico — tenha de saber traduzir
   * `factura.tipo` para o que se imprime. Quem constrói um documento a partir desta
   * resposta não precisa de nenhuma tabela do seu lado, e por isso não pode ter uma
   * desactualizada.
   */

  /** O `documentType` da AGT: `FT`, `FR`, `NC`, ... */
  @computed()
  get codigo_documento(): string {
    return TIPOS_DE_DOCUMENTO[this.tipo]?.codigo ?? ''
  }

  /**
   * A designação a imprimir no topo do documento, por extenso e em português.
   *
   * É o que o art.º 10.º manda constar e é a única coisa nesta resposta que um
   * cliente vai ler. Nunca a chave interna: `'Outros Recibos'` imprime-se «Recibo».
   */
  @computed()
  get designacao(): string {
    return TIPOS_DE_DOCUMENTO[this.tipo]?.designacao ?? this.tipo
  }

  @computed()
  get categoria(): CategoriaDocumento | null {
    return TIPOS_DE_DOCUMENTO[this.tipo]?.categoria ?? null
  }

  /**
   * A referência completa — `FT FT2026/1` —, no formato do SAF-T(AO) que a AGT usa
   * em `documentNo`. É isto, e não `numero`, que identifica o documento.
   *
   * Nulo só se alguma linha tiver sido escrita sem série — ver o comentário de
   * `serie` na migração da tabela.
   */
  @computed()
  get referencia(): string | null {
    if (!this.serie || !TIPOS_DE_DOCUMENTO[this.tipo]) return null
    return referenciaDe(this.tipo, this.serie, this.numero)
  }

  /**
   * O que o QR Code do documento impresso tem de codificar.
   *
   * ── Porque é que vem daqui e não se monta no impresso ────────────────────────
   *
   * Porque é regra fiscal, não decoração. O URL tem de ser IDÊNTICO no ecrã, na
   * A4 e no talão de 88mm, e a única forma de o garantir é haver uma função só —
   * `minfin-integration/qrcode/qrcode.ts`, ao lado do resto da integração. Montá-lo
   * do outro lado daria três construções a concordar por acaso, e a que
   * discordasse levaria o cliente a uma página do quiosque que não é a do seu
   * documento.
   *
   * O detalhe que se perde ao reconstruir: os espaços do `documentNo` vão como
   * `%20` por exigência escrita da AGT. `URLSearchParams` produz `+`, que é uma
   * codificação válida de um espaço e não é a que eles mandam.
   *
   * ── Quando é nulo ────────────────────────────────────────────────────────────
   *
   * Sem `referencia` (documento gravado sem série) ou sem NIF do emissor — este
   * último só quando a consulta não juntou a empresa, porque `baseQuery()` traz
   * sempre `empresa.nif`. Nulo em vez de um URL a meio: um QR que aponta para o
   * emissor errado é pior do que um documento sem QR, porque parece verificado.
   *
   * ⚠️ Este URL é derivável desde já, mas o quiosque só resolve documentos que
   * tenham sido COMUNICADOS. Enquanto a comunicação não estiver ligada (faltam as
   * credenciais de HTTP Basic da AGT), o código é correcto e a página do quiosque
   * não encontra o documento.
   */
  @computed()
  get qr_code_url(): string | null {
    const nif = this.$extras.empresa_nif
    const referencia = this.referencia

    if (!nif || !referencia) return null

    return urlDoQrCode(String(nif), referencia)
  }

  /**
   * A menção legal de isenção a imprimir no documento.
   *
   * ── Porque é que um documento sem IVA tem de dizer alguma coisa ──────────────
   *
   * Porque não liquidar IVA não é ausência de informação: é uma situação fiscal
   * ao abrigo de uma norma concreta, e o documento tem de a citar. Um impresso
   * sem imposto e sem menção lê-se como uma factura a que faltou o IVA — que é
   * exactamente o que um inspector procura.
   *
   * ── De onde vem o texto ─────────────────────────────────────────────────────
   *
   * Da tabela de isenções da AGT (`minfin-integration/dominio/isencoes.ts`), a
   * MESMA que o mapeamento usa para preencher o `taxExemptionCode` que vai
   * comunicado. Um segundo texto escrito à mão do lado do impresso poderia
   * discordar do que foi declarado à AGT sobre o mesmo documento.
   *
   * ── Quando é nulo ───────────────────────────────────────────────────────────
   *
   * Sempre que a empresa está no regime de IVA (aí há imposto e não há isenção
   * nenhuma para mencionar) e sempre que ninguém declarou o código. O segundo
   * caso é deliberado e não é um defeito: os códigos não são intermutáveis —
   * «Regime Simplificado» e «Regime de Exclusão» são situações diferentes — e
   * escolher um por omissão imprimiria uma afirmação legal falsa em cada factura
   * de quem estivesse na outra. Sem código, o impresso fica como está hoje.
   *
   * ⚠️ Derivado da empresa, e não gravado na linha como o `software_id`. A
   * consequência a conhecer: uma empresa que mude de regime passa a reimprimir os
   * documentos antigos com a menção nova. É aceitável porque o regime é um facto
   * legal estável, ao contrário da versão do programa, que muda a cada entrega.
   */
  @computed()
  get mencao_isencao(): string | null {
    /*
     * `regime_iva` chega do MySQL como 0/1 (TINYINT) e não como `true`/`false` —
     * a mesma pedra em que `relatorios_repository.ts` já tropeçou. Um `if
     * (!this.$extras.empresa_regime_iva)` lia `0` como falso por acaso e `'0'`
     * como VERDADEIRO, conforme o driver; passar pelo `Number` decide isso de uma
     * vez.
     *
     * `> 0` e não `=== 1`: um campo ausente dá `NaN`, e `NaN > 0` é falso — o
     * caminho segue para a verificação do código, que nesse caso também falta, e
     * o resultado é `null`. Sem menção é o comportamento certo quando não se sabe.
     */
    if (Number(this.$extras.empresa_regime_iva) > 0) return null

    const codigo = this.$extras.empresa_codigo_isencao_iva
    if (!codigo) return null

    return mencaoDeIsencao(String(codigo))
  }

  /**
   * factura_repository.baseQuery() junta `empresa` e seleciona campos extra (nome/nif/...) para
   * mostrar quem emitiu a factura sem um pedido adicional — colunas fora de @column() só
   * aparecem em $extras por omissão (nunca no JSON de resposta) a menos que serializeExtras()
   * as devolva explicitamente aqui.
   */
  serializeExtras() {
    return {
      empresa_nome: this.$extras.empresa_nome,
      empresa_nif: this.$extras.empresa_nif,
      empresa_localizacao: this.$extras.empresa_localizacao,
      empresa_contacto: this.$extras.empresa_contacto,
      // Quem vendeu — resolvido por vendas→caixa→user em baseQuery(). Nulo em
      // todos os documentos que não nascem de uma venda.
      vendedor_id: this.$extras.vendedor_id,
      vendedor_nome: this.$extras.vendedor_nome,
      /**
       * Quem EMITIU — resolvido a partir de `emitido_por_user_id`. É o único
       * responsável identificável nos documentos que não nascem de uma venda.
       */
      emitido_por_nome: this.$extras.emitido_por_nome,
      /** O posto de atendimento da venda. Nulo nos que não nascem de uma. */
      pos_nome: this.$extras.pos_nome,

      /*
       * ── O ESTADO, para quem lista saber o que ainda se pode fazer ────────────
       *
       * Esta lista é EXPLÍCITA, e é por isso que estes três têm de estar aqui:
       * seleccioná-los em `baseQuery()` põe-nos em `$extras`, mas `$extras` não vai
       * para o JSON — só vai o que este método devolver. Sem esta entrada, o ecrã
       * lia `undefined`, concluía «não entregue, não pago» para tudo, e oferecia
       * acções que o servidor recusava logo a seguir: «esta venda já foi entregue»
       * e «este documento já está pago». A lista dizia uma coisa e o servidor
       * dizia outra, sobre a mesma linha.
       *
       * `liquidado` vem do MySQL como 0/1 — a conversão para booleano é feita aqui,
       * para o outro lado não ter de saber disso.
       */
      liquidado:
        this.$extras.liquidado === undefined ? undefined : Boolean(Number(this.$extras.liquidado)),
      venda_entregue_em: this.$extras.venda_entregue_em,
      venda_condicao_pagamento: this.$extras.venda_condicao_pagamento,

      /*
       * O estado da dívida, calculado por `contasAReceber()`. Ausentes em todas as
       * outras listagens — o JSON não leva chaves com `undefined`, portanto uma
       * factura vinda do `index` normal sai exactamente como antes.
       *
       * `valor_em_divida` não é `total`: as notas de crédito e de débito emitidas
       * sobre este documento entram na conta. Cobrar o valor original de uma
       * factura já creditada é cobrar dinheiro que a empresa reconheceu não lhe ser
       * devido.
       */
      valor_em_divida: this.$extras.valor_em_divida,
      dias_em_atraso: this.$extras.dias_em_atraso,

      /*
       * O que a anulação arrastou consigo — preenchido só por `anular()`.
       *
       * Anular uma factura desfaz também o recibo, a nota e o aviso que dependiam
       * dela. Ver três documentos desaparecer sem aviso é pior do que a recusa que
       * isto substituiu, por isso o número e as referências voltam para quem pediu.
       */
      anulados_em_cascata: this.$extras.anulados_em_cascata,
      referencias_anuladas: this.$extras.referencias_anuladas,
    }
  }
}
