import produto_formatos from './produto_formatos.js'
import produto_fabricantes from './produto_fabricantes.js'
import { DateTime } from 'luxon'
import {
  BaseModel,
  column,
  beforeCreate,
  belongsTo,
  hasMany,
  manyToMany,
} from '@adonisjs/lucid/orm'
import { randomUUID } from 'node:crypto'
import type { BelongsTo, HasMany, ManyToMany } from '@adonisjs/lucid/types/relations'
import marca from './marca.js'
import produto_descricao from './produto_descricao.js'
import produto_categorias from './produto_categorias.js'
import produto_contraindicacoes from './produto_contraindicacoes.js'
import produto_recomendacoes from './produto_recomendacoes.js'
import Empresa from '#models/empresa'
import produto_fornecedores from '#models/faturacao/produto_fornecedores'
import lote from './lote.js'
import produto_media from './produto_media.js'
// import categorias_produtos from './categorias_produtos.js'

export default class produtos extends BaseModel {
  static table = 'produtos'

  @column({ isPrimary: true })
  declare id: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @column.dateTime()
  declare deletedAt: DateTime | null


  @beforeCreate()
  static uuid(model: produtos) {
    model.id ??= randomUUID()
  }

  @column()
  declare nome: string
  @column()
  declare descricao: string

  @column()
  declare is_service: boolean

  /** Só relevante quando `is_service` — serviços não têm stock (quantidade_em_estoque do lote
   * é sempre 0), por isso a sua disponibilidade para venda é decidida por esta flag, não por
   * stock. Produtos com stock continuam a ser controlados por `lote.quantidade_em_estoque`. */
  @column()
  declare disponivel: boolean

  /**
   * A posição pautal do artigo — o que decide a taxa de Imposto Especial de
   * Consumo (`minfin-integration/dominio/taxas_iec.ts`).
   *
   * ── Porque é que isto é do ARTIGO e o IVA é da EMPRESA ──────────────────────
   *
   * Porque o IVA é um regime de quem factura, e o IEC é uma característica do que
   * se vende: na mesma factura da mesma loja, uma cerveja paga IEC e um caderno
   * não. Guardar isto na empresa daria imposto a mais em tudo ou a menos em tudo.
   *
   * Nulo é «não classificado», e não «isento»: o artigo sai com IVA e mais nada,
   * exactamente como antes desta coluna existir. Preencher é uma decisão de quem
   * cadastra o produto — não há como o software a adivinhar a partir do nome.
   */
  @column()
  declare classificacao_pautal: string | null

  /**
   * A verba do Imposto de Selo aplicável ao artigo
   * (`minfin-integration/dominio/taxas_selo.ts`).
   *
   * As verbas têm duas naturezas — percentagem sobre o valor, ou montante fixo em
   * kwanzas — e a tabela guarda a distinção. Nulo, como acima, é «não
   * classificado».
   */
  @column()
  declare verba_selo: string | null

  @column()
  declare fabricante_id: string | null

  @belongsTo(() => produto_fabricantes, {
    foreignKey: 'fabricante_id',
  })
  declare fabricante: BelongsTo<typeof produto_fabricantes>

  @column()
  declare marca_id: string | null

  @belongsTo(() => marca, {
    foreignKey: 'marca_id',
  })
  declare marca: BelongsTo<typeof marca>

  @belongsTo(() => produto_formatos, {
    foreignKey: 'formato_id',
  })
  declare formato: BelongsTo<typeof produto_formatos>

  @column()
  declare fornecedor_id: string | null

  @column()
  declare formato_id: string | null

  @belongsTo(() => produto_fornecedores, {
    foreignKey: 'fornecedor_id',
  })
  declare fornecedor: BelongsTo<typeof produto_fornecedores>

  @hasMany(() => produto_descricao, {
    foreignKey: 'produto_id',
  })
  declare descricoes: HasMany<typeof produto_descricao>

  // @hasMany(() => produto_categorias, {
  //   foreignKey: 'produto_id',
  // })
  // declare categorias: HasMany<typeof produto_categorias>

  @hasMany(() => produto_contraindicacoes, {
    foreignKey: 'produto_id',
  })
  declare contraindicacoes: HasMany<typeof produto_contraindicacoes>

  @hasMany(() => produto_recomendacoes, {
    foreignKey: 'produto_id',
  })
  declare recomendacoes: HasMany<typeof produto_recomendacoes>

  @manyToMany(() => produto_categorias, {
    pivotTable: 'categorias_produtos',
    localKey: 'id',
    pivotForeignKey: 'produto_id',
    relatedKey: 'id',
    pivotRelatedForeignKey: 'produto_categoria_id',
    pivotTimestamps: true,
  })
  declare categorias: ManyToMany<typeof produto_categorias>

  @hasMany(() => lote, {
    foreignKey: 'produto_id',
  })
  declare lotes: HasMany<typeof lote>

  @hasMany(() => produto_media, {
    foreignKey: 'produto_id',
  })
  declare medias: HasMany<typeof produto_media>

  @column()
  declare empresa_id: string

  @belongsTo(() => Empresa, {
    foreignKey: 'empresa_id',
  })
  declare empresa: BelongsTo<typeof Empresa>

  /** Número sequencial por empresa (nunca global) — nº do registo, distinto do `id`
   * (UUID). Atribuído em produtos_repository.create() via proximoNumeroPorEmpresa(). */
  @column()
  declare numero: number
}
