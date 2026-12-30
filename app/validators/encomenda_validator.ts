import vine from '@vinejs/vine'
import { ESTADOS_DA_ENCOMENDA } from '../helpers/encomendas.js'

// Sem `.escape()` em nada: nomes e moradas com apóstrofo têm de ficar como foram escritos.
const dinheiro = () => vine.number().min(0).max(999_999_999)

export const createEncomendaValidator = vine.compile(
  vine.object({
    cliente_nome: vine.string().trim().minLength(2).maxLength(120),
    cliente_telefone: vine.string().trim().regex(/^[0-9+ ]{9,20}$/),
    cliente_nif: vine.string().trim().maxLength(30).optional(),
    cliente_id: vine.string().uuid().optional(),
    cliente_email: vine.string().trim().email().maxLength(254),
    loja_nome: vine.string().trim().maxLength(40).optional(),
    loja_destaque: vine.string().trim().maxLength(20).optional(),
    loja_cor: vine.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    loja_url: vine.string().trim().maxLength(200).regex(/^https?:\/\/[^\s/?#]+$/),
    notas: vine.string().trim().maxLength(500).optional(),
    linhas: vine
      .array(
        vine.object({
          nome: vine.string().trim().maxLength(255),
          numero: vine.number().min(0).withoutDecimals(),
          quantidade: vine.number().min(1).max(100_000).withoutDecimals(),
          opcoes: vine.string().maxLength(600).optional(),
          design: vine.string().maxLength(700).optional(),
          valor: dinheiro().nullable(),
          natureza: vine.enum(['fisico', 'servico', 'digital'] as const),
        })
      )
      .minLength(1)
      .maxLength(50),
    taxa: dinheiro(),
    /** Há algo cujo preço só a loja pode dizer (design à medida, verso, revisão). */
    por_orcamentar: vine.boolean().optional(),
    lat: vine.number().min(-90).max(90).optional(),
    lng: vine.number().min(-180).max(180).optional(),
    morada: vine.string().trim().maxLength(300).optional(),
  })
)

export const chaveDaEncomendaValidator = vine.compile(
  vine.object({ chave: vine.string().maxLength(64) })
)

export const reenviarLinkValidator = vine.compile(
  vine.object({
    referencia: vine.string().trim().maxLength(20),
    email: vine.string().trim().maxLength(254),
  })
)

export const comprovativoValidator = vine.compile(
  vine.object({
    chave: vine.string().maxLength(64),
    comprovativo: vine.string().trim().minLength(3).maxLength(80),
  })
)

export const recepcaoValidator = vine.compile(
  vine.object({
    chave: vine.string().maxLength(64),
    recebeu: vine.boolean(),
    /** O código que o comprador recebeu por email; obrigatório para dizer que recebeu. */
    codigo: vine.string().trim().regex(/^\d{6}$/).optional().requiredWhen('recebeu', '=', true),
    motivo: vine.string().trim().maxLength(400).optional(),
  })
)

export const listaDeEncomendasValidator = vine.compile(
  vine.object({
    page: vine.number().min(1).withoutDecimals().optional(),
    limit: vine.number().min(1).max(100).withoutDecimals().optional(),
    estado: vine.enum(ESTADOS_DA_ENCOMENDA).optional(),
    referencia: vine.string().trim().maxLength(20).optional(),
  })
)

export const precoDaEncomendaValidator = vine.compile(
  vine.object({ total: vine.number().min(0.01).max(999_999_999) })
)

export const codigoDeEntregaValidator = vine.compile(
  vine.object({
    codigo: vine.string().trim().regex(/^\d{6}$/),
    referencia: vine.string().trim().maxLength(20),
  })
)
