import { contactProblem, noContact } from "./contact-filter";
import type { IdentityStatus, Person } from "./profile";
import { z } from "zod";
import type { AccountType } from "./account";
import { categoryById, subcategoryById } from "./categories";
import { ZONES } from "./regions";

export const PERIODS = [
  { id: "hora", label: "hora", column: "price_hour", field: "priceHour" },
  { id: "dia", label: "dia", column: "price_day", field: "priceDay" },
  { id: "semana", label: "semana", column: "price_week", field: "priceWeek" },
  { id: "mes", label: "mês", column: "price_month", field: "priceMonth" },
] as const;
export type PeriodId = (typeof PERIODS)[number]["id"];

export const MAX_PHOTOS = 3;
export const TITLE_MAX = 90;
export const DESCRIPTION_MAX = 6000;
export const PAGE_SIZE = 24;

const cents = z.number().int().positive("Informe um valor maior que zero").max(1_000_000_000, "Valor alto demais").nullable();
export const phoneSchema = z.string().transform(v => v.replace(/\D/g, ""))
  .refine(v => /^[1-9]{2}(9\d{8}|[2-5]\d{7})$/.test(v), "Informe o telefone com DDD");

const fields = z.object({
  category: z.string(),
  subcategory: z.string(),
  title: z.string().trim().min(5, "Use pelo menos 5 caracteres").max(TITLE_MAX).refine(...noContact),
  description: z.string().trim().min(20, "Descreva com pelo menos 20 caracteres").max(DESCRIPTION_MAX).refine(...noContact),
  attrs: z.record(z.string(), z.union([z.string().trim().max(80), z.array(z.string().max(80)).max(40)])).default({}),
  quantity: z.number().int("Use um número inteiro").min(1, "Informe ao menos 1").max(100_000),
  priceHour: cents, priceDay: cents, priceWeek: cents, priceMonth: cents,
  deposit: cents,
  condoFee: cents.default(null), iptu: cents.default(null),
  delivery: z.boolean(),
  cep: z.string().transform(v => v.replace(/\D/g, "")).refine(v => v === "" || v.length === 8, "CEP incompleto"),
  cityId: z.number({ error: "Escolha a cidade" }).int().positive("Escolha a cidade"),
  zone: z.string().max(40).nullable(),
  neighborhood: z.string().trim().min(2, "Informe o bairro").max(80).refine(...noContact),
  phone: z.union([z.literal("").transform(() => null), z.null(), phoneSchema]),
  images: z.array(z.uuid()).max(MAX_PHOTOS, `No máximo ${MAX_PHOTOS} fotos`),
});
const rules = z.check<z.output<typeof fields>>(payload => {
  const v = payload.value;
  const issue = (path: string[], message: string) => void payload.issues.push({ code: "custom", path, message, input: v });
  if (!v.priceHour && !v.priceDay && !v.priceWeek && !v.priceMonth)
    issue(["priceDay"], "Informe o preço de pelo menos um período");
  if (v.zone && !ZONES[v.cityId]?.includes(v.zone)) issue(["zone"], "Zona inválida para esta cidade");
  if (!categoryById(v.category)) return issue(["category"], "Escolha a categoria");
  const sub = subcategoryById(v.category, v.subcategory);
  if (!sub) return issue(["subcategory"], "Escolha o tipo");
  if (!sub.fees) for (const k of ["condoFee", "iptu"] as const) if (v[k]) issue([k], "Este tipo de anúncio não tem essa cobrança");
  const defs = sub.attrs ?? [];
  for (const key of Object.keys(v.attrs))
    if (!defs.some(d => d.key === key)) issue(["attrs", key], "Campo desconhecido");
  for (const d of defs) {
    const value = v.attrs[d.key];
    if (!value?.length) { if (d.required) issue(["attrs", d.key], "Campo obrigatório"); continue; }
    if (Array.isArray(value) !== (d.type === "multi")) { issue(["attrs", d.key], "Valor inválido"); continue; }
    if (Array.isArray(value)) { if (!value.every(x => d.options!.includes(x))) issue(["attrs", d.key], "Opção inválida"); continue; }
    const contact = d.type === "text" && contactProblem(value);
    if (contact) issue(["attrs", d.key], contact);
    if (d.type === "select" && !d.options!.includes(value)) issue(["attrs", d.key], "Opção inválida");
    if (d.type === "number" && !/^\d{1,7}([.,]\d{1,2})?$/.test(value)) issue(["attrs", d.key], "Use apenas números");
  }
});
// Por padrão o Zod pula esta etapa se um campo já falhou; aqui todos os erros têm de aparecer juntos.
rules._zod.def.when = p => {
  const v = p.value as { attrs?: unknown } | null;
  return typeof v?.attrs === "object" && v.attrs !== null;
};
export const listingInput = fields.check(rules);
export type ListingInput = z.input<typeof listingInput>;

