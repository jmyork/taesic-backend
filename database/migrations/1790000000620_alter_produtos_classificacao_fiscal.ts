import { BaseSchema } from '@adonisjs/lucid/schema'

import { temColuna, temTabela } from '../helpers/esquema.js'

/**
 * `produtos.classificacao_pautal` e `produtos.verba_selo` — **só para bases já
 * criadas**.
 *
 * ── Porque é que isto é uma migração à parte ──────────────────────────────────
 *
 * A `..._110` passou a criar as duas colunas, para a tabela ter uma migração só.
 * Isso resolve a instalação NOVA e não chega às outras: a `..._110` já está
 * `completed` em desenvolvimento, em qualidade e em produção, e uma migração
 * registada nunca mais corre. Pôr a guarda DENTRO dela não serve de nada — não é
 * o corpo que é saltado, é a migração inteira.
 *
 * É a tabela de convergência da §7.19.1, e a mesma situação da `..._580`
 * (`activity_logs`) e da `..._610` (`empresa`):
 *
 * | ponto de partida | 110 | 620 |
 * |---|---|---|
 * | base nova (depois de um reset) | cria a tabela COM as colunas | não encontra nada a fazer |
 * | dev / qualidade / produção | já registada, não corre | acrescenta as colunas |
 *
 * ── Para que servem ──────────────────────────────────────────────────────────
 *
 * O IVA é da EMPRESA — regime e taxa, em `empresa.regime_iva`/`taxa_iva_id`.
 * Estes dois são do ARTIGO, e é essa a razão de viverem aqui: numa mesma factura
 * da mesma loja, uma cerveja paga Imposto Especial de Consumo e um caderno não.
 *
 *   · `classificacao_pautal` → a taxa de IEC, em `taxas_iec.ts` (117 posições)
 *   · `verba_selo`           → a verba de Imposto de Selo, em `taxas_selo.ts` (108)
 *
 * As duas tabelas são transcrição automática dos anexos publicados pela AGT.
 *
 * ── Porque é que nascem vazias ───────────────────────────────────────────────
 *
 * §7.20: coluna nova numa tabela com escritas tem de ter valor por omissão ou ser
 * opcional. São **opcionais**, e o NULL tem significado próprio: «este artigo não
 * está classificado». O documento sai então só com IVA — exactamente como saía
 * antes desta mudança.
 *
 * Um valor por omissão seria pior do que inútil: faria toda a loja passar a
 * declarar à AGT um imposto que ninguém escolheu, em cada linha de cada factura.
 */
export default class extends BaseSchema {
  protected tableName = 'produtos'

  /** Re-executável, como todas as outras — ver database/helpers/esquema.ts. */
  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      const colunas: Array<[string, string]> = [
        ['classificacao_pautal', 'VARCHAR(12) NULL'],
        ['verba_selo', 'VARCHAR(10) NULL'],
      ]

      for (const [coluna, definicao] of colunas) {
        if (!(await temColuna(db, this.tableName, coluna))) {
          await db.rawQuery(`ALTER TABLE produtos ADD COLUMN ${coluna} ${definicao}`)
        }
      }
    })
  }

  async down() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      for (const coluna of ['classificacao_pautal', 'verba_selo']) {
        if (await temColuna(db, this.tableName, coluna)) {
          await db.rawQuery(`ALTER TABLE produtos DROP COLUMN ${coluna}`)
        }
      }
    })
  }
}
