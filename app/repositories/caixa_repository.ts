import { DateTime } from 'luxon'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import db from '@adonisjs/lucid/services/db'
import caixa from '#models/caixa'
import vendas from '#models/faturacao/vendas'
import User from '#models/user'
import { proximoNumeroPorEmpresa } from '../helpers/sequencial_numero.js'
import { CaixaQueryDTO, CloseCaixaDTO, OpenCaixaDTO, ReOpenCaixaDTO } from '#dtos/caixa_dto'
import CaixaAlreadyOpenException from '#exceptions/caixa_already_open_exception'
import UnAuthorizedCaixaException from '#exceptions/un_authorized_caixa_exception'
import { userBelongsToPOS, userHasRole } from '../helpers/Utils.js'
import { applyCommonFilters, FieldSpec } from '../helpers/query_filters.js'
import CaixaAlreadyClosedException from '#exceptions/caixa_already_closed_exception'
import CaixaIsAlreadyOpenException from '#exceptions/caixa_is_already_open_exception'
import UserIsNotAPosWorkerException from '#exceptions/user_is_not_a_pos_worker_exception'
import CaixaHasOpenVendaException from '#exceptions/caixa_has_open_venda_exception'
import FechoDiarioRepository from './fecho_diario_repository.js'
import {
  STATUS_COM_DINHEIRO_RECEBIDO,
  SQL_CAIXA_DO_PAGAMENTO,
  soDinheiroRecebido,
} from '../helpers/dinheiro_recebido.js'

/** Estados de venda cujo `total` já reflecte dinheiro efectivamente cobrado nesta caixa —
 * 'aberta'/'cancelada' nunca têm `total` preenchido (só é calculado no fecho). */
const STATUS_VENDA_CONTABILIZADA = STATUS_COM_DINHEIRO_RECEBIDO

/** O que entrou numa caixa por um método de pagamento ("Numerário", "TPA", ...). */
export interface RecebidoPorMetodo {
  metodo_pagamento_id: string
  metodo_pagamento_nome: string
  pagamentos_quantidade: number
  valor_total: number
}

const CAIXA_FILTER_FIELDS: FieldSpec[] = [
  { kind: 'like', column: 'caixa.observacoes', key: 'observacoes' },
  { kind: 'exact', column: 'caixa.status', key: 'status' },
  { kind: 'exact', column: 'caixa.data_fecho', key: 'data_fecho' },
  { kind: 'range', column: 'caixa.total_vendas', startKey: 'total_vendas_start', endKey: 'total_vendas_end', exactKey: 'total_vendas' },
  { kind: 'range', column: 'caixa.valor_inicial', startKey: 'valor_inicial_start', endKey: 'valor_inicial_end', exactKey: 'valor_inicial' },
  { kind: 'range', column: 'caixa.total_caixa', startKey: 'total_caixa_start', endKey: 'total_caixa_end', exactKey: 'total_caixa' },
]

export default class caixaRepository {
  baseQuery() {
    return caixa.query()
  }

  /** Filtros partilhados por `paginate` e `listByUser` — antes duplicados linha a linha nos dois métodos. */
  private applyFilters(query: any, filter?: CaixaQueryDTO) {
    return applyCommonFilters(query, filter, { table: 'caixa', fields: CAIXA_FILTER_FIELDS })
  }

  /** Uma caixa não pode ser fechada enquanto tiver uma venda aberta associada. */
  private async assertNoVendaAberta(caixaId: string) {
    const vendaAberta = await vendas.query().where('caixa_id', caixaId).where('status', 'aberta').first()
    if (vendaAberta) {
      throw new CaixaHasOpenVendaException()
    }
  }

