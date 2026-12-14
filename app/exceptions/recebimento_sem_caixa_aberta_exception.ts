import { Exception } from '@adonisjs/core/exceptions'

/**
 * Receber uma venda a prazo põe dinheiro na caixa de quem o recebe. Sem caixa aberta não há
 * onde o pôr — e um recibo emitido sem o dinheiro lançado em lado nenhum é exactamente o
 * buraco que esta regra existe para fechar.
 *
 * 422 como `UserHasNoOpenCaixaException`: o pedido está bem formado, falta um passo anterior.
 */
export default class RecebimentoSemCaixaAbertaException extends Exception {
  static status = 422
  static code = 'RECEBIMENTO_SEM_CAIXA_ABERTA'
  static message =
    'Abra a sua caixa antes de registar o recebimento: o dinheiro entra na caixa que tiver aberta.'
}
