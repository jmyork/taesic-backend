import Empresa from '#models/empresa'
import Factura from '#models/faturacao/factura'
import type EncomendaOnline from '#models/encomenda_online'
import { referenciaDe } from './tipos_de_documento.js'

/** O que o comprador vê da factura, no email e na página da encomenda. */
export async function facturaDaEncomenda(e: EncomendaOnline) {
  if (!e.factura_id) return null
  const factura = await Factura.query()
    .where('id', e.factura_id)
    .where('empresa_id', e.empresa_id)
    .first()
  if (!factura) return null
  const empresa = await Empresa.findOrFail(e.empresa_id)
  return {
    referencia: referenciaDe(factura.tipo, factura.serie!, factura.numero),
    tipo: factura.tipo,
    data: factura.data_emissao.toFormat('dd/MM/yyyy'),
    anulada: factura.status === 'anulada',
    emitente: { nome: empresa.nome, nif: empresa.nif, morada: empresa.localizacao ?? null },
    cliente: { nome: factura.cliente_nome, nif: factura.cliente_nif },
    total: Number(factura.total),
  }
}