  /**
   * Recalcula `total_vendas`/`total_caixa` a partir das vendas actuais desta caixa — chamado
   * sempre que uma venda é fechada, cancelada, ou sofre um reembolso (total ou parcial), para
   * que os totais nunca fiquem desalinhados com o que realmente aconteceu às vendas. Soma
   * `vendas.total`, que já reflecte qualquer reembolso parcial (recalculado em
   * `produtos_reembolso_repository`) — não precisa de subtrair reembolsos à parte.
   */
  async recalcularTotais(caixaId: string, trx?: TransactionClientContract) {
    const vendasDaCaixa = await vendas
      .query(trx ? { client: trx } : undefined)
      .where('caixa_id', caixaId)
      .whereIn('status', STATUS_VENDA_CONTABILIZADA)
      .select('vendas.*')

    const totalVendas = vendasDaCaixa.reduce((soma, venda) => soma + Number(venda.total), 0)

    /*
     * ── O dinheiro em caixa deixou de ser a soma das vendas ────────────────────
     *
     * Era, e podia ser, enquanto nenhuma venda fechava sem o pagamento completo. A
     * venda a crédito acabou com isso: fecha, entra em `total_vendas`, e não põe um
     * kwanza na gaveta. Continuar a somá-la a `total_caixa` daria uma caixa a
     * declarar dinheiro que ninguém recebeu — e o fecho do dia a acusar uma falta
     * do valor exacto da venda a prazo.
     *
     * `total_vendas` fica como está: é volume de negócio, e uma venda a prazo é uma
     * venda. `total_caixa` passa a ser o dinheiro que de facto lá está.
     *
     * ── A fórmula, e porque é que é um mínimo ─────────────────────────────────
     *
     *     dinheiro retido = min(pagamentos da venda, total actual da venda)
     *
     * Parece torcido e é a única expressão que responde certo aos quatro casos —
     * verificado um a um, porque cada um deles já partiu uma versão mais simples:
     *
     *   venda a pronto     pagou 1.000, total 1.000  →  1.000   (a soma de sempre)
     *   venda a crédito    pagou     0, total 1.000  →      0   (não entrou nada)
     *   adiantamento       pagou 1.000, total 1.000  →  1.000   (entrou mesmo)
     *   reembolso parcial  pagou 1.000, total   700  →    700   (devolveu 300)
     *
     * Somar só os pagamentos falha o reembolso: as linhas de `vendapagamento`
     * ficam lá, e a caixa continuaria a declarar dinheiro que saiu pela porta.
     * Somar só `vendas.total` falha o crédito. O mínimo apanha os dois, porque um
     * reembolso reduz `vendas.total` e uma venda a prazo nunca teve pagamento.
     */
    /*
     * ── O dinheiro é o que ENTROU nesta caixa, não o das vendas dela ──────────────
     *
     * Os pagamentos vêm pela caixa ONDE ENTRARAM (`SQL_CAIXA_DO_PAGAMENTO`): a da própria
     * venda quando o cliente pagou no acto — o caso de sempre —, ou a de quem recebeu quando
     * uma venda a prazo foi paga depois. O quinto caso da lista acima:
     *
     *   venda a prazo      pagou 1.000 (hoje, nesta caixa), total 1.000
     *     nesta caixa (a de hoje)             →  1.000
     *     na caixa onde a venda foi feita     →      0   (fechou sem dinheiro, e continua a não ter)
     *
     * O mínimo continua por VENDA: um reembolso depois do recebimento reduz `vendas.total` e o
     * dinheiro devolvido sai da gaveta onde o recebimento entrou.
     */
    const pagamentos = (await soDinheiroRecebido(
      db
        .from('vendapagamento')
        .if(Boolean(trx), (q) => q.useTransaction(trx!))
        .join('vendas', 'vendas.id', 'vendapagamento.venda_id')
        .whereRaw(`${SQL_CAIXA_DO_PAGAMENTO} = ?`, [caixaId])
    )
      .groupBy('vendas.id', 'vendas.total')
      .select('vendas.id as venda_id', 'vendas.total as venda_total')
      .sum('vendapagamento.valor as pago')) as {
      venda_id: string
      venda_total: string | number
      pago: string | number | null
    }[]

    const totalRecebido = pagamentos.reduce(
      (soma, p) => soma + Math.min(Number(p.pago ?? 0), Number(p.venda_total)),
      0
    )

    const registoCaixaQuery = caixa.query(trx ? { client: trx } : undefined)
    const registoCaixa = await registoCaixaQuery.where('caixa.id', caixaId).select('caixa.*').firstOrFail()

    registoCaixa.total_vendas = totalVendas
    registoCaixa.total_caixa = Number(registoCaixa.valor_inicial) + totalRecebido
    await registoCaixa.save()

    return registoCaixa
  }

