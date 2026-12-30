import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import EncomendaOnline from '#models/encomenda_online'
import type { LinhaDaEncomenda } from '#models/encomenda_online'
import {
  codigoDeEntrega,
  gerarReferencia,
  iguais,
  MAXIMO_DE_TENTATIVAS,
  type EstadoDaEncomenda,
} from '../helpers/encomendas.js'

type Nova = {
  cliente_nome: string
  cliente_telefone: string
  cliente_nif?: string
  cliente_id?: string
  cliente_email: string
  nif_nome?: string
  loja_url: string
  loja_nome?: string
  loja_destaque?: string
  loja_cor?: string
  notas?: string
  linhas: LinhaDaEncomenda[]
  taxa: number
  por_orcamentar?: boolean
  lat?: number
  lng?: number
  morada?: string
}

const centimos = (n: number) => Math.round(n * 100) / 100

export default class EncomendaRepository {
  async criar(empresaId: string, dados: Nova) {
    const { por_orcamentar: porOrcamentar, ...resto } = dados
    const subtotal = centimos(dados.linhas.reduce((s, l) => s + (l.valor ?? 0), 0))
    const semPreco = porOrcamentar || dados.linhas.some((l) => l.valor === null)
    return EncomendaOnline.create({
      ...resto,
      empresa_id: empresaId,
      referencia: gerarReferencia(),
      // Só conta depois de o comprador a confirmar pelo link do email.
      estado: 'por_confirmar',
      subtotal,
      total: semPreco ? null : centimos(subtotal + dados.taxa),
      tentativas: 0,
    })
  }

  procurar(empresaId: string, referencia: string) {
    return EncomendaOnline.query()
      .where('empresa_id', empresaId)
      .where('referencia', referencia.trim().toUpperCase())
      .first()
  }

  obter(empresaId: string, id: string) {
    return EncomendaOnline.query().where('empresa_id', empresaId).where('id', id).firstOrFail()
  }

  async listar(
    empresaId: string,
    f: { page?: number; limit?: number; estado?: string; referencia?: string }
  ) {
    const query = EncomendaOnline.query().where('empresa_id', empresaId)
    if (f.estado) query.where('estado', f.estado)
    if (f.referencia) query.where('referencia', 'like', `%${f.referencia.toUpperCase()}%`)
    return query.orderBy('created_at', 'desc').paginate(f.page ?? 1, f.limit ?? 20)
  }

  async contar(empresaId: string) {
    const linhas = await db
      .from('encomenda_online')
      .where('empresa_id', empresaId)
      .groupBy('estado')
      .select('estado')
      .count('* as total')
    return Object.fromEntries(linhas.map((l) => [l.estado, Number(l.total)]))
  }

  /**
   * Muda o estado só se a encomenda ainda estiver num dos de partida: dois cliques, ou
   * dois utilizadores ao mesmo tempo, não repetem a passagem.
   */
  async passar(
    encomenda: EncomendaOnline,
    de: EstadoDaEncomenda[],
    valores: Record<string, unknown>,
    trx?: TransactionClientContract
  ) {
    const resultado: any = await EncomendaOnline.query({ client: trx })
      .where('id', encomenda.id)
      .whereIn('estado', de)
      .update({ ...valores, updated_at: DateTime.now().toSQL({ includeOffset: false }) })
    const mudou = Number(Array.isArray(resultado) ? resultado[0] : resultado) === 1
    // Dentro de uma transacção relê quem a abriu, depois do commit.
    if (mudou && !trx) await encomenda.refresh()
    return mudou
  }

  confirmar(encomenda: EncomendaOnline) {
    return this.passar(encomenda, ['por_confirmar'], {
      estado: encomenda.total === null ? 'a_orcamentar' : 'aguarda_pagamento',
      confirmada_em: DateTime.now().toSQL({ includeOffset: false }),
    })
  }

  async confirmarEntrega(encomenda: EncomendaOnline, codigo: string, por: 'loja' | 'cliente' = 'loja') {
    if (encomenda.estado !== 'por_entregar' && encomenda.estado !== 'reclamada') return 'estado'
    if (encomenda.tentativas >= MAXIMO_DE_TENTATIVAS) return 'bloqueada'
    if (!iguais(codigo, codigoDeEntrega(encomenda.id))) {
      await EncomendaOnline.query().where('id', encomenda.id).increment('tentativas', 1)
      return 'errado'
    }
    const mudou = await this.passar(encomenda, ['por_entregar', 'reclamada'], {
      estado: 'entregue',
      entregue_em: DateTime.now().toSQL({ includeOffset: false }),
      entregue_por: por,
      tentativas: 0,
    })
    return mudou ? 'ok' : 'estado'
  }
}
