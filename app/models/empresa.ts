import { DateTime } from 'luxon'
import { BaseModel, column, beforeCreate, belongsTo } from '@adonisjs/lucid/orm'
import { randomUUID } from 'node:crypto'
import type { BelongsTo } from '@adonisjs/lucid/types/relations'
import taxa_iva from './taxa_iva.js'

export default class Empresa extends BaseModel {
  static table = 'empresa'

  @column({ isPrimary: true })
  declare id: string

  @column.dateTime({ autoCreate: true })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true })
  declare updatedAt: DateTime

  @column.dateTime()
  declare deletedAt: DateTime | null


  @beforeCreate()
  static uuid(model: Empresa) {
    model.id ??= randomUUID()
  }

  @column()
  declare user_id: string

  @column()
  declare nome: string

  @column()
  declare nif: string

  @column()
  declare tamanho: "pequena"|"media"|"grande"

  @column()
  declare status: boolean

  @column()
  declare inadiplente: boolean

  @column()
  declare regime_iva: boolean

  /**
   * O motivo legal por que esta empresa não liquida IVA — um código da tabela de
   * isenções da AGT (`M00`, `M02`, `M04`, ...).
   *
   * Só relevante quando `regime_iva` é falso. É daqui que sai a menção que a lei
   * obriga a imprimir no documento: um documento sem IVA tem de dizer ao abrigo
   * de que norma é que não o tem, e o texto de cada código está em
   * `minfin-integration/dominio/isencoes.ts`.
   *
   * Nulo enquanto ninguém o declarar, e nesse caso o impresso não diz nada. É de
   * propósito: «Regime Simplificado» e «Regime de Exclusão» são situações fiscais
   * diferentes, e assumir uma delas imprimiria uma afirmação legal falsa em cada
   * factura de quem estivesse na outra.
   */
  @column()
  declare codigo_isencao_iva: string | null

  /** Só relevante quando `regime_iva` — decide a taxa usada no cálculo de "IVA
   * liquidado" nos relatórios (`relatorios_repository.ts`). */
  @column()
  declare taxa_iva_id: string | null

  @belongsTo(() => taxa_iva, { foreignKey: 'taxa_iva_id' })
  declare taxaIva: BelongsTo<typeof taxa_iva>

  /**
   * O prazo de pagamento que esta empresa pratica nas vendas a crédito, em dias.
   *
   * É o valor PROPOSTO no fecho da venda, não uma imposição: cada venda pode
   * acordar outro prazo (dentro do tecto de `PRAZO_PAGAMENTO_MAXIMO_DIAS`), e o
   * que ficar acordado é congelado em `vendas.prazo_pagamento_dias`. Mudar esta
   * coluna nunca altera a data de vencimento de uma factura já emitida.
   */
  @column()
  declare prazo_pagamento_dias: number

  @column()
  declare company_alias: string

  @column()
  declare localizacao: string

  @column()
  declare contacto: string

  @column()
  declare verified: boolean

  /**
   * Ramo de actuação escolhido no primeiro passo do onboarding (`farmacia`,
   * `restaurante`, ...). É o que decide as categorias e os produtos de exemplo semeados
   * — ver `app/helpers/ramos_de_actuacao.ts`. NULL enquanto ninguém escolher, e nas
   * empresas anteriores ao onboarding.
   */
  @column()
  declare ramo_actuacao: string | null

  /**
   * Quando é que o dono chegou ao fim do onboarding. NULL = por concluir.
   *
   * É por esta coluna que o login e o `auth/me` respondem `onboarding_completed`, e é
   * esse sinalizador que o `ProtectedRoute` do frontend usa para prender a sessão no
   * ecrã de onboarding. Data, e não boolean, pela mesma razão que `suspensa_em`: saber
   * QUANDO é uma pergunta que se faz mais tarde, e um boolean nunca a responde.
   */
  @column.dateTime()
  declare onboarding_concluido_em: DateTime | null

  /**
   * A pergunta que o login e o `auth/me` fazem.
   *
   * Existe pela mesma razão que `estaSuspensa`: nenhuma das fronteiras precisa de saber
   * que a resposta vive numa data.
   */
  get onboardingConcluido(): boolean {
    return this.onboarding_concluido_em !== null && this.onboarding_concluido_em !== undefined
  }

  /**
   * Suspensão pelo dono da plataforma. `null` = empresa activa.
   *
   * Coluna própria, e não `status`/`inadiplente`: essas duas são booleans sem
   * semântica documentada, com valores já gravados sob a interpretação de quem os
   * escreveu na altura. Dar-lhes agora significado numa fronteira de acesso seria
   * decidir retroactivamente quem fica de fora. Ver a migração
   * `alter_empresa_suspensao`.
   */
  @column.dateTime()
  declare suspensa_em: DateTime | null

  @column()
  declare suspensa_motivo: string | null

  @column()
  declare suspensa_por: string | null

  /**
   * A pergunta que as fronteiras de acesso fazem.
   *
   * Existe para que nenhuma delas precise de saber que a resposta vive numa data:
   * se a suspensão vier a ganhar mais estados (aviso, período de graça), muda-se
   * aqui e não em cada sítio que a verifica.
   */
  get estaSuspensa(): boolean {
    return this.suspensa_em !== null && this.suspensa_em !== undefined
  }
}