  /**
   * Recalcula TODAS as caixas em que uma venda tem dinheiro: a caixa onde foi feita e as
   * caixas onde os seus pagamentos entraram.
   *
   * Para vendas pagas no acto são a mesma, e isto equivale a `recalcularTotais(venda.caixa_id)`.
   * Para uma venda a prazo recebida depois são duas — e um reembolso, que reduz `vendas.total`,
   * tem de actualizar a caixa onde o dinheiro está (a de quem recebeu) e não só a da venda, que
   * já fechou. Sem isto o reembolso deixava a caixa de hoje a declarar dinheiro já devolvido.
   */
  async recalcularTotaisDaVenda(vendaId: string, trx?: TransactionClientContract) {
    const venda = await vendas
      .query(trx ? { client: trx } : undefined)
      .where('id', vendaId)
      .select('id', 'caixa_id')
      .firstOrFail()

    const ids = new Set<string>()
    if (venda.caixa_id) ids.add(venda.caixa_id)

    const destinos = (await db
      .from('vendapagamento')
      .if(Boolean(trx), (q) => q.useTransaction(trx!))
      .where('vendapagamento.venda_id', vendaId)
      .whereNotNull('vendapagamento.caixa_id')
      .distinct('vendapagamento.caixa_id')) as { caixa_id: string }[]

    for (const d of destinos) ids.add(d.caixa_id)

    for (const id of ids) {
      await this.recalcularTotais(id, trx)
    }
  }

  /**
   * A caixa que este utilizador tem ABERTA nesta empresa, ou `null`.
   *
   * É onde entra o dinheiro de um recebimento: a caixa de quem o recebe, não a da venda. O
   * mesmo critério de `vendas_repository.create()` (caixa do utilizador, aberta, da empresa) —
   * mas sem o fecho automático de caixas de dias anteriores, que é um efeito colateral
   * próprio de abrir/vender e não de consultar.
   */
  async abertaDoUtilizador(
    userId: string | null | undefined,
    companyAlias: string,
    trx?: TransactionClientContract
  ) {
    if (!userId) return null

    return caixa
      .query(trx ? { client: trx } : undefined)
      .join('pos', 'pos.id', 'caixa.pos_id')
      .join('empresa', 'empresa.id', 'pos.empresa_id')
      .where('empresa.company_alias', companyAlias)
      .where('caixa.user_id', userId)
      .where('caixa.status', 'Aberto')
      .whereNull('caixa.deleted_at')
      .orderBy('caixa.created_at', 'desc')
      .select('caixa.*')
      .first()
  }

  /**
   * Acrescenta a cada caixa `recebido_por_metodo`: o dinheiro que entrou nela, método a
   * método. É o que responde a "quanto entrou em mão e quanto pelo TPA" — o `total_caixa`
   * sozinho soma tudo e não diz por onde.
   *
   * Os métodos vêm de `metodopagamento` (por empresa), nunca de uma lista fixa: o que uma
   * empresa chama "Numerário" outra chama "Dinheiro", e o TPA pode ter o nome do banco.
   *
   * Uma só query para todas as caixas da página (agrupada por caixa e método), e não uma
   * por caixa. O isolamento por empresa vem de graça: os ids são os de caixas que o
   * chamador já obteve filtradas pela empresa.
   *
   * ── O que NÃO é ───────────────────────────────────────────────────────────────
   *
   * É dinheiro RECEBIDO (bruto), pela mesma regra do relatório por método de pagamento
   * (`soDinheiroRecebido`). Não desconta devoluções: um reembolso reduz `vendas.total` e
   * `total_caixa`, mas o sistema não regista por que método a devolução saiu, e inventar
   * essa atribuição seria pior do que não a fazer. Uma venda a prazo só entra aqui quando é
   * RECEBIDA, e na caixa de quem a recebeu (ver `SQL_CAIXA_DO_PAGAMENTO`): até lá não tem
   * pagamento, e nunca pôs um kwanza na caixa onde foi feita.
   */
  async anexarRecebidoPorMetodo<T extends caixa>(caixas: T[]): Promise<T[]> {
    if (caixas.length === 0) return caixas

    // Pela caixa ONDE O DINHEIRO ENTROU (`SQL_CAIXA_DO_PAGAMENTO`), não pela da venda: o
    // recebimento de uma venda a prazo entra na caixa de quem o recebeu.
    const ids = caixas.map((c) => c.id)
    const linhas = (await soDinheiroRecebido(
      db
        .from('vendapagamento')
        .join('vendas', 'vendas.id', 'vendapagamento.venda_id')
        .join('metodopagamento', 'metodopagamento.id', 'vendapagamento.metodo_pagamento_id')
        .whereRaw(`${SQL_CAIXA_DO_PAGAMENTO} IN (${ids.map(() => '?').join(', ')})`, ids)
    )
      .groupByRaw(`${SQL_CAIXA_DO_PAGAMENTO}, metodopagamento.id, metodopagamento.nome`)
      .select(
        db.raw(`${SQL_CAIXA_DO_PAGAMENTO} AS caixa_id`),
        'metodopagamento.id as metodo_pagamento_id',
        'metodopagamento.nome as metodo_pagamento_nome'
      )
      .count('vendapagamento.id as pagamentos_quantidade')
      .sum('vendapagamento.valor as valor_total')) as any[]

    const porCaixa = new Map<string, RecebidoPorMetodo[]>()
    for (const linha of linhas) {
      const lista = porCaixa.get(linha.caixa_id) ?? []
      lista.push({
        metodo_pagamento_id: linha.metodo_pagamento_id,
        metodo_pagamento_nome: linha.metodo_pagamento_nome,
        pagamentos_quantidade: Number(linha.pagamentos_quantidade),
        valor_total: Number(linha.valor_total ?? 0),
      })
      porCaixa.set(linha.caixa_id, lista)
    }

    for (const c of caixas) {
      // Do maior para o menor: o método por onde mais entrou vem primeiro.
      const recebido = (porCaixa.get(c.id) ?? []).sort((a, b) => b.valor_total - a.valor_total)
      c.$extras.recebido_por_metodo = recebido
      // `$extras` só chega ao JSON com `serializeExtras` definido por instância — o mesmo
      // padrão do catálogo de produtos e das vendas. Sem isto o campo desaparecia da
      // resposta sem erro nenhum.
      ;(c as any).serializeExtras = () => c.$extras
    }

    return caixas
  }