const blank = (v: unknown) => (v === "" ? undefined : v);
const opt = <T extends z.ZodType>(s: T) => z.preprocess(blank, s.optional());
/** Filtros da busca: são exatamente os parâmetros da URL de /buscar. Valor inválido é ignorado. */
export const searchParams = z.object({
  q: opt(z.string().trim().max(100)).catch(undefined),
  // Link antigo ou digitado errado mostra tudo, em vez de uma lista vazia sem explicação.
  categoria: opt(z.string().refine(v => Boolean(categoryById(v)))).catch(undefined),
  sub: opt(z.string()).catch(undefined),
  uf: opt(z.string().length(2)).catch(undefined),
  regiao: opt(z.string().max(8)).catch(undefined),
  cidade: opt(z.coerce.number().int().positive().max(9_999_999)).catch(undefined),
  zona: opt(z.string().max(40)).catch(undefined),
  bairro: opt(z.string().max(80)).catch(undefined),
  periodo: opt(z.enum(["hora", "dia", "semana", "mes"])).catch(undefined),
  min: opt(z.coerce.number().min(0).max(10_000_000)).catch(undefined),
  max: opt(z.coerce.number().min(0).max(10_000_000)).catch(undefined),
  /** Soma condomínio e IPTU ao aluguel mensal na faixa e na ordenação. */
  taxas: opt(z.literal("1")).catch(undefined),
  entrega: opt(z.literal("1")).catch(undefined),
  anunciante: opt(z.enum(["pf", "pj"])).catch(undefined),
  dono: opt(z.uuid()).catch(undefined),
  ordem: opt(z.enum(["recentes", "menor", "maior"])).catch(undefined),
  pagina: opt(z.coerce.number().int().min(1).max(1000)).catch(undefined),
});
export type SearchParams = z.output<typeof searchParams>;

export type Attrs = Record<string, string | string[]>;
export type Photo = { id: string; url: string; thumb: string };
export type ListingCard = {
  id: number; title: string; category: string; subcategory: string;
  priceHour: number | null; priceDay: number | null; priceWeek: number | null; priceMonth: number | null;
  condoFee: number | null; iptu: number | null;
  /** Total do anunciante e quantas sobram, descontados os aluguéis em andamento ou já marcados. */
  quantity: number; available: number; /** O aluguel que termina primeiro, em AAAA-MM-DD. */ nextRental: { from: string; to: string } | null; delivery: boolean; status: "active" | "paused" | "removed"; removedReason: string | null;
  cityId: number; city: string; uf: string; regionId: string; zone: string | null; neighborhood: string;
  createdAt: string; thumb: string | null; photoCount: number; favorite: boolean;
  /** Devolução do último aluguel em aberto: até lá não pode ser excluído. Só vem em Meus anúncios. */
  rentedUntil?: string | null; /** Último dia em que o anúncio não pode ser excluído. */ heldUntil?: string | null;
};
export type ListingDetail = ListingCard & {
  description: string; attrs: Attrs; deposit: number | null; hasPhone: boolean;
  /** Quem está vendo e o anunciante já confirmaram o aluguel. */
  dealt: boolean;
  editedAt: string | null;
  photos: Photo[]; owner: Person; mine: boolean;
  /** Só vêm preenchidos para o próprio anunciante. */
  cep: string | null; phone: string | null;
};
export type SearchResult = { items: ListingCard[]; total: number; page: number; pages: number };
/** `document` já vem pronto para exibir; o CPF, mascarado. */
export type SessionUser = {
  id: string; name: string; email: string; emailVerified: boolean; /** Segundos até poder pedir outro link de confirmação. */ emailWait: number; phone: string | null; unread: number; notices: Notice[];
  /** Denúncias abertas e identidades por conferir. */
  admin: boolean; openReports: number;
  accountType: AccountType; legalName: string | null; document: string | null;
  bio: string | null; photo: string | null; identity: IdentityStatus | null; identityNote: string | null;
};
/** Aviso do sino. `confirm`: o outro pediu para confirmar; `confirmed` e `declined`: a resposta ao seu pedido; `review`: já dá para avaliar. */
export type Notice = { conversationId: number; kind: "confirm" | "confirmed" | "declined" | "review"; listingTitle: string; other: string; units: number; quantity: number; rentFrom: string | null; rentTo: string | null };
export type City = { id: number; name: string; regionId: string };
export type Neighborhood = { name: string; city: City; count: number };
export type ConversationSummary = {
  id: number; listingId: number; listingTitle: string; thumb: string | null; category: string;
  other: Person; deal: "none" | "mine" | "theirs" | "done"; /** Período combinado, AAAA-MM-DD. */ rentFrom: string | null; rentTo: string | null; units: number; quantity: number; reviewed: boolean;
  /** A avaliação abre no dia seguinte à devolução. Datas em AAAA-MM-DD, nulas sem negócio confirmado. */
  reviewState: "wait" | "open" | "closed"; reviewFrom: string | null; reviewUntil: string | null; /** O anunciante deixou telefone e quem está vendo é o interessado. Só é liberado com `deal` em "done". */ hasPhone: boolean; /** O que mudou no anúncio depois que o interessado começou a conversa. */ changed: string[]; lastMessage: string; lastAt: string; unread: number;
};
export type ChatMessage = { id: number; mine: boolean; body: string; createdAt: string };

