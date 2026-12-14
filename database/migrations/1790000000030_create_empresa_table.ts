import { BaseSchema } from '@adonisjs/lucid/schema'

import { temTabela, temRestricao } from '../helpers/esquema.js'
import { PRAZO_PAGAMENTO_PADRAO_DIAS } from '../../app/helpers/prazo_de_pagamento.js'

export default class extends BaseSchema {
  protected tableName = 'empresa'

  /**
   * Re-executável: cada passo pergunta antes de fazer. Ver
   * `database/helpers/esquema.ts` para o porquê de isto não ser opcional — o MySQL
   * não faz DDL transaccional, portanto uma migração que falhe a meio deixa o
   * esquema meio alterado E por registar, e a corrida seguinte bate na mesma
   * instrução para sempre.
   */
  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) {
        await db.schema.createTable(this.tableName, (table) => {
          table.uuid('id').notNullable()
          table.timestamp('created_at').notNullable().defaultTo(this.now())
          table.timestamp('updated_at').notNullable().defaultTo(this.now())
          table.timestamp('deleted_at').nullable()
          table.string('nome', 255).nullable()
          table.uuid('user_id').nullable()
          table.string('nif', 255).nullable()
          table.enum('tamanho', ['pequena', 'media', 'grande']).nullable()
          table.boolean('status').nullable().defaultTo(true)
          table.boolean('inadiplente').nullable().defaultTo(false)
          table.boolean('regime_iva').nullable().defaultTo(false)

          /*
           * O motivo legal por que esta empresa não liquida IVA — o código da
           * tabela de isenções da AGT (`M00`, `M02`, `M04`, ...).
           *
           * Só faz sentido quando `regime_iva` é falso, e é o que decide a MENÇÃO
           * que a lei obriga a imprimir no documento: um documento sem IVA tem de
           * dizer ao abrigo de que norma é que não o tem.
           *
           * Anulável e SEM valor por omissão, deliberadamente. Os códigos não são
           * intermutáveis — «Regime Simplificado» (M00) e «Regime de Exclusão»
           * (M04) são situações fiscais diferentes — e escolher um por omissão
           * faria toda a facturação de quem estivesse no outro sair com uma
           * afirmação legal falsa impressa. Enquanto estiver vazio não se imprime
           * nada, que é menos errado do que imprimir o que não se sabe.
           */
          table.string('codigo_isencao_iva', 3).nullable()
          table.string('company_alias', 255).nullable()
          table.string('localizacao', 255).nullable()
          table.string('contacto', 255).nullable()
          table.boolean('verified').nullable().defaultTo(false)
          table.uuid('taxa_iva_id').nullable()
          table.timestamp('suspensa_em').nullable()
          table.string('suspensa_motivo', 255).nullable()
          table.uuid('suspensa_por').nullable()
          table.string('ramo_actuacao', 64).nullable()
          table.timestamp('onboarding_concluido_em').nullable()

          /**
           * O prazo de pagamento que esta empresa pratica nas vendas a crédito.
           *
           * ── É o valor PROPOSTO, não uma imposição ──────────────────────────
           *
           * O tecto é o mesmo para toda a gente e vive em
           * `app/helpers/prazo_de_pagamento.ts`, imposto no validator. O que fica
           * aqui é o que a empresa costuma dar: um retalhista dá oito dias, um
           * grossista dá trinta, e obrigar os dois ao mesmo número faria com que
           * quem dá menos tivesse de o escrever à mão em cada venda a prazo — e,
           * mais cedo ou mais tarde, se enganasse.
           *
           * Cada venda concreta congela o prazo acordado em
           * `vendas.prazo_pagamento_dias`: mudar esta coluna não pode alterar a
           * data de vencimento de uma factura já emitida.
           *
           * Com valor por omissão e nunca `NOT NULL` sem ele (regra 7.20) —
           * `empresa` é a tabela por onde passa o registo de todos os inquilinos,
           * e uma escrita que falhe aqui não degrada uma funcionalidade, tranca o
           * registo inteiro.
           */
          table.smallint('prazo_pagamento_dias').unsigned().notNullable().defaultTo(PRAZO_PAGAMENTO_PADRAO_DIAS)
          table.primary(['id'])
          table.unique(['company_alias'], { indexName: 'empresa_company_alias_unique' })
          table.index(['deleted_at'], 'empresa_deleted_at_index')
          table.unique(['nif'], { indexName: 'empresa_nif_unique' })
          table.unique(['nome'], { indexName: 'empresa_nome_unique' })
          table.index(['suspensa_em'], 'empresa_suspensa_em_index')
          table
            .foreign(['suspensa_por'], 'empresa_suspensa_por_foreign')
            .references(['id'])
            .inTable('user')
            .onDelete('SET NULL')
            .onUpdate('NO ACTION')
          table
            .foreign(['taxa_iva_id'], 'empresa_taxa_iva_id_foreign')
            .references(['id'])
            .inTable('taxa_iva')
            .onDelete('SET NULL')
            .onUpdate('NO ACTION')
        })
      }

      if (!(await temRestricao(db, this.tableName, 'empresa_suspensao_chk'))) {
        await db.rawQuery(
          `ALTER TABLE \`empresa\` ADD CONSTRAINT \`empresa_suspensao_chk\` CHECK (((\`suspensa_em\` is null) and (\`suspensa_motivo\` is null)) or ((\`suspensa_em\` is not null) and (\`suspensa_motivo\` is not null)))`
        )
      }
    })
  }

  async down() {
    this.defer(async (db) => {
      if (await temTabela(db, this.tableName)) {
        await db.schema.dropTable(this.tableName)
      }
    })
  }
}
