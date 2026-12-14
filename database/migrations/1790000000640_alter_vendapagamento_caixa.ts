import { BaseSchema } from '@adonisjs/lucid/schema'

import { temColuna, temIndice, temRestricao, temTabela } from '../helpers/esquema.js'

/**
 * `vendapagamento.caixa_id` — **só para bases já criadas**.
 *
 * ── Porque é que isto é uma migração à parte ──────────────────────────────────
 *
 * A `..._530` passou a criar a coluna, para a tabela ter uma migração só. Isso resolve a
 * instalação NOVA e não chega às outras: a `..._530` já está `completed` em desenvolvimento,
 * em qualidade e em produção, e uma migração registada nunca mais corre. É a tabela de
 * convergência da §7.19.1 do CLAUDE.md (mesma situação da `..._610` e da `..._630`):
 *
 * | ponto de partida | 530 | 640 |
 * |---|---|---|
 * | base nova | cria a tabela COM a coluna | não encontra nada a fazer |
 * | dev / qualidade / produção | já registada, não corre | acrescenta a coluna |
 *
 * ── Para que serve ────────────────────────────────────────────────────────────
 *
 * Até aqui um pagamento pertencia à caixa da sua venda — `vendas.caixa_id` — e nunca podia ser
 * de outra, porque a venda só fechava com o dinheiro todo. A venda a prazo acabou com isso: o
 * cliente paga semanas depois, a caixa da venda já fechou, e o dinheiro entra na gaveta de quem
 * o recebe HOJE.
 *
 * `caixa_id` é a caixa onde o dinheiro deste pagamento entrou. **Nulo quer dizer «a caixa da
 * própria venda»**, que é o que significa para todas as linhas que já existem e para todos os
 * pagamentos feitos no acto da venda — é por isso que a coluna é anulável e nada precisa de
 * backfill. Quem lê a caixa de um pagamento faz `COALESCE(vendapagamento.caixa_id,
 * vendas.caixa_id)`.
 *
 * Só é preenchida por `FacturaRepository.confirmarRecebimento()`. Nenhum validator a aceita:
 * escolher a caixa de um pagamento a partir do corpo do pedido seria pôr dinheiro na gaveta de
 * outra pessoa.
 *
 * ── Regra da §7.20 ────────────────────────────────────────────────────────────
 *
 * Campo novo numa tabela com escritas: anulável. É, e tem de ser — há milhares de pagamentos
 * já gravados sem ela.
 *
 * `ON DELETE SET NULL`: apagar uma caixa não pode apagar os pagamentos que lá entraram; e um
 * pagamento sem caixa própria volta a ser lido como «da caixa da venda», que é o comportamento
 * de antes.
 */
export default class extends BaseSchema {
  protected tableName = 'vendapagamento'

  /** Re-executável, como todas as outras — ver database/helpers/esquema.ts. */
  async up() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      if (!(await temColuna(db, this.tableName, 'caixa_id'))) {
        await db.rawQuery(`ALTER TABLE vendapagamento ADD COLUMN caixa_id CHAR(36) NULL`)
      }

      if (!(await temIndice(db, this.tableName, 'vendapagamento_caixa_id_index'))) {
        await db.rawQuery(
          `CREATE INDEX vendapagamento_caixa_id_index ON vendapagamento (caixa_id)`
        )
      }

      if (!(await temRestricao(db, this.tableName, 'vendapagamento_caixa_id_foreign'))) {
        await db.rawQuery(
          `ALTER TABLE vendapagamento
             ADD CONSTRAINT vendapagamento_caixa_id_foreign
             FOREIGN KEY (caixa_id) REFERENCES caixa (id)
             ON DELETE SET NULL ON UPDATE NO ACTION`
        )
      }
    })
  }

  async down() {
    this.defer(async (db) => {
      if (!(await temTabela(db, this.tableName))) return

      if (await temRestricao(db, this.tableName, 'vendapagamento_caixa_id_foreign')) {
        await db.rawQuery(
          `ALTER TABLE vendapagamento DROP FOREIGN KEY vendapagamento_caixa_id_foreign`
        )
      }

      if (await temIndice(db, this.tableName, 'vendapagamento_caixa_id_index')) {
        await db.rawQuery(`DROP INDEX vendapagamento_caixa_id_index ON vendapagamento`)
      }

      if (await temColuna(db, this.tableName, 'caixa_id')) {
        await db.rawQuery(`ALTER TABLE vendapagamento DROP COLUMN caixa_id`)
      }
    })
  }
}
