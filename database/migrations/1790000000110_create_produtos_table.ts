import { BaseSchema } from '@adonisjs/lucid/schema'

import { temTabela } from '../helpers/esquema.js'

export default class extends BaseSchema {
  protected tableName = 'produtos'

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
          table.string('descricao', 255).nullable()
          table.boolean('is_service').nullable().defaultTo(false)
          table.uuid('fabricante_id').nullable()
          table.uuid('formato_id').nullable()
          table.uuid('empresa_id').nullable()
          table.uuid('marca_id').nullable()
          table.uuid('fornecedor_id').nullable()
          table.boolean('disponivel').nullable().defaultTo(true)

          /*
           * ── A classificação fiscal do artigo ─────────────────────────────
           *
           * O IVA é da EMPRESA (regime + taxa). Estes dois são do ARTIGO, e é
           * por isso que vivem aqui: uma cerveja paga IEC e um caderno não,
           * na mesma loja e na mesma factura.
           *
           * `classificacao_pautal` — a posição pautal, que dá a taxa de IEC
           * (`minfin-integration/dominio/taxas_iec.ts`, 117 posições).
           * `verba_selo` — a verba do Imposto de Selo, quando o artigo a tem
           * (`taxas_selo.ts`, 108 verbas).
           *
           * **Anuláveis e sem valor por omissão**, como manda a §7.20 — e aqui
           * o NULL tem significado próprio: «este artigo não está classificado»,
           * e o documento sai só com IVA, exactamente como saía antes. Um
           * default faria toda a loja passar a declarar um imposto que ninguém
           * escolheu.
           */
          table.string('classificacao_pautal', 12).nullable()
          table.string('verba_selo', 10).nullable()
          table.integer('numero').notNullable()
          table.primary(['id'])
          table.index(['deleted_at'], 'produtos_deleted_at_index')
          table.unique(['empresa_id', 'numero'], { indexName: 'produtos_empresa_id_numero_unique' })
          table.unique(['nome', 'empresa_id'], { indexName: 'produtos_nome_empresa_id_unique' })
          table
            .foreign(['empresa_id'], 'produtos_empresa_id_foreign')
            .references(['id'])
            .inTable('empresa')
            .onDelete('CASCADE')
            .onUpdate('NO ACTION')
          table
            .foreign(['fabricante_id'], 'produtos_fabricante_id_foreign')
            .references(['id'])
            .inTable('produto_fabricantes')
            .onDelete('CASCADE')
            .onUpdate('NO ACTION')
          table
            .foreign(['formato_id'], 'produtos_formato_id_foreign')
            .references(['id'])
            .inTable('produto_formatos')
            .onDelete('CASCADE')
            .onUpdate('NO ACTION')
          table
            .foreign(['fornecedor_id'], 'produtos_fornecedor_id_foreign')
            .references(['id'])
            .inTable('produto_fornecedores')
            .onDelete('CASCADE')
            .onUpdate('NO ACTION')
          table
            .foreign(['marca_id'], 'produtos_marca_id_foreign')
            .references(['id'])
            .inTable('marcas')
            .onDelete('CASCADE')
            .onUpdate('NO ACTION')
        })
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