/** 2026-12-25 vira 25/12/2026, sem passar por fuso horário. */
/** Situação do estoque em uma frase; nada quando está tudo livre. */
export const stockLabel = (l: Pick<ListingCard, "quantity" | "available" | "nextRental">) => (!l.nextRental || l.available >= l.quantity ? null
  : l.available ? `${l.available.toLocaleString("pt-BR")} de ${l.quantity.toLocaleString("pt-BR")} ${l.available === 1 ? "disponível" : "disponíveis"}`
    : l.quantity === 1 ? `Alugado de ${brDate(l.nextRental.from)} a ${brDate(l.nextRental.to)}` : `Tudo alugado. Primeira devolução em ${brDate(l.nextRental.to)}`);
export const brDate = (iso: string) => iso.split("-").reverse().join("/");

type Prices = Pick<ListingCard, "priceHour" | "priceDay" | "priceWeek" | "priceMonth">;
/** Preço em destaque: o do período filtrado ou, sem filtro, a diária e depois os demais. */
export function mainPrice(l: Prices, period?: PeriodId) {
  for (const id of [period, "dia", "hora", "semana", "mes"] as const) {
    const p = PERIODS.find(p => p.id === id);
    const value = p && l[p.field];
    if (value) return { cents: value, label: p.label };
  }
  return null;
}

/** Aluguel mensal mais condomínio e IPTU; nulo quando não há o que somar. */
export const monthlyTotal = (l: Pick<ListingCard, "priceMonth" | "condoFee" | "iptu">) =>
  l.priceMonth && (l.condoFee || l.iptu) ? l.priceMonth + (l.condoFee ?? 0) + (l.iptu ?? 0) : null;

/**
 * Menor custo para N dias combinando os preços de mês (30 dias), semana e dia.
 * Estimativa: arredonda para cima quando um pacote maior sai mais barato que as diárias avulsas.
 */
export function estimate(l: Prices, days: number): number | null {
  const packs = ([[30, l.priceMonth], [7, l.priceWeek], [1, l.priceDay]] as const).filter(p => p[1]) as [number, number][];
  if (!packs.length || !Number.isInteger(days) || days < 1 || days > 1000) return null;
  const best = [0];
  for (let d = 1; d <= days; d++)
    best[d] = Math.min(...packs.map(([size, price]) => best[Math.max(0, d - size)]! + price));
  return best[days]!;
}

export const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/**
 * Palavras prontas para indexar e buscar: sem acento e no singular. O dicionário português do Postgres
 * não liga "caminhões" a "caminhão" nem "móveis" a "móvel". Errar em "lápis" não importa: os dois lados erram igual.
 */
export const searchWords = (s: string) => (normalize(s).match(/[a-z0-9]+/g) ?? []).map(w => (w.length < 4 ? w : w
  .replace(/[oa]es$/, "ao").replace(/([aeou])is$/, "$1l").replace(/([^aeiou])is$/, "$1il").replace(/ns$/, "m")));
export const slugify = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const listingPath = (l: { id: number; title: string }) => `/anuncio/${slugify(l.title) || "item"}-${l.id}`;
export const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", {
  style: "currency", currency: "BRL", minimumFractionDigits: cents % 100 ? 2 : 0,
});