  async paginate(page = 1, limit = 20, filter?: CaixaQueryDTO) {
    let query = this.applyFilters(this.baseQuery(), filter)

    // user_id filter
    if (filter?.user_id) {
      query = query.where('caixa.user_id', filter.user_id)
    }

    // empresa filters
    if (filter?.company_alias) {
      query = query
        .join('user', 'caixa.user_id', 'user.id')
        .join('empresa', 'empresa.id', 'user.empresa_id')
        .where('empresa.company_alias', filter.company_alias)
    }

    if (filter?.empresa_id && !filter?.company_alias) {
      query = query
        .join('user', 'caixa.user_id', 'user.id')
        .where('user.empresa_id', filter.empresa_id)
        .where('caixa.empresa_id', filter.empresa_id)
    }
    const paginador = await query.select('caixa.*').paginate(page, limit)
    await this.anexarRecebidoPorMetodo(paginador.all())
    return paginador
  }

  async findOrFail(id: string, company_alias?: string) {
    let query = this.baseQuery().where('caixa.id', id)
    if (company_alias) {
      query = query
        .join('user', 'caixa.user_id', 'user.id')
        .join('empresa', 'empresa.id', 'user.empresa_id')
        .where('empresa.company_alias', company_alias)
    }
    return await query.select('caixa.*').firstOrFail()
  }

  async open(data: OpenCaixaDTO) {
    // verificar se o user é funcionário do POS indicado.
    const userIsPosWorker= await userBelongsToPOS(data.user_id,data.pos_id)
    if(!userIsPosWorker && !(await userHasRole(data.user_id!, ['Admin']))){
      throw new UserIsNotAPosWorkerException()
    }
    // Uma caixa deixada aberta de um dia anterior não pode travar a abertura da caixa de
    // hoje. Sem isto o utilizador ficava sem saída: a venda recusava por a caixa ser de
    // ontem, e abrir uma nova recusava com "já tem uma caixa aberta". Fecha-se primeiro
    // (anulando as vendas que lá ficaram por concluir) e só depois se avalia o resto.
    await new FechoDiarioRepository().fecharCaixasDeDiasAnteriores(data.user_id!)

    // verificar se tem um caixa aberto deste user
    const caixaAberto = await this.baseQuery()
      .join('user', 'caixa.user_id', 'user.id')
      .join('empresa', 'empresa.id', 'user.empresa_id')
      .where('caixa.status', 'Aberto')
      .where('empresa.company_alias', data.company_alias)
      .where('caixa.user_id', data.user_id)
      .select('caixa.*')
      .first()

    if (caixaAberto) {
      throw new CaixaAlreadyOpenException()
    }

    // checar o dia caixa aberto no dia de hoje
    const hoje = new Date()
    hoje.setHours(0, 0, 0, 0)
    const caixaHoje = await this.baseQuery()
      .join('user', 'caixa.user_id', 'user.id')
      .join('empresa', 'empresa.id', 'user.empresa_id')
      .where('caixa.status', 'Fechado')
      .where('empresa.company_alias', data.company_alias)
      .where('caixa.user_id', data.user_id)
      .where('caixa.created_at', '>=', hoje)
      .select('caixa.*')
      .first()

    if (caixaHoje?.status.toLocaleLowerCase() === 'fechado') {
      return this.reopen(caixaHoje.id,{...data})
    }

    //validar
    const { company_alias, ...dadosRecebidos } = data

    // Abrir a caixa no zero é legítimo (um posto que só recebe por transferência não tem
    // fundo de maneio), e o `valor_inicial` é opcional. A coluna já tem DEFAULT 0, mas o
    // MySQL não devolve ao Lucid o default que aplicou no INSERT — sem isto a resposta do
    // `POST caixas` trazia `valor_inicial: undefined` até alguém reler a caixa da BD.
    const caixaData = { ...dadosRecebidos, valor_inicial: dadosRecebidos.valor_inicial ?? 0 }

    // Resolver a empresa via user.empresa_id (mesma cadeia já tratada como
    // autoritativa neste repositório, ver caixaAberto/caixaHoje acima) para a
    // numeração sequencial — fica null se o utilizador não tiver empresa (ex.:
    // Platform_Admin), caso em que a caixa também fica sem numero.
    const user = await User.findOrFail(data.user_id!)
    if (!user.empresa_id) {
      return await caixa.create({ ...caixaData, status: 'Aberto' })
    }

    return await db.transaction(async (trx) => {
      const numero = await proximoNumeroPorEmpresa(trx, user.empresa_id!, caixa)
      return caixa.create(
        { ...caixaData, status: 'Aberto', empresa_id: user.empresa_id, numero },
        { client: trx }
      )
    })
  }

