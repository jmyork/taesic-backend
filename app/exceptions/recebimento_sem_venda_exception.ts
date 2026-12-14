import { Exception } from '@adonisjs/core/exceptions'

/**
 * O dinheiro de um pagamento pertence a UMA venda (`vendapagamento.venda_id`). Um documento que
 * não aponta a uma venda só — uma factura global que agrupa várias — não tem a que o lançar, e
 * emitir o recibo sem lançar o dinheiro deixaria a caixa e os relatórios sem ver o recebimento.
 *
 * Recusa-se em vez de se emitir só o recibo: a alternativa é o buraco que esta regra existe
 * para fechar.
 */
export default class RecebimentoSemVendaException extends Exception {
  static status = 422
  static code = 'RECEBIMENTO_SEM_VENDA'
  static message =
    'Este documento não está ligado a uma única venda, por isso o recebimento não pode ser lançado na caixa.'
}
