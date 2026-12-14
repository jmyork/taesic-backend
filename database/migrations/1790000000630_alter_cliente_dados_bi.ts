import { BaseSchema } from '@adonisjs/lucid/schema'

import { temColuna, temTabela } from '../helpers/esquema.js'

/**
 * Dados do bilhete de identidade no `cliente` — **só para bases já criadas**.
 *
 * ── Porque é que isto é uma migração à parte ──────────────────────────────────
 *
 * A `..._130` passou a criar as colunas, para a tabela ter uma migração só e a sua forma se ler
 * num sítio. Isso resolve a instalação NOVA e não chega às outras: a `..._130` já está
 * `completed` em desenvolvimento, em qualidade e em produção, e uma migração registada nunca
 * mais corre. É a tabela de convergência da §7.19.1 do CLAUDE.md (mesma situação da `..._610`):
 *
 * | ponto de partida | 130 | 630 |
 * |---|---|---|
 * | base nova | cria a tabela COM as colunas | não encontra nada a fazer |
 * | dev / qualidade / produção | já registada, não corre | acrescenta as colunas |
 *
 * ── Para que servem ───────────────────────────────────────────────────────────
 *
 * Quando se regista um cliente particular a partir do NIF — que, numa pessoa singular, é o
 * número do bilhete de identidade — o portal do SME devolve mais do que o nome: naturalidade,
 * nacionalidade, filiação e a emissão do bilhete. `data_nascimento`, `genero` e `estado_civil`
 * já tinham coluna; estas são as que faltavam.
 *
 * ── Porque é que todas nascem vazias ──────────────────────────────────────────
 *
 * Regra da §7.20: um campo novo numa tabela com escritas tem de ser opcional ou ter valor por
 * omissão. Estas são **opcionais**, e não há alternativa honesta: a maioria dos clientes não
 * tem bilhete consultado (empresas, particulares sem NIF, vendas ao balcão), e um valor por
 * omissão seria uma afirmação falsa sobre uma pessoa.
 *
 * A obrigatoriedade, se alguma vez existir, impõe-se no validator e não aqui.
 */
export default class extends BaseSchema {
  protected tableName = 'cliente'

  private readonly colunas: Array<{ nome: string; definicao: string }> = [
    { nome: 'naturalidade', definicao: 'VARCHAR(255) NULL' },
    { nome: 'nacionalidade', definicao: 'VARCHAR(255) NULL' },
    { nome: 'nome_pai', definicao: 'VARCHAR(255) NULL' },
    { nome: 'nome_mae', definicao: 'VARCHAR(255) NULL' },
    { nome: 'bi_data_emissao', definicao: 'DATE NULL' },
    { nome: 'bi_local_emissao', definicao: 'VARCHAR(255) NULL' },
  ]

  /** Re-executável, como todas as outras — ver database/helpers/esquema.ts. */
  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      for (const { nome, definicao } of this.colunas) {
        if (!(await temColuna(db, this.tableName, nome))) {
          await db.rawQuery(`ALTER TABLE cliente ADD COLUMN ${nome} ${definicao}`)
        }
      }
    })
  }

  async down() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      for (const { nome } of this.colunas) {
        if (await temColuna(db, this.tableName, nome)) {
          await db.rawQuery(`ALTER TABLE cliente DROP COLUMN ${nome}`)
        }
      }
    })
  }
}