  async close(id: string, data: CloseCaixaDTO) {
    const caixa = await this.findOrFail(id, data.company_alias)

    if (
      caixa.user_id !== data.user_id &&
      !(await userHasRole(data.user_id!, ['Admin', 'Gerente', 'Supervisor']))
    ) {
      throw new UnAuthorizedCaixaException()
    }

    if (caixa.status.toLocaleLowerCase() === 'fechado') {
      throw new CaixaAlreadyClosedException()
    }
    await this.assertNoVendaAberta(caixa.id)

    const { company_alias, ...caixaData } = data
    caixa.merge({ ...caixaData, status: 'Fechado', data_fecho: DateTime.now() })
    await caixa.save()
    return caixa
  }

  async reopen(id: string, data: ReOpenCaixaDTO) {
    const caixa = await this.findOrFail(id, data.company_alias)
    
    if (
      caixa.user_id !== data.user_id &&
      !(await userHasRole(data.user_id!, ['Admin', 'Gerente', 'Supervisor']))
    ) {
      throw new UnAuthorizedCaixaException()
    }
    if (caixa.status.toLocaleLowerCase() === 'aberto') {
      throw new CaixaIsAlreadyOpenException()
    }

    const { company_alias, ...caixaData } = data
    caixa.merge({ ...caixaData, status: 'Aberto', data_fecho: null })
    await caixa.save()
    return caixa
  }

  async destroy(id: string, data: CloseCaixaDTO | ReOpenCaixaDTO) {

    const caixa = await this.findOrFail(id, data.company_alias)

    if (
      caixa.user_id !== data.user_id &&
      !(await userHasRole(data.user_id!, ['Admin', 'Gerente', 'Supervisor']))
    ) {
      throw new UnAuthorizedCaixaException()
    }

    const isOpen = caixa.status.toLocaleLowerCase() === 'aberto'
    // verificar se a pretenção da execução desta função é reabrir um caixa  e caso seja, faça uma verficação se já existe um caixa aberto do mesmo responsável do caixa
    if (!isOpen) {
      const caixaAberto = await this.baseQuery()
        .join('user', 'caixa.user_id', 'user.id')
        .join('empresa', 'empresa.id', 'user.empresa_id')
        .where('caixa.status', 'aberto')
        .where('empresa.company_alias', data.company_alias!)
        .where('caixa.user_id', caixa.user_id)
        .select('caixa.*')
        .first()

      if (caixaAberto) {
        throw new CaixaAlreadyOpenException()
      }
    } else {
      await this.assertNoVendaAberta(caixa.id)
    }
    const { company_alias, user_id, ...caixaData } = data

    caixa.merge({
      ...caixaData,
      status: isOpen ? 'Fechado' : 'Aberto',
      data_fecho: isOpen ? DateTime.now() : null,
    })

    await caixa.save()
    return caixa
  }

  async listByUser(user_id: string, filter?: CaixaQueryDTO) {
    const query = this.applyFilters(this.baseQuery().where('caixa.user_id', user_id), filter)
    const paginador = await query.select('caixa.*').paginate(filter?.page ?? 1, filter?.limit ?? 20)
    await this.anexarRecebidoPorMetodo(paginador.all())
    return paginador
  }
}
