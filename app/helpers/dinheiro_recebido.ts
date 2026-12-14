/**
 * O que é "dinheiro recebido", numa só definição.
 *
 * Quatro sítios somam `vendapagamento` — o relatório por método de pagamento, o
 * `valor_recebido_mes` do dashboard, as entradas do fluxo de caixa e o dinheiro por
 * método de cada caixa — e têm de dar o mesmo número para o mesmo dinheiro. Quando só
 * um deles tinha as condições, o mesmo mês mostrava um "recebido" num ecrã e outro,
 * menor, noutro: os outros contavam pagamentos desfeitos e de vendas canceladas.
 */

/**
 * Estados de venda cujos pagamentos são dinheiro que de facto entrou:
 *  - `fechada`: a venda concluiu-se;
 *  - `reembolsada`: o dinheiro entrou, e a devolução é OUTRO movimento (a mesma convenção
 *    de `caixa.total_vendas`, que soma estes dois estados).
 *
 * Ficam de fora `aberta` (ainda não está confirmado) e `cancelada` — `cancel()` só muda o
 * estado da venda e deixa as linhas de `vendapagamento` lá, mas o dinheiro nunca entrou.
 */
export const STATUS_COM_DINHEIRO_RECEBIDO = ['fechada', 'reembolsada']

/**
 * Aplica a regra à query de quem soma pagamentos: pagamento não apagado (o vendedor pode
 * desfazer um pagamento enquanto a venda está aberta, e `vendas_repository.close()` já os
 * ignora), de uma venda fechada ou reembolsada.
 *
 * A query já tem de ter `vendapagamento` e `vendas` juntos.
 */
export const soDinheiroRecebido = <Q extends { whereNull: any; whereIn: any }>(query: Q): Q =>
  query.whereNull('vendapagamento.deleted_at').whereIn('vendas.status', STATUS_COM_DINHEIRO_RECEBIDO)

/**
 * A caixa onde o dinheiro de um pagamento entrou.
 *
 * Quase sempre é a da própria venda (`vendas.caixa_id`) — o cliente pagou no acto. Mas uma
 * venda a prazo é recebida semanas depois, quando a caixa onde foi feita já fechou, e o
 * dinheiro entra na gaveta de quem o recebe HOJE. Esse pagamento traz a sua própria
 * `vendapagamento.caixa_id`; sem ela, vale a da venda.
 *
 * Todo o sítio que agrega dinheiro POR CAIXA (ou por quem a opera) tem de usar esta expressão
 * em vez de `vendas.caixa_id`: se um deles a esquecer, o recebimento de uma venda a prazo
 * aparece na caixa que já fechou e a de hoje fica a dever dinheiro que tem na gaveta.
 *
 * A query já tem de ter `vendapagamento` e `vendas` juntos.
 */
export const SQL_CAIXA_DO_PAGAMENTO = 'COALESCE(vendapagamento.caixa_id, vendas.caixa_id)'

/** `INNER JOIN` da caixa pelo critério acima — para `query.joinRaw(...)`, no sítio do `join('caixa', ...)`. */
export const JOIN_CAIXA_DO_PAGAMENTO = `INNER JOIN caixa ON caixa.id = ${SQL_CAIXA_DO_PAGAMENTO}`
