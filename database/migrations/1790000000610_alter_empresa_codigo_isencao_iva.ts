import { BaseSchema } from '@adonisjs/lucid/schema'

import { temColuna, temTabela } from '../helpers/esquema.js'

/**
 * `empresa.codigo_isencao_iva` — **só para bases já criadas**.
 *
 * ── Porque é que isto é uma migração à parte ──────────────────────────────────
 *
 * A `..._030` passou a criar a coluna, para a tabela ter uma migração só e a sua
 * forma se ler num sítio. Isso resolve a instalação NOVA e não chega às outras: a
 * `..._030` já está `completed` em desenvolvimento, em qualidade e em produção, e
 * uma migração registada nunca mais corre. Pôr a guarda DENTRO dela não serve de
 * nada — não é o corpo que é saltado, é a migração inteira.
 *
 * É a tabela de convergência da §7.19.1 do CLAUDE.md, e a mesma situação da
 * `..._580` sobre `activity_logs`:
 *
 * | ponto de partida | 030 | 610 |
 * |---|---|---|
 * | base nova (depois de um reset) | cria a tabela COM a coluna | não encontra nada a fazer |
 * | dev / qualidade / produção | já registada, não corre | acrescenta a coluna |
 *
 * Sem esta migração, o dia em que este código chegasse a qualidade dava um model
 * a ler uma coluna que lá não está — e o erro não apareceria no arranque, mas na
 * primeira factura emitida.
 *
 * ── Para que serve a coluna ───────────────────────────────────────────────────
 *
 * Guarda o motivo legal por que a empresa não liquida IVA: o código da tabela de
 * isenções da AGT (`minfin-integration/dominio/isencoes.ts`), de onde sai a
 * MENÇÃO que a lei obriga a imprimir no documento. Um documento sem IVA tem de
 * dizer ao abrigo de que norma é que não o tem, e até aqui não dizia.
 *
 * ── Porque é que nasce vazia, e não com um valor por omissão ──────────────────
 *
 * A regra da §7.20 é que uma coluna nova numa tabela com escritas tem de ter
 * valor por omissão ou ser opcional. Esta é **opcional**, e é esse o lado da
 * regra que se escolhe de propósito: os códigos não são intermutáveis — «Regime
 * Simplificado» (M00) e «Regime de Exclusão» (M04) são situações fiscais
 * diferentes —, e um valor por omissão faria a facturação de todas as empresas
 * que estivessem na outra sair com uma afirmação legal falsa impressa.
 *
 * Vazia, o impresso continua exactamente como está hoje. É o comportamento certo
 * para uma coluna cujo valor ninguém ainda declarou.
 */
export default class extends BaseSchema {
  protected tableName = 'empresa'

  /** Re-executável, como todas as outras — ver database/helpers/esquema.ts. */
  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      if (!(await temColuna(db, this.tableName, 'codigo_isencao_iva'))) {
        await db.rawQuery(`ALTER TABLE empresa ADD COLUMN codigo_isencao_iva VARCHAR(3) NULL`)
      }
    })
  }

  async down() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      if (await temColuna(db, this.tableName, 'codigo_isencao_iva')) {
        await db.rawQuery(`ALTER TABLE empresa DROP COLUMN codigo_isencao_iva`)
      }
    })
  }
}
