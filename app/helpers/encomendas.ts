/*
 * A vida de uma encomenda online:
 *   por_confirmar → (a_orcamentar →) aguarda_pagamento → por_entregar → entregue
 * com `reclamada` (o cliente diz que não recebeu) e `cancelada` (antes de paga).
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import env from '#start/env'

export const ESTADOS_DA_ENCOMENDA = [
  'por_confirmar',
  'a_orcamentar',
  'aguarda_pagamento',
  'por_entregar',
  'entregue',
  'reclamada',
  'cancelada',
] as const

export type EstadoDaEncomenda = (typeof ESTADOS_DA_ENCOMENDA)[number]

export const MAXIMO_DE_TENTATIVAS = 5

const assinar = (texto: string) => createHmac('sha256', env.get('APP_KEY')).update(texto).digest()

export const gerarReferencia = () =>
  `EN-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${randomBytes(3).toString('hex').toUpperCase()}`

/*
 * A chave do cliente e o código de entrega derivam do id: não há segredo guardado na base,
 * e a loja pode voltar a mostrá-los a quem tem direito.
 */
export const chaveDoCliente = (id: string) => assinar(`encomenda:cliente:${id}`).toString('hex').slice(0, 32)

export const codigoDeEntrega = (id: string) =>
  String(assinar(`encomenda:entrega:${id}`).readUInt32BE(0) % 1_000_000).padStart(6, '0')

export function iguais(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
}
