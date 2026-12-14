import { Exception } from '@adonisjs/core/exceptions'

/**
 * O método de pagamento indicado não existe nesta empresa (ou não foi indicado).
 *
 * É a segunda defesa: o validator do pedido já recusa um método de outra empresa com uma
 * mensagem por campo. Isto cobre quem chama o repositório directamente — e a corrida em que o
 * método é apagado entre a validação e a gravação.
 */
export default class MetodoPagamentoInvalidoException extends Exception {
  static status = 400
  static code = 'METODO_PAGAMENTO_INVALIDO'
  static message = 'Indique um método de pagamento válido da sua empresa.'
}
