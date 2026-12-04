/**
 * AdminOrderReports.tsx — Pedidos y clientes (/admin/reportes)
 * Resumen en fichas, búsqueda, filtros por estado y periodo, selección múltiple,
 * borrar, enviar pedido (paquetería con guía · entrega personal · directo del proveedor + aviso por correo), etiqueta
 * imprimible, avisos de pedido nuevo y acceso a campañas desde Clientes.
 * Pago Stripe: cada cobro se confirma con Stripe desde el servidor (/api/stripe · verify, sesión del admin).
 * Un pedido solo se puede enviar cuando Stripe lo reporta cobrado y el monto coincide ("Enviar de todos modos"
 * queda para pagos por fuera, p. ej. transferencia). Datos del cobro en orders.payment_info (stripe_*, card…).
 * Acciones de un pedido pagado: Enviar pedido · Etiqueta · Borrar (modal con doble confirmación).
 * Enviar pedido: DHL · Paquetería/Correo · Entrega personal · Recoger pedido · DiDi Entrega · Directo del proveedor.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search, RefreshCw, Download, Settings2, Truck, Tag, Trash2, ChevronDown, ChevronRight,
  Mail, MessageCircle, Copy, Check, X, Send, Package, Users, AlertTriangle, ShieldCheck, Store, Bike,
  Warehouse, Plane, ExternalLink, ArrowRight,
} from 'lucide-react';
import { getOrders, deleteOrders, updateOrder, getStoreConfig } from '../../lib/queries';
import { supabase, getImageUrl } from '../../lib/supabase';
import type { Order, CartItem } from '../../types';
import './AdminOrders.css';

type Status = 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled';
type Tab = 'orders' | 'customers';
type Period = 'all' | 'today' | '7d' | '30d' | 'month';

const STATUS: Record<Status, { label: string; tone: string }> = {
  pending:   { label: 'Sin pagar',  tone: 'warn' },
  paid:      { label: 'Por enviar', tone: 'ok' },
  shipped:   { label: 'Enviado',    tone: 'info' },
  delivered: { label: 'Entregado',  tone: 'done' },
  cancelled: { label: 'Cancelado',  tone: 'bad' },
};
const PAID: Status[] = ['paid', 'shipped', 'delivered'];
/** Paqueterías de la opción "Paquetería / Correo" (DHL tiene su propia opción). */
const CARRIERS = ['Estafeta', 'FedEx', 'Correos de México', 'Paquetexpress', 'Redpack', '99 Minutos', 'J&T Express', 'Otra'];
const PICKUP_LABEL = 'Recoge en tienda';
const DIDI_LABEL = 'DiDi Entrega';
/** Rastreo de DHL Express con la guía ya puesta (editable en el modal). */
const dhlUrl = (guide: string) => `https://www.dhl.com/global-en/home/tracking/tracking-express.html?submit=1&tracking-id=${encodeURIComponent(guide.trim())}`;

/**
 * Forma de entrega guardada en shipping_carrier:
 * "DHL" · paquetería ("Estafeta"…) · "Entrega personal" · "Recoge en tienda" · "DiDi Entrega" · "Directo de: <proveedor>".
 */
type ShipKind = 'dhl' | 'paqueteria' | 'personal' | 'pickup' | 'didi' | 'proveedor';
function shipKindOf(carrier?: string | null): { kind: ShipKind; carrier: string; supplier: string } {
  const c = String(carrier || '').trim();
  if (/^dhl\b/i.test(c)) return { kind: 'dhl', carrier: 'DHL', supplier: '' };
  if (/^entrega (personal|local)$/i.test(c)) return { kind: 'personal', carrier: '', supplier: '' };
  if (/^recoge/i.test(c)) return { kind: 'pickup', carrier: '', supplier: '' };
  if (/^didi/i.test(c)) return { kind: 'didi', carrier: '', supplier: '' };
  const m = c.match(/^directo de:?\s*(.+)$/i);
  if (m) return { kind: 'proveedor', carrier: '', supplier: m[1].trim() };
  return { kind: 'paqueteria', carrier: c, supplier: '' };
}
const shipLabel = (carrier?: string | null) => {
  const k = shipKindOf(carrier);
  return k.kind === 'dhl' ? 'DHL'
    : k.kind === 'personal' ? 'Entrega personal'
    : k.kind === 'pickup' ? 'Recoge en tienda'
    : k.kind === 'didi' ? 'DiDi Entrega'
    : k.kind === 'proveedor' ? `Directo de ${k.supplier}` : k.carrier;
};

/** Estado del correo de confirmación al cliente. */
const MAIL: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info' }> = {
  delivered: { label: 'Le llegó', tone: 'ok' },
  sent: { label: 'Enviado, esperando entrega', tone: 'info' },
  delayed: { label: 'Entrega retrasada', tone: 'warn' },
  bounced: { label: 'No le llegó (rebotó)', tone: 'bad' },
  error: { label: 'No se pudo enviar · reintentando', tone: 'bad' },
};
const PERIODS: Record<Period, string> = { all: 'Todo', today: 'Hoy', '7d': '7 días', '30d': '30 días', month: 'Este mes' };

const CFG_KEYS = ['orders_notify_email', 'ship_from_name', 'ship_from_phone', 'ship_from_address', 'ship_from_city', 'ship_from_state', 'ship_from_zip'] as const;
type ShipCfg = Record<(typeof CFG_KEYS)[number], string>;
const EMPTY_CFG: ShipCfg = { orders_notify_email: 'admin@divinastore.com.mx', ship_from_name: 'Divina Store MX', ship_from_phone: '', ship_from_address: '', ship_from_city: '', ship_from_state: '', ship_from_zip: '' };

/* ── Pago Stripe ── */
type PayKey = 'paid' | 'processing' | 'action' | 'failed' | 'cancelled' | 'refunded' | 'partial' | 'disputed' | 'legacy' | 'unverified' | 'none';
const PAY: Record<PayKey, { label: string; tone: string; hint: string }> = {
  paid:       { label: 'Cobrado',        tone: 'ok',    hint: 'Stripe confirmó el cobro' },
  processing: { label: 'En proceso',     tone: 'warn',  hint: 'Stripe aún procesa el cobro' },
  action:     { label: 'Esperando banco', tone: 'warn', hint: 'La clienta no terminó la autorización del banco (3-D Secure)' },
  failed:     { label: 'Rechazado',      tone: 'bad',   hint: 'El banco rechazó la tarjeta; el motivo está en el detalle' },
  cancelled:  { label: 'Cancelado',      tone: 'bad',   hint: 'El cobro se canceló en Stripe' },
  refunded:   { label: 'Reembolsado',    tone: 'bad',   hint: 'Se devolvió todo el dinero' },
  partial:    { label: 'Reembolso parcial', tone: 'warn', hint: 'Se devolvió una parte del dinero' },
  disputed:   { label: 'En disputa',     tone: 'bad',   hint: 'La clienta desconoció el cargo con su banco: revisa en Stripe' },
  legacy:     { label: 'Pagado (anterior)', tone: 'ok', hint: 'Cobro anterior a Stripe' },
  unverified: { label: 'Sin verificar',  tone: 'muted', hint: 'Tiene cobro en Stripe; falta consultarlo' },
  none:       { label: 'Sin cobro',      tone: 'muted', hint: 'No hay cobro de Stripe para este pedido' },
};
const FINAL_PI = ['succeeded', 'canceled'];
const payInfo = (o: Order): Record<string, any> => (o.payment_info && typeof o.payment_info === 'object' ? o.payment_info : {});
const stripeId = (o: Order): string | null => payInfo(o).stripe_payment_intent || o.stripe_payment_intent || null;
const piStatus = (o: Order): string => String(payInfo(o).stripe_status || o.stripe_status || '').toLowerCase();
const payAmount = (o: Order): number | null => {
  const v = payInfo(o).stripe_amount ?? o.stripe_amount;
  return v == null || v === '' ? null : Number(v);
};
const refundedOf = (o: Order) => Number(payInfo(o).stripe_refunded || 0);
const payKey = (o: Order): PayKey => {
  const id = stripeId(o);
  const st = piStatus(o);
  if (payInfo(o).stripe_disputed) return 'disputed';
  const ref = refundedOf(o);
  if (ref > 0) return ref >= (payAmount(o) ?? Number(o.total || 0)) - 0.5 ? 'refunded' : 'partial';
  if (st === 'succeeded' || (o.stripe_payment_status || '').toLowerCase() === 'paid') return 'paid';
  if (st === 'processing') return 'processing';
  if (st === 'requires_action' || st === 'requires_confirmation') return 'action';
  if (st === 'canceled') return 'cancelled';
  if (st === 'requires_payment_method' && payInfo(o).stripe_error) return 'failed';
  // Pedidos cobrados antes de Stripe (no se pueden consultar; solo se respetan para poder enviarlos)
  if (!id && (o.clip_status || '').toLowerCase() === 'approved') return 'legacy';
  return id ? 'unverified' : 'none';
};
const payMismatch = (o: Order) => payKey(o) === 'paid' && payAmount(o) != null && Math.abs(Number(payAmount(o)) - Number(o.total || 0)) > 0.5;
const payOk = (o: Order) => (payKey(o) === 'paid' && !payMismatch(o)) || payKey(o) === 'legacy';
const cardOf = (o: Order): string => payInfo(o).card || '';
const STRIPE_DASH = 'https://dashboard.stripe.com';
const stripeLink = (o: Order) => (stripeId(o) ? `${STRIPE_DASH}/payments/${stripeId(o)}` : null);

/** Motivos de rechazo más comunes de Stripe (decline_code), en español. */
const DECLINE: Record<string, string> = {
  insufficient_funds: 'Fondos insuficientes', card_declined: 'El banco rechazó la tarjeta', generic_decline: 'El banco la rechazó sin dar motivo',
  do_not_honor: 'El banco no la autorizó', expired_card: 'Tarjeta vencida', incorrect_cvc: 'CVC incorrecto', incorrect_number: 'Número de tarjeta incorrecto',
  lost_card: 'Tarjeta reportada como perdida', stolen_card: 'Tarjeta reportada como robada', fraudulent: 'Stripe/el banco lo marcó como posible fraude',
  authentication_required: 'El banco pidió autorización (3-D Secure) y no se completó', card_velocity_exceeded: 'Límite de intentos o de monto de la tarjeta',
  processing_error: 'Error al procesar; puede reintentar', transaction_not_allowed: 'La tarjeta no permite esta compra', currency_not_supported: 'La tarjeta no acepta pesos (MXN)',
  payment_intent_authentication_failure: 'Falló la autorización del banco (3-D Secure)',
};

/** Logo de Stripe (public/brand/stripe.svg, del paquete simple-icons) pintado con el color del texto. */
const StripeMark: React.FC<{ size?: number; className?: string }> = ({ size = 14, className = '' }) => (
  <span className={`ord-stripe ${className}`} style={{ width: size, height: size }} aria-hidden="true" />
);

const shortId = (id: string) => id.slice(0, 8).toUpperCase();
const money = (n: number) => `$${(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (iso?: string | null) => iso ? new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' }) + ' ' + new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '—';
const itemsOf = (o: Order): CartItem[] => (Array.isArray(o.items) ? o.items : []);
const unitsOf = (o: Order) => itemsOf(o).reduce((s, i) => s + (i.quantity || 0), 0);
const phoneDigits = (p?: string) => (p || '').replace(/\D/g, '');
const waLink = (p?: string, text = '') => {
  const d = phoneDigits(p);
  if (d.length < 10) return null;
  const full = d.length === 10 ? `52${d}` : d;
  return `https://wa.me/${full}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function inPeriod(iso: string | undefined, p: Period) {
  if (p === 'all') return true;
  if (!iso) return false;
  const d = new Date(iso); const now = new Date();
  if (p === 'today') return d.toDateString() === now.toDateString();
  if (p === 'month') return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  const days = p === '7d' ? 7 : 30;
  return now.getTime() - d.getTime() <= days * 86_400_000;
}

function downloadCSV(filename: string, rows: string[][]) {
  const csv = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}

interface Customer {
  email: string; name: string; phone: string; city: string; state: string;
  orders: number; spent: number; last: string; marketing: boolean;
}

/** Etiqueta 4×6" imprimible en una ventana nueva. */
function printLabel(o: Order, cfg: ShipCfg) {
  const w = window.open('', '_blank', 'width=520,height=760');
  if (!w) { alert('El navegador bloqueó la ventana. Permite ventanas emergentes para este sitio.'); return; }
  const from = [cfg.ship_from_address, [cfg.ship_from_city, cfg.ship_from_state].filter(Boolean).join(', '), cfg.ship_from_zip ? `CP ${cfg.ship_from_zip}` : ''].filter(Boolean);
  const to = [o.customer_address, o.customer_neighborhood, [o.customer_city, o.customer_state].filter(Boolean).join(', '), o.customer_zip ? `CP ${o.customer_zip}` : ''].filter(Boolean);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Etiqueta #${shortId(o.id)}</title>
<style>
  @page { size: 4in 6in; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, Helvetica, sans-serif; color: #000; background: #e9e9e9; }
  .label { width: 4in; height: 6in; margin: 12px auto; background: #fff; padding: 0.22in; display: flex; flex-direction: column; gap: 0.12in; border: 1px solid #bbb; }
  .top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #000; padding-bottom: 6px; }
  .brand { font-size: 20px; font-weight: 800; letter-spacing: 4px; }
  .num { font-size: 11px; text-align: right; } .num b { display: block; font-size: 20px; letter-spacing: 1px; }
  .k { font-size: 9px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #444; margin-bottom: 3px; }
  .from { font-size: 11px; line-height: 1.35; }
  .to { border: 2px solid #000; border-radius: 6px; padding: 0.12in; flex: 1; }
  .to .name { font-size: 20px; font-weight: 800; line-height: 1.15; margin-bottom: 6px; }
  .to .addr { font-size: 15px; line-height: 1.35; }
  .to .ref { font-size: 12px; margin-top: 6px; } .to .tel { font-size: 15px; font-weight: 700; margin-top: 8px; }
  .meta { display: flex; justify-content: space-between; font-size: 11px; border-top: 1px dashed #000; padding-top: 6px; }
  .actions { width: 4in; margin: 0 auto 16px; display: flex; gap: 8px; }
  .actions button { flex: 1; padding: 10px; font-size: 14px; font-weight: 700; border-radius: 8px; border: 0; cursor: pointer; background: #12261f; color: #fff; }
  @media print { body { background: #fff; } .label { margin: 0; border: 0; } .actions { display: none; } }
</style></head><body>
<div class="label">
  <div class="top"><div class="brand">DIVINA</div><div class="num">Pedido<b>#${shortId(o.id)}</b></div></div>
  <div class="from"><div class="k">Remitente</div><strong>${esc(cfg.ship_from_name || 'Divina Store MX')}</strong>${cfg.ship_from_phone ? ' · ' + esc(cfg.ship_from_phone) : ''}<br>${from.map(esc).join('<br>') || '<em>Configura tu dirección de envío en Pedidos → Ajustes</em>'}</div>
  <div class="to"><div class="k">Destinatario</div>
    <div class="name">${esc(o.customer_name || '—')}</div>
    <div class="addr">${to.map(esc).join('<br>')}</div>
    ${o.customer_reference ? `<div class="ref"><strong>Referencia:</strong> ${esc(o.customer_reference)}</div>` : ''}
    ${o.customer_phone ? `<div class="tel">Tel. ${esc(o.customer_phone)}</div>` : ''}
  </div>
  <div class="meta"><span>${unitsOf(o)} pieza(s)</span><span>${o.shipping_carrier ? esc(o.shipping_carrier) : ''}${o.tracking_number ? ' · ' + esc(o.tracking_number) : ''}</span><span>${new Date(o.created_at || Date.now()).toLocaleDateString('es-MX')}</span></div>
</div>
<div class="actions"><button onclick="window.print()">Imprimir</button><button onclick="window.close()" style="background:#777">Cerrar</button></div>
</body></html>`);
  w.document.close();
}

/* ───────────────────────────────────────────────────────────────── */

export const AdminOrderReports: React.FC = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const payOpen = params.has('pagos'); // ?pagos=stripe (menú lateral "Pagos Stripe")
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('orders');
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [period, setPeriod] = useState<Period>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [custSel, setCustSel] = useState<Set<string>>(new Set());
  const [delIds, setDelIds] = useState<string[] | null>(null); // pedidos por borrar (modal con doble confirmación)
  const [busy, setBusy] = useState<string | null>(null);
  const [shipFor, setShipFor] = useState<Order | null>(null);
  const [showCfg, setShowCfg] = useState(false);
  const [cfg, setCfg] = useState<ShipCfg>(EMPTY_CFG);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [verifying, setVerifying] = useState<string[] | 'all' | null>(null);
  const [override, setOverride] = useState<Set<string>>(new Set());
  const toastTimer = useRef<number | undefined>(undefined);
  const autoChecked = useRef(false);

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    // Antes de listar: confirma con Stripe los pedidos pendientes (quien pagó y cerró la página, avisos que no llegaron)
    try {
      await fetch('/api/stripe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reconcile' }) });
    } catch { /* sin conexión: se intenta en la siguiente carga */ }
    setOrders(await getOrders());
    setLoading(false);
  }, []);

  /** Pregunta a Resend si llegaron las confirmaciones (y reenvía las que fallaron). Silencioso. */
  const mailChecked = useRef(false);
  const checkMails = useCallback(async (ids?: string[]) => {
    try {
      const { data: s } = await supabase.auth.getSession();
      const r = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` },
        body: JSON.stringify({ type: 'order-mail-check', ...(ids ? { orderIds: ids } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      const results: Array<{ id: string; status: Order['customer_email_status'] }> = Array.isArray(d.results) ? d.results : [];
      if (results.length) {
        const by = new Map(results.map((x) => [x.id, x.status]));
        setOrders(prev => prev.map(o => (by.has(o.id) ? { ...o, customer_email_status: by.get(o.id) ?? o.customer_email_status } : o)));
      }
    } catch { /* sin conexión: se revisa en la siguiente vuelta del cron */ }
  }, []);

  useEffect(() => {
    void load();
    getStoreConfig().then(c => setCfg(prev => {
      const next = { ...prev };
      CFG_KEYS.forEach(k => { if (c[k] !== undefined && c[k] !== '') next[k] = c[k]; });
      return next;
    }));
  }, [load]);

  const setPayOpen = useCallback((on: boolean) => {
    setParams(prev => { const n = new URLSearchParams(prev); if (on) n.set('pagos', 'stripe'); else n.delete('pagos'); return n; }, { replace: true });
  }, [setParams]);

  /** Consulta a Stripe (servidor, sesión del admin) y actualiza los pedidos. Sin ids: cobros de los últimos 60 días. */
  const verifyStripe = useCallback(async (ids?: string[], silent = false) => {
    setVerifying(ids ?? 'all');
    try {
      const { data: s } = await supabase.auth.getSession();
      const r = await fetch('/api/stripe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` },
        body: JSON.stringify({ action: 'verify', ...(ids ? { orderIds: ids } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { if (!silent) notify('err', d.error || `No se pudo consultar Stripe (${r.status}).`); return; }
      const results: any[] = Array.isArray(d.results) ? d.results : [];
      const byId = new Map(results.filter(x => x.result === 'ok').map(x => [x.id, x]));
      if (byId.size) {
        setOrders(prev => prev.map(o => {
          const x = byId.get(o.id);
          return x ? { ...o, status: x.status ?? o.status, payment_info: x.payment_info ?? o.payment_info } : o;
        }));
      }
      if (silent) return;
      const errs = results.filter(x => x.result === 'error');
      const none = results.filter(x => x.result === 'no_payment').length;
      const promoted = results.filter(x => x.promoted).length;
      if (!results.length) return notify('ok', 'Todo al día: no hay cobros de Stripe por consultar.');
      if (!byId.size && !errs.length && none) return notify('ok', none === 1 ? 'Este pedido no tiene cobro en Stripe.' : `${none} pedidos sin cobro en Stripe.`);
      if (errs.length) return notify('err', `Stripe: ${byId.size} consultado${byId.size === 1 ? '' : 's'}, ${errs.length} con error — ${errs[0].error}`);
      notify('ok', `Stripe: ${byId.size} cobro${byId.size === 1 ? '' : 's'} al día${promoted ? ` · ${promoted} pasó a pagado` : ''}${none ? ` · ${none} sin cobro` : ''}.`);
    } catch {
      if (!silent) notify('err', 'No se pudo conectar con el servidor.');
    } finally {
      setVerifying(null);
    }
  }, [notify]);

  useEffect(() => {
    if (loading || mailChecked.current) return;
    mailChecked.current = true;
    if (orders.some(o => o.customer_email_status && o.customer_email_status !== 'delivered')) void checkMails();
  }, [loading, orders, checkMails]);

  // Al abrir: confirmar en segundo plano los cobros de Stripe sin estado final o pagados sin detalle de tarjeta
  useEffect(() => {
    if (loading || autoChecked.current) return;
    autoChecked.current = true;
    const ids = orders
      .filter(o => stripeId(o) && (!FINAL_PI.includes(piStatus(o)) || (PAID.includes((o.status || 'pending') as Status) && !cardOf(o))))
      .map(o => o.id).slice(0, 25);
    if (ids.length) void verifyStripe(ids, true);
  }, [loading, orders, verifyStripe]);

  const isVerifying = (id: string) => verifying === 'all' || (Array.isArray(verifying) && verifying.includes(id));
  const canShip = (o: Order) => PAID.includes((o.status || 'pending') as Status) && (payOk(o) || override.has(o.id));

  /* ── Datos derivados ── */
  const inRange = useMemo(() => orders.filter(o => inPeriod(o.created_at, period)), [orders, period]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return inRange.filter(o => {
      if (status !== 'all' && (o.status || 'pending') !== status) return false;
      if (!t) return true;
      return [o.customer_name, o.customer_email, o.customer_phone, o.id, o.tracking_number, o.customer_city, cardOf(o), stripeId(o)]
        .some(v => (v || '').toLowerCase().includes(t))
        || itemsOf(o).some(i => (i.product?.name || '').toLowerCase().includes(t));
    });
  }, [inRange, status, q]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: inRange.length };
    (Object.keys(STATUS) as Status[]).forEach(k => { c[k] = inRange.filter(o => (o.status || 'pending') === k).length; });
    return c;
  }, [inRange]);

  const kpi = useMemo(() => {
    const paid = inRange.filter(o => PAID.includes((o.status || 'pending') as Status));
    const sales = paid.reduce((s, o) => s + (o.total || 0), 0);
    return {
      sales, paidCount: paid.length,
      avg: paid.length ? sales / paid.length : 0,
      toShip: inRange.filter(o => o.status === 'paid').length,
      unpaid: inRange.filter(o => (o.status || 'pending') === 'pending').length,
      stripeSum: inRange.filter(o => payKey(o) === 'paid').reduce((s, o) => s + Number(payAmount(o) ?? o.total ?? 0), 0),
      stripeCount: inRange.filter(o => payKey(o) === 'paid').length,
      toConfirm: inRange.filter(o => PAID.includes((o.status || 'pending') as Status) && !payOk(o)).length,
    };
  }, [inRange]);

  const customers = useMemo<Customer[]>(() => {
    const map = new Map<string, Customer>();
    orders.forEach(o => {
      const email = (o.customer_email || '').toLowerCase().trim();
      if (!email) return;
      const counted = PAID.includes((o.status || 'pending') as Status);
      const c = map.get(email) ?? { email, name: '', phone: '', city: '', state: '', orders: 0, spent: 0, last: '', marketing: false };
      if (counted) { c.orders++; c.spent += o.total || 0; }
      if (!c.last || (o.created_at || '') > c.last) {
        c.last = o.created_at || c.last; c.name = o.customer_name || c.name; c.phone = o.customer_phone || c.phone;
        c.city = o.customer_city || c.city; c.state = o.customer_state || c.state;
      }
      if (o.accepts_marketing) c.marketing = true;
      map.set(email, c);
    });
    return [...map.values()].sort((a, b) => b.spent - a.spent || b.last.localeCompare(a.last));
  }, [orders]);

  // La búsqueda filtra la tabla, no el total de clientes del resumen
  const shownCustomers = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? customers.filter(c => [c.email, c.name, c.phone, c.city].some(v => v.toLowerCase().includes(t))) : customers;
  }, [customers, q]);

  /* ── Acciones ── */
  const changeStatus = async (o: Order, s: Status) => {
    setBusy(o.id);
    const err = await updateOrder(o.id, { status: s });
    setBusy(null);
    if (err) return notify('err', `No se pudo cambiar el estado: ${err}`);
    setOrders(prev => prev.map(x => x.id === o.id ? { ...x, status: s } : x));
  };

  const doDelete = async (ids: string[]) => {
    setBusy('delete');
    const n = await deleteOrders(ids);
    setBusy(null); setDelIds(null);
    if (n === null) return notify('err', 'No se pudieron borrar. Revisa que la migración de pedidos v2 esté aplicada.');
    if (n < ids.length) notify('err', `Se borraron ${n} de ${ids.length}. Revisa los permisos de la tabla orders.`);
    else notify('ok', n === 1 ? 'Pedido borrado.' : `${n} pedidos borrados.`);
    setOrders(prev => prev.filter(o => !ids.includes(o.id)));
    setSel(new Set()); if (open && ids.includes(open)) setOpen(null);
  };

  const resendPaidNotice = async (o: Order) => {
    setBusy(o.id);
    await updateOrder(o.id, { admin_notified_at: null } as Partial<Order>);
    const r = await fetch('/api/send-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'order-paid', orderId: o.id }) });
    const d = await r.json().catch(() => ({}));
    setBusy(null);
    if (!r.ok) return notify('err', d.error || 'No se pudo enviar el aviso.');
    notify('ok', 'Aviso de pedido reenviado a tu correo.');
    void load();
  };

  /** Reenvía la confirmación al cliente; con `email` corrige primero su correo. */
  const resendConfirmation = async (o: Order, email?: string) => {
    setBusy(o.id);
    try {
      const { data: s } = await supabase.auth.getSession();
      const r = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` },
        body: JSON.stringify({ type: 'order-resend', orderId: o.id, ...(email ? { email } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return notify('err', d.error || 'No se pudo reenviar.');
      setOrders(prev => prev.map(x => x.id === o.id ? { ...x, customer_email: d.email ?? x.customer_email, customer_email_status: 'sent', customer_notified_at: new Date().toISOString() } : x));
      notify('ok', `Confirmación reenviada a ${d.email}. Se revisa si llegó en unos minutos.`);
    } catch {
      notify('err', 'No se pudo conectar con el servidor.');
    } finally {
      setBusy(null);
    }
  };

  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); window.setTimeout(() => setCopied(null), 1500); } catch { notify('err', 'No se pudo copiar.'); }
  };

  const toggle = (set: Set<string>, id: string) => { const n = new Set(set); n.has(id) ? n.delete(id) : n.add(id); return n; };
  const allVisibleSelected = filtered.length > 0 && filtered.every(o => sel.has(o.id));

  const goCampaign = (emails: string[]) => navigate(`/admin/newsletter?para=${encodeURIComponent(emails.join(','))}`);

  const exportOrders = () => downloadCSV(`divina_pedidos_${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Pedido', 'Fecha', 'Estado', 'Cliente', 'Email', 'Teléfono', 'Dirección', 'Colonia', 'Ciudad', 'Estado (lugar)', 'CP', 'Referencia', 'Productos', 'Piezas', 'Total', 'Pago Stripe', 'Cobrado', 'Reembolsado', 'Tarjeta', 'ID Stripe', 'Entrega', 'Guía'],
    ...filtered.map(o => [shortId(o.id), fmtDate(o.created_at), STATUS[(o.status || 'pending') as Status]?.label || o.status || '', o.customer_name || '', o.customer_email || '', o.customer_phone || '',
      o.customer_address || '', o.customer_neighborhood || '', o.customer_city || '', o.customer_state || '', o.customer_zip || '', o.customer_reference || '',
      itemsOf(o).map(i => `${i.quantity}x ${i.product?.name}`).join(' | '), String(unitsOf(o)), money(o.total), payMismatch(o) ? 'Monto distinto' : PAY[payKey(o)].label,
      payAmount(o) != null ? money(Number(payAmount(o))) : '', refundedOf(o) ? money(refundedOf(o)) : '', cardOf(o), stripeId(o) || '', shipLabel(o.shipping_carrier) || '', o.tracking_number || '']),
  ]);
  const exportCustomers = () => downloadCSV(`divina_clientes_${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Email', 'Nombre', 'Teléfono', 'Ciudad', 'Estado', 'Compras pagadas', 'Total', 'Último pedido', 'Acepta marketing'],
    ...customers.map(c => [c.email, c.name, c.phone, c.city, c.state, String(c.orders), money(c.spent), fmtDate(c.last), c.marketing ? 'Sí' : 'No']),
  ]);

  /* ── Render ── */
  return (
    <div className="ord">
      {/* Encabezado */}
      <header className="ord-head">
        <div>
          <h1 className="ord-title">Pedidos</h1>
          <p className="ord-sub">Avisos de pedidos nuevos a <strong>{cfg.orders_notify_email || 'sin configurar'}</strong></p>
        </div>
        <div className="ord-head__actions">
          <button type="button" className="ord-btn" onClick={() => void load()} disabled={loading} title="Volver a cargar">
            <RefreshCw size={14} className={loading ? 'ord-spin' : ''} aria-hidden="true" /> Actualizar
          </button>
          <button type="button" className={`ord-btn ord-btn--stripe ${payOpen ? 'is-on' : ''}`} onClick={() => setPayOpen(true)} title="Cobros confirmados con Stripe">
            <StripeMark size={13} /> Pagos Stripe
          </button>
          <button type="button" className="ord-btn" onClick={tab === 'orders' ? exportOrders : exportCustomers}>
            <Download size={14} aria-hidden="true" /> CSV
          </button>
          <button type="button" className={`ord-btn ${showCfg ? 'is-on' : ''}`} onClick={() => setShowCfg(v => !v)} aria-expanded={showCfg}>
            <Settings2 size={14} aria-hidden="true" /> Ajustes
          </button>
        </div>
      </header>

      {showCfg && <ConfigPanel cfg={cfg} onSaved={(c) => { setCfg(c); setShowCfg(false); notify('ok', 'Ajustes guardados.'); }} onError={(m) => notify('err', m)} />}

      {/* Resumen en fichas */}
      <div className="ord-kpis" role="list">
        <Kpi label="Ventas" value={money(kpi.sales)} hint={`${kpi.paidCount} pagados`} />
        <Kpi label="Cobrado en Stripe" value={money(kpi.stripeSum)} hint={`${kpi.stripeCount} confirmados`} onClick={() => setPayOpen(true)} />
        <Kpi label="Por confirmar" value={String(kpi.toConfirm)} tone={kpi.toConfirm ? 'warn' : undefined} hint="pagados sin OK de Stripe" onClick={() => setPayOpen(true)} />
        <Kpi label="Ticket prom." value={money(kpi.avg)} />
        <Kpi label="Por enviar" value={String(kpi.toShip)} tone={kpi.toShip ? 'ok' : undefined} onClick={() => { setTab('orders'); setStatus('paid'); }} />
        <Kpi label="Sin pagar" value={String(kpi.unpaid)} tone={kpi.unpaid ? 'warn' : undefined} onClick={() => { setTab('orders'); setStatus('pending'); }} />
        <Kpi label="Clientes" value={String(customers.length)} onClick={() => setTab('customers')} />
        <label className="ord-period">
          <span className="ord-visually-hidden">Periodo</span>
          <select value={period} onChange={e => setPeriod(e.target.value as Period)} aria-label="Periodo">
            {(Object.keys(PERIODS) as Period[]).map(p => <option key={p} value={p}>{PERIODS[p]}</option>)}
          </select>
        </label>
      </div>

      {/* Pestañas + buscador */}
      <div className="ord-bar">
        <div className="ord-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'orders'} className={tab === 'orders' ? 'is-on' : ''} onClick={() => setTab('orders')}>
            <Package size={13} aria-hidden="true" /> Pedidos <em>{inRange.length}</em>
          </button>
          <button type="button" role="tab" aria-selected={tab === 'customers'} className={tab === 'customers' ? 'is-on' : ''} onClick={() => setTab('customers')}>
            <Users size={13} aria-hidden="true" /> Clientes <em>{customers.length}</em>
          </button>
        </div>
        <label className="ord-search">
          <Search size={14} aria-hidden="true" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'orders' ? 'Buscar cliente, correo, # pedido, guía o producto' : 'Buscar cliente, correo o ciudad'} aria-label="Buscar" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Limpiar búsqueda"><X size={13} /></button>}
        </label>
      </div>

      {tab === 'orders' && (
        <>
          <div className="ord-chips" role="group" aria-label="Filtrar por estado">
            {(['all', ...Object.keys(STATUS)] as (Status | 'all')[]).map(s => (
              <button key={s} type="button" className={`ord-chip ${status === s ? 'is-on' : ''} ${s !== 'all' ? `t-${STATUS[s as Status].tone}` : ''}`} onClick={() => setStatus(s)} aria-pressed={status === s}>
                {s === 'all' ? 'Todos' : STATUS[s as Status].label} <em>{counts[s] ?? 0}</em>
              </button>
            ))}
          </div>

          {sel.size > 0 && (
            <div className="ord-bulk" role="region" aria-label="Acciones de selección">
              <span><strong>{sel.size}</strong> seleccionado{sel.size === 1 ? '' : 's'}</span>
              <button type="button" className="ord-link" onClick={() => setSel(new Set())}>Quitar selección</button>
              <div className="ord-bulk__right">
                <button type="button" className="ord-btn ord-btn--danger" onClick={() => setDelIds([...sel])}><Trash2 size={14} aria-hidden="true" /> Borrar seleccionados</button>
              </div>
            </div>
          )}

          {loading ? <div className="ord-empty">Cargando pedidos…</div> : filtered.length === 0 ? (
            <div className="ord-empty">{orders.length === 0 ? 'Aún no hay pedidos.' : 'Ningún pedido coincide con estos filtros.'}</div>
          ) : (
            <div className="ord-table-wrap">
              <table className="ord-table">
                <thead>
                  <tr>
                    <th className="c-check"><input type="checkbox" checked={allVisibleSelected} onChange={() => setSel(allVisibleSelected ? new Set() : new Set(filtered.map(o => o.id)))} aria-label="Seleccionar todos" /></th>
                    <th>Pedido</th><th>Cliente</th><th className="c-num c-hide-sm">Pzs</th><th className="c-num">Total</th><th>Pago</th><th>Estado</th><th className="c-hide-sm">Envío</th><th className="c-act">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(o => {
                    const st = (o.status || 'pending') as Status;
                    const isOpen = open === o.id;
                    return (
                      <React.Fragment key={o.id}>
                        <tr className={`${isOpen ? 'is-open' : ''} ${sel.has(o.id) ? 'is-sel' : ''}`}>
                          <td className="c-check"><input type="checkbox" checked={sel.has(o.id)} onChange={() => setSel(s => toggle(s, o.id))} aria-label={`Seleccionar pedido ${shortId(o.id)}`} /></td>
                          <td>
                            <button type="button" className="ord-rowbtn" onClick={() => setOpen(isOpen ? null : o.id)} aria-expanded={isOpen}>
                              {isOpen ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                              <span className="ord-id">#{shortId(o.id)}</span>
                            </button>
                            <span className="ord-date">{fmtDate(o.created_at)}</span>
                          </td>
                          <td className="c-client"><strong>{o.customer_name || '—'}</strong><span>{o.customer_email || ''}</span></td>
                          <td className="c-num c-hide-sm">{unitsOf(o)}</td>
                          <td className="c-num ord-money">{money(o.total)}</td>
                          <td><PayCell order={o} busy={isVerifying(o.id)} onVerify={() => void verifyStripe([o.id])} /></td>
                          <td>
                            <select className={`ord-status t-${STATUS[st]?.tone}`} value={st} disabled={busy === o.id} onChange={e => void changeStatus(o, e.target.value as Status)} aria-label="Estado del pedido">
                              {(Object.keys(STATUS) as Status[]).map(k => (
                                <option key={k} value={k} disabled={(k === 'shipped' || k === 'delivered') && k !== st && !canShip(o)}>
                                  {STATUS[k].label}{(k === 'shipped' || k === 'delivered') && k !== st && !canShip(o) ? ' (falta cobro)' : ''}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="c-ship c-hide-sm">{o.shipping_carrier || o.tracking_number ? <><strong>{shipLabel(o.shipping_carrier) || 'Guía'}</strong>{o.tracking_number && <span>{o.tracking_number}</span>}</> : <span className="ord-muted">—</span>}</td>
                          <td className="c-act">
                            <div className="ord-acts">
                              {PAID.includes(st) && (
                                <>
                                  <button type="button" className={`ord-btn ord-btn--sm ${st === 'paid' ? 'ord-btn--primary' : ''}`} onClick={() => setShipFor(o)} disabled={!canShip(o)}
                                    title={!canShip(o) ? 'Primero confirma el cobro con Stripe (columna Pago)' : st === 'paid' ? 'DHL, paquetería, entrega personal, recoger, DiDi o proveedor' : 'Editar forma de entrega o guía'}>
                                    <Truck size={13} aria-hidden="true" /> {st === 'paid' ? 'Enviar pedido' : 'Envío'}
                                  </button>
                                  <button type="button" className="ord-btn ord-btn--sm" onClick={() => printLabel(o, cfg)} title="Etiqueta 4×6 para imprimir">
                                    <Tag size={13} aria-hidden="true" /> Etiqueta
                                  </button>
                                </>
                              )}
                              <button type="button" className="ord-icon ord-icon--danger" onClick={() => setDelIds([o.id])} title="Borrar pedido" aria-label={`Borrar pedido ${shortId(o.id)}`}><Trash2 size={15} /></button>
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="ord-detail"><td colSpan={9}>
                            <div className="ord-detail__grid">
                              <section>
                                <h4>Productos</h4>
                                <ul className="ord-items">
                                  {itemsOf(o).length ? itemsOf(o).map((i, k) => (
                                    <li key={k}>
                                      {i.product?.image_url ? <img src={getImageUrl(i.product.image_url, { width: 80, quality: 70 })} alt="" /> : <span className="ord-thumb" />}
                                      <span className="ord-items__name">{i.quantity}× {i.product?.name || 'Producto'}</span>
                                      <span className="ord-money">{money((i.product?.price || 0) * (i.quantity || 0))}</span>
                                    </li>
                                  )) : <li className="ord-muted">Sin detalle de productos</li>}
                                </ul>
                                <p className="ord-total">Total <strong>{money(o.total)} MXN</strong></p>
                                {o.promoter_code && <p className="ord-muted">Promotora: {o.promoter_code}</p>}
                                <PayDetail
                                  order={o}
                                  busy={isVerifying(o.id)}
                                  overridden={override.has(o.id)}
                                  onVerify={() => void verifyStripe([o.id])}
                                  onOverride={() => setOverride(s => new Set(s).add(o.id))}
                                />
                              </section>
                              <section>
                                <h4>Enviar a</h4>
                                <p className="ord-addr">
                                  <strong>{o.customer_name || '—'}</strong><br />
                                  {[o.customer_address, o.customer_neighborhood, [o.customer_city, o.customer_state].filter(Boolean).join(', '), o.customer_zip && `CP ${o.customer_zip}`].filter(Boolean).join(' · ')}
                                  {o.customer_reference && <><br /><em>Ref: {o.customer_reference}</em></>}
                                </p>
                                <div className="ord-inline">
                                  <button type="button" className="ord-btn" onClick={() => void copy(`a-${o.id}`, [o.customer_name, o.customer_address, o.customer_neighborhood, o.customer_city, o.customer_state, o.customer_zip && `CP ${o.customer_zip}`, o.customer_phone && `Tel ${o.customer_phone}`].filter(Boolean).join(', '))}>
                                    {copied === `a-${o.id}` ? <Check size={13} /> : <Copy size={13} />} Copiar dirección
                                  </button>
                                  <button type="button" className="ord-btn" onClick={() => printLabel(o, cfg)}><Tag size={13} /> Etiqueta</button>
                                </div>
                              </section>
                              <section>
                                <h4>Contacto y avisos</h4>
                                <div className="ord-inline">
                                  {o.customer_email && <a className="ord-btn" href={`mailto:${o.customer_email}?subject=${encodeURIComponent(`Tu pedido #${shortId(o.id)} en Divina Store`)}`}><Mail size={13} /> Correo</a>}
                                  {waLink(o.customer_phone, `Hola ${o.customer_name?.split(' ')[0] || ''}, te escribimos de Divina Store por tu pedido #${shortId(o.id)}.`) && (
                                    <a className="ord-btn" href={waLink(o.customer_phone, `Hola ${o.customer_name?.split(' ')[0] || ''}, te escribimos de Divina Store por tu pedido #${shortId(o.id)}.`)!} target="_blank" rel="noreferrer"><MessageCircle size={13} /> WhatsApp</a>
                                  )}
                                </div>
                                <ul className="ord-log">
                                  <li className={o.admin_notified_at ? 'is-ok' : ''}>Aviso a ti: {o.admin_notified_at ? fmtDate(o.admin_notified_at) : 'no enviado'}</li>
                                  <li className={o.customer_email_status === 'delivered' || (!o.customer_email_status && o.customer_notified_at) ? 'is-ok' : ''}>
                                    Confirmación al cliente: {o.customer_notified_at ? fmtDate(o.customer_notified_at) : 'no enviada'}
                                    {o.customer_email_status && <> · <span className={`ord-tag t-${MAIL[o.customer_email_status]?.tone ?? 'info'}`}>{MAIL[o.customer_email_status]?.label ?? o.customer_email_status}</span></>}
                                  </li>
                                  <li className={o.shipping_notified_at ? 'is-ok' : ''}>Aviso de envío: {o.shipping_notified_at ? fmtDate(o.shipping_notified_at) : 'no enviado'}</li>
                                </ul>
                                {PAID.includes(st) && (
                                  <>
                                    <MailFix order={o} busy={busy === o.id} onResend={(email) => void resendConfirmation(o, email)} />
                                    <button type="button" className="ord-link" disabled={busy === o.id} onClick={() => void resendPaidNotice(o)}>Reenviarme el aviso de este pedido</button>
                                  </>
                                )}
                                <NoteField order={o} onSaved={(note) => setOrders(prev => prev.map(x => x.id === o.id ? { ...x, internal_note: note } : x))} onError={(m) => notify('err', m)} />
                              </section>
                            </div>
                          </td></tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
              <p className="ord-foot">{filtered.length} de {orders.length} pedidos</p>
            </div>
          )}
        </>
      )}

      {tab === 'customers' && (
        <>
          <div className="ord-bulk ord-bulk--soft">
            <span>{custSel.size ? <><strong>{custSel.size}</strong> seleccionado{custSel.size === 1 ? '' : 's'}</> : 'Selecciona clientes para enviarles una campaña'}</span>
            <div className="ord-bulk__right">
              <button type="button" className="ord-btn" onClick={() => setCustSel(new Set(shownCustomers.filter(c => c.marketing).map(c => c.email)))}>Seleccionar los que aceptan correos</button>
              <button type="button" className="ord-btn ord-btn--primary" disabled={!custSel.size} onClick={() => goCampaign([...custSel])}><Send size={13} aria-hidden="true" /> Enviar campaña ({custSel.size})</button>
            </div>
          </div>
          {shownCustomers.length === 0 ? <div className="ord-empty">Sin clientes todavía.</div> : (
            <div className="ord-table-wrap">
              <table className="ord-table">
                <thead>
                  <tr>
                    <th className="c-check"><input type="checkbox" checked={shownCustomers.length > 0 && shownCustomers.every(c => custSel.has(c.email))} onChange={() => setCustSel(shownCustomers.every(c => custSel.has(c.email)) ? new Set() : new Set(shownCustomers.map(c => c.email)))} aria-label="Seleccionar todos los clientes" /></th>
                    <th>Cliente</th><th className="c-hide-sm">Ubicación</th><th className="c-num c-hide-sm">Compras</th><th className="c-num">Total</th><th className="c-hide-sm">Último</th><th className="c-hide-sm">Correos</th><th className="c-act">Contactar</th>
                  </tr>
                </thead>
                <tbody>
                  {shownCustomers.map(c => (
                    <tr key={c.email} className={custSel.has(c.email) ? 'is-sel' : ''}>
                      <td className="c-check"><input type="checkbox" checked={custSel.has(c.email)} onChange={() => setCustSel(s => toggle(s, c.email))} aria-label={`Seleccionar ${c.email}`} /></td>
                      <td className="c-client"><strong>{c.name || '—'}</strong><span>{c.email}</span></td>
                      <td className="ord-muted c-hide-sm">{[c.city, c.state].filter(Boolean).join(', ') || '—'}</td>
                      <td className="c-num c-hide-sm">{c.orders}</td>
                      <td className="c-num ord-money">{money(c.spent)}</td>
                      <td className="ord-muted c-hide-sm">{fmtDate(c.last)}</td>
                      <td className="c-hide-sm"><span className={`ord-tag ${c.marketing ? 't-ok' : ''}`}>{c.marketing ? 'Acepta' : 'No'}</span></td>
                      <td className="c-act">
                        <button type="button" className="ord-icon ord-icon--primary" onClick={() => goCampaign([c.email])} title="Enviar email (Newsletter y campañas)" aria-label={`Enviar email a ${c.email}`}><Mail size={15} /></button>
                        {waLink(c.phone) ? <a className="ord-icon" href={waLink(c.phone, `Hola ${c.name.split(' ')[0] || ''}, te escribimos de Divina Store.`)!} target="_blank" rel="noreferrer" title="WhatsApp" aria-label={`WhatsApp a ${c.name || c.email}`}><MessageCircle size={15} /></a> : <span className="ord-icon is-ghost" aria-hidden="true" />}
                        <button type="button" className="ord-icon" onClick={() => void copy(`e-${c.email}`, c.email)} title="Copiar correo" aria-label={`Copiar ${c.email}`}>{copied === `e-${c.email}` ? <Check size={15} /> : <Copy size={15} />}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="ord-foot">Compras y total cuentan solo pedidos pagados.</p>
            </div>
          )}
        </>
      )}

      {shipFor && (
        <ShipModal
          order={shipFor}
          onClose={() => setShipFor(null)}
          onDone={(patch, msg) => { setOrders(prev => prev.map(x => x.id === shipFor.id ? { ...x, ...patch } : x)); setShipFor(null); notify(msg.kind, msg.text); }}
          onLabel={(o) => printLabel(o, cfg)}
          pickup={cfg}
        />
      )}

      {delIds && (
        <DeleteModal
          orders={orders.filter(o => delIds.includes(o.id))}
          busy={busy === 'delete'}
          onCancel={() => setDelIds(null)}
          onConfirm={() => void doDelete(delIds)}
        />
      )}

      {payOpen && (
        <PaymentsModal
          orders={orders}
          verifying={verifying}
          onVerify={(ids) => void verifyStripe(ids)}
          onClose={() => setPayOpen(false)}
          onGo={(id) => { setPayOpen(false); setTab('orders'); setStatus('all'); setPeriod('all'); setQ(shortId(id).toLowerCase()); setOpen(id); }}
        />
      )}

      {toast && <div className={`ord-toast is-${toast.kind}`} role="status">{toast.text}</div>}
    </div>
  );
};

/* ── Ficha de resumen ── */
const Kpi: React.FC<{ label: string; value: string; hint?: string; tone?: string; onClick?: () => void }> = ({ label, value, hint, tone, onClick }) => {
  const inner = <><span className="ord-kpi__label">{label}</span><strong className="ord-kpi__value">{value}</strong>{hint && <span className="ord-kpi__hint">{hint}</span>}</>;
  return onClick
    ? <button type="button" role="listitem" className={`ord-kpi is-click ${tone ? `t-${tone}` : ''}`} onClick={onClick}>{inner}</button>
    : <div role="listitem" className={`ord-kpi ${tone ? `t-${tone}` : ''}`}>{inner}</div>;
};

/* ── Reenviar confirmación al cliente (con corrección de correo) ── */
const MailFix: React.FC<{ order: Order; busy: boolean; onResend: (email?: string) => void }> = ({ order, busy, onResend }) => {
  const failed = order.customer_email_status === 'bounced' || order.customer_email_status === 'error' || !order.customer_notified_at;
  const [editing, setEditing] = useState(failed && order.customer_email_status === 'bounced');
  const [v, setV] = useState(order.customer_email || '');
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
  if (!editing) {
    return (
      <div className="ord-inline" style={{ marginBottom: 6 }}>
        <button type="button" className={`ord-btn ord-btn--sm ${failed ? 'ord-btn--primary' : ''}`} disabled={busy || !order.customer_email} onClick={() => onResend()}>
          <Send size={12} aria-hidden="true" /> {busy ? 'Enviando…' : 'Reenviar confirmación'}
        </button>
        <button type="button" className="ord-link" onClick={() => setEditing(true)}>Corregir correo</button>
      </div>
    );
  }
  return (
    <form className="ord-inline ord-mailfix" style={{ marginBottom: 6 }} onSubmit={(e) => { e.preventDefault(); if (ok) onResend(v.trim()); }}>
      <input type="email" value={v} onChange={(e) => setV(e.target.value)} aria-label="Correo del cliente" aria-invalid={!ok} placeholder="correo@cliente.com" />
      <button type="submit" className="ord-btn ord-btn--sm ord-btn--primary" disabled={busy || !ok}><Send size={12} aria-hidden="true" /> {busy ? 'Enviando…' : 'Guardar y reenviar'}</button>
      <button type="button" className="ord-link" onClick={() => setEditing(false)}>Cancelar</button>
    </form>
  );
};

/* ── Nota interna ── */
const NoteField: React.FC<{ order: Order; onSaved: (n: string) => void; onError: (m: string) => void }> = ({ order, onSaved, onError }) => {
  const [v, setV] = useState(order.internal_note || '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const dirty = v !== (order.internal_note || '');
  return (
    <div className="ord-note">
      <label htmlFor={`note-${order.id}`}>Nota interna (no la ve el cliente)</label>
      <textarea id={`note-${order.id}`} rows={2} value={v} onChange={e => { setV(e.target.value); setState('idle'); }} placeholder="Ej. comprado en Farmacias del Ahorro, llega el jueves" />
      <button type="button" className="ord-btn" disabled={!dirty || state === 'saving'} onClick={async () => {
        setState('saving');
        const err = await updateOrder(order.id, { internal_note: v } as Partial<Order>);
        if (err) { setState('idle'); return onError(`No se guardó la nota: ${err}`); }
        setState('saved'); onSaved(v);
      }}>{state === 'saving' ? 'Guardando…' : state === 'saved' && !dirty ? <><Check size={13} /> Guardada</> : 'Guardar nota'}</button>
    </div>
  );
};

/* ── Modal: enviar pedido (DHL · paquetería/correo · entrega personal · recoger · DiDi · proveedor) ── */
const SHIP_KINDS: Array<{ k: ShipKind; icon: React.ReactNode; title: string; hint: string }> = [
  { k: 'dhl', icon: <Plane size={14} aria-hidden="true" />, title: 'DHL', hint: 'Con guía; rastreo automático' },
  { k: 'paqueteria', icon: <Package size={14} aria-hidden="true" />, title: 'Paquetería / Correo', hint: 'Estafeta, FedEx, Correos…' },
  { k: 'personal', icon: <Users size={14} aria-hidden="true" />, title: 'Entrega personal', hint: 'Tú lo llevas' },
  { k: 'pickup', icon: <Store size={14} aria-hidden="true" />, title: 'Recoger pedido', hint: 'La clienta pasa por él' },
  { k: 'didi', icon: <Bike size={14} aria-hidden="true" />, title: 'DiDi Entrega', hint: 'Repartidor el mismo día' },
  { k: 'proveedor', icon: <Warehouse size={14} aria-hidden="true" />, title: 'Directo del proveedor', hint: 'La marca o tienda lo envía' },
];

const ShipModal: React.FC<{
  order: Order; pickup: ShipCfg; onClose: () => void; onLabel: (o: Order) => void;
  onDone: (patch: Partial<Order>, msg: { kind: 'ok' | 'err'; text: string }) => void;
}> = ({ order, pickup, onClose, onDone, onLabel }) => {
  const initial = shipKindOf(order.shipping_carrier);
  // Sin envío capturado: se propone lo que eligió la clienta en el carrito (didi · sucursal · envío a domicilio)
  const chosen = order.delivery_method === 'didi' ? 'didi' : order.delivery_method === 'sucursal' ? 'pickup' : 'dhl';
  const [kind, setKind] = useState<ShipKind>(order.shipping_carrier ? initial.kind : chosen);
  const [carrier, setCarrier] = useState(initial.carrier && CARRIERS.includes(initial.carrier) ? initial.carrier : initial.kind === 'paqueteria' && initial.carrier ? 'Otra' : 'Estafeta');
  const [otherCarrier, setOtherCarrier] = useState(initial.kind === 'paqueteria' && initial.carrier && !CARRIERS.includes(initial.carrier) ? initial.carrier : '');
  const [supplier, setSupplier] = useState(initial.supplier);
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [tracking, setTracking] = useState(order.tracking_number || '');
  const [url, setUrl] = useState(order.tracking_url || '');
  const [urlTouched, setUrlTouched] = useState(Boolean(order.tracking_url));
  const [delivered, setDelivered] = useState(order.status === 'delivered');
  const [notifyCustomer, setNotifyCustomer] = useState(Boolean(order.customer_email) && !order.shipping_notified_at);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  // Proveedor sugerido: el principal de los productos del pedido (Precios automáticos)
  useEffect(() => {
    const ids = itemsOf(order).map(i => i.product?.id).filter(Boolean) as string[];
    if (!ids.length) return;
    void supabase.from('product_sources').select('shop').in('product_id', ids).eq('is_primary', true).then(({ data }) => {
      const list = [...new Set((data ?? []).map((r: { shop: string }) => r.shop).filter(Boolean))];
      setSuppliers(list);
      if (list.length && !initial.supplier) setSupplier(list[0]);
    }, () => undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  // DHL: el enlace de rastreo se arma solo con la guía (si no lo editaste a mano)
  useEffect(() => {
    if (kind === 'dhl' && !urlTouched) setUrl(tracking.trim() ? dhlUrl(tracking) : '');
  }, [kind, tracking, urlTouched]);

  const local = kind === 'personal' || kind === 'pickup';
  const finishable = local || kind === 'didi';
  const needsGuide = kind === 'dhl' || kind === 'paqueteria';
  const carrierName = kind === 'dhl' ? 'DHL' : carrier === 'Otra' ? otherCarrier.trim() : carrier;
  const urlOk = !url || /^https?:\/\//i.test(url.trim());
  const pickupAddr = [pickup.ship_from_address, [pickup.ship_from_city, pickup.ship_from_state].filter(Boolean).join(', '), pickup.ship_from_zip && `CP ${pickup.ship_from_zip}`].filter(Boolean).join(' · ');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (kind === 'paqueteria' && !carrierName) return setError('Escribe el nombre de la paquetería.');
    if (needsGuide && !tracking.trim()) return setError('Escribe el número de guía.');
    if (kind === 'proveedor' && !supplier.trim()) return setError('Escribe quién lo envía (marca o tienda).');
    if (!urlOk) return setError('El enlace debe empezar con https://');
    setSaving(true); setError('');
    const label = kind === 'personal' ? 'Entrega personal'
      : kind === 'pickup' ? PICKUP_LABEL
      : kind === 'didi' ? DIDI_LABEL
      : kind === 'proveedor' ? `Directo de: ${supplier.trim()}`
      : carrierName;
    const patch: Partial<Order> = {
      status: finishable && delivered ? 'delivered' : 'shipped',
      shipping_carrier: label,
      tracking_number: local ? null : tracking.trim() || null,
      tracking_url: local ? null : url.trim() || null,
      shipped_at: order.shipped_at || new Date().toISOString(),
    };
    const err = await updateOrder(order.id, patch);
    if (err) { setSaving(false); return setError(`No se guardó: ${err}`); }
    const done = patch.status === 'delivered' ? 'Pedido marcado como entregado'
      : kind === 'pickup' ? 'Pedido listo para recoger' : 'Pedido marcado como enviado';
    if (notifyCustomer) {
      const { data } = await supabase.auth.getSession();
      const r = await fetch('/api/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
        body: JSON.stringify({ type: 'order-shipped', orderId: order.id }),
      });
      const d = await r.json().catch(() => ({}));
      setSaving(false);
      if (!r.ok) return onDone(patch, { kind: 'err', text: `${done}, pero el correo falló: ${d.error || r.status}` });
      return onDone({ ...patch, shipping_notified_at: new Date().toISOString() }, { kind: 'ok', text: `${done} y cliente avisado por correo.` });
    }
    setSaving(false);
    onDone(patch, { kind: 'ok', text: `${done}.` });
  };

  const submitText = saving ? 'Guardando…'
    : finishable && delivered ? 'Marcar como entregado'
    : kind === 'pickup' ? 'Marcar listo para recoger'
    : 'Marcar como enviado';

  return (
    <div className="ord-modal" role="dialog" aria-modal="true" aria-labelledby="ship-title" onClick={() => !saving && onClose()}>
      <form className="ord-modal__panel ord-shipm" onClick={e => e.stopPropagation()} onSubmit={submit} noValidate>
        <header>
          <h2 id="ship-title"><Truck size={16} aria-hidden="true" /> Enviar pedido #{shortId(order.id)}</h2>
          <button type="button" className="ord-icon" onClick={onClose} disabled={saving} aria-label="Cerrar"><X size={15} /></button>
        </header>
        <p className="ord-modal__to"><strong>{order.customer_name}</strong> · {[order.customer_city, order.customer_state].filter(Boolean).join(', ')} · {unitsOf(order)} pza · {money(order.total)}</p>
        {order.delivery_method && (
          <p className="ord-hint">La clienta eligió: <strong>{order.delivery_method === 'didi' ? 'DiDi Entrega' : order.delivery_method === 'sucursal' ? 'Recoger en sucursal' : 'Envío a domicilio'}</strong></p>
        )}

        <div className="ord-seg ord-seg--6" role="radiogroup" aria-label="Forma de entrega">
          {SHIP_KINDS.map(x => (
            <button key={x.k} type="button" role="radio" aria-checked={kind === x.k} onClick={() => { setKind(x.k); setError(''); }}>
              <strong>{x.icon} {x.title}</strong><span>{x.hint}</span>
            </button>
          ))}
        </div>

        {kind === 'paqueteria' && (
          <div className="ord-grid2">
            <label className="ord-field">Paquetería
              <select value={carrier} onChange={e => setCarrier(e.target.value)}>{CARRIERS.map(c => <option key={c}>{c}</option>)}</select>
            </label>
            {carrier === 'Otra'
              ? <label className="ord-field">Nombre de la paquetería<input value={otherCarrier} onChange={e => setOtherCarrier(e.target.value)} placeholder="Ej. Sendex" /></label>
              : <span />}
          </div>
        )}
        {kind === 'proveedor' && (
          <label className="ord-field">Quién lo envía (marca o tienda)
            <input value={supplier} onChange={e => setSupplier(e.target.value)} placeholder="Ej. Amazon, ISDIN, Liverpool" list="ship-suppliers" />
            <datalist id="ship-suppliers">{suppliers.map(x => <option key={x} value={x} />)}</datalist>
          </label>
        )}

        {(needsGuide || kind === 'proveedor') && (
          <>
            <div className="ord-grid2">
              <label className="ord-field">Número de guía{kind === 'proveedor' ? ' (si te la dieron)' : ''}
                <input value={tracking} onChange={e => setTracking(e.target.value)} placeholder={kind === 'dhl' ? 'Ej. 1234567890 (10 dígitos)' : 'Ej. 1234567890'} autoComplete="off" inputMode={kind === 'dhl' ? 'numeric' : undefined} />
              </label>
              <label className="ord-field">Enlace de rastreo {kind === 'dhl' ? '(automático)' : '(opcional)'}
                <input value={url} onChange={e => { setUrl(e.target.value); setUrlTouched(true); }} placeholder="https://…" inputMode="url" aria-invalid={!urlOk} />
              </label>
            </div>
            {kind === 'proveedor' && <p className="ord-hint">Al cliente le decimos que sale directo del almacén de la marca o distribuidor y que puede llegar con su empaque.</p>}
          </>
        )}

        {kind === 'didi' && (
          <>
            <div className="ord-grid2">
              <label className="ord-field">Liga para seguir la entrega (opcional)
                <input value={url} onChange={e => setUrl(e.target.value)} placeholder="Pega la liga que comparte DiDi" inputMode="url" aria-invalid={!urlOk} />
              </label>
              <label className="ord-field">ID del viaje (opcional)
                <input value={tracking} onChange={e => setTracking(e.target.value)} placeholder="Ej. 4F7K2…" autoComplete="off" />
              </label>
            </div>
            <p className="ord-hint">Pide el repartidor en la app de DiDi y copia aquí la liga de seguimiento para que la clienta lo vea llegar.</p>
          </>
        )}

        {kind === 'pickup' && (
          <div className="ord-pickup">
            <Store size={14} aria-hidden="true" />
            <div>
              <strong>Dónde recoge</strong>
              <span>{pickupAddr || 'Sin dirección: captúrala en Pedidos → Ajustes (remitente). Se le envía por correo a la clienta.'}</span>
            </div>
          </div>
        )}

        {finishable && (
          <label className="ord-check">
            <input type="checkbox" checked={delivered} onChange={e => setDelivered(e.target.checked)} />
            {kind === 'pickup' ? 'Ya lo recogió (marcar como Entregado)' : 'Ya lo entregué (marcar como Entregado)'}
          </label>
        )}

        <label className="ord-check">
          <input type="checkbox" checked={notifyCustomer} disabled={!order.customer_email} onChange={e => setNotifyCustomer(e.target.checked)} />
          Avisar al cliente por correo{order.customer_email ? ` (${order.customer_email})` : ' (sin correo)'}{order.shipping_notified_at ? ' — ya se le avisó una vez' : ''}
        </label>
        {error && <p className="ord-error" role="alert">{error}</p>}
        <footer>
          <button type="button" className="ord-btn" onClick={() => onLabel({ ...order, shipping_carrier: needsGuide ? carrierName : order.shipping_carrier, tracking_number: needsGuide ? tracking : order.tracking_number })}><Tag size={13} /> Etiqueta</button>
          <span className="ord-spacer" />
          <button type="button" className="ord-btn" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="submit" className="ord-btn ord-btn--primary" disabled={saving}>{submitText}</button>
        </footer>
      </form>
    </div>
  );
};

/* ── Ajustes: correo de avisos y remitente de etiquetas ── */
const ConfigPanel: React.FC<{ cfg: ShipCfg; onSaved: (c: ShipCfg) => void; onError: (m: string) => void }> = ({ cfg, onSaved, onError }) => {
  const [v, setV] = useState<ShipCfg>(cfg);
  const [saving, setSaving] = useState(false);
  const emailsOk = v.orders_notify_email.split(',').map(x => x.trim()).filter(Boolean).every(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
  const field = (k: keyof ShipCfg, label: string, ph = '') => (
    <label className="ord-field">{label}<input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} placeholder={ph} /></label>
  );
  return (
    <section className="ord-cfg" aria-label="Ajustes de pedidos">
      <div className="ord-cfg__grid">
        <label className="ord-field ord-cfg__wide">Avisarme de pedidos nuevos en (separa varios con coma)
          <input value={v.orders_notify_email} onChange={e => setV({ ...v, orders_notify_email: e.target.value })} placeholder="tu@correo.com" aria-invalid={!emailsOk} />
        </label>
        {field('ship_from_name', 'Remitente', 'Divina Store MX')}
        {field('ship_from_phone', 'Teléfono remitente', '55 1234 5678')}
        {field('ship_from_address', 'Calle y número, colonia')}
        {field('ship_from_city', 'Ciudad / Alcaldía')}
        {field('ship_from_state', 'Estado', 'CDMX')}
        {field('ship_from_zip', 'CP')}
      </div>
      <div className="ord-inline">
        <span className="ord-muted">El remitente sale en las etiquetas. El aviso llega cuando un pago se aprueba.</span>
        <span className="ord-spacer" />
        <button type="button" className="ord-btn ord-btn--primary" disabled={saving || !emailsOk} onClick={async () => {
          setSaving(true);
          const rows = CFG_KEYS.map(k => ({ key: k, value: v[k].trim() }));
          const { error } = await supabase.from('store_config').upsert(rows, { onConflict: 'key' });
          setSaving(false);
          if (error) return onError(`No se pudieron guardar los ajustes: ${error.message}`);
          onSaved(v);
        }}>{saving ? 'Guardando…' : 'Guardar ajustes'}</button>
      </div>
    </section>
  );
};

/* ── Pago Stripe: celda de la tabla ── */
const PayCell: React.FC<{ order: Order; busy: boolean; onVerify: () => void }> = ({ order: o, busy, onVerify }) => {
  const k = payKey(o);
  const mm = payMismatch(o);
  const c = PAY[k];
  const tone = mm ? 'bad' : c.tone;
  const canAsk = k !== 'none' && k !== 'legacy';
  return (
    <div className="ord-pay">
      <button
        type="button"
        className={`ord-pay__chip t-${tone}`}
        onClick={onVerify}
        disabled={busy || !canAsk}
        title={mm ? `Stripe cobró ${money(Number(payAmount(o)))} y el pedido es de ${money(o.total)}` : `${c.hint}${canAsk ? ' · clic para consultar a Stripe' : ''}`}
        aria-label={`Pago: ${mm ? 'monto distinto' : c.label}${canAsk ? '. Consultar a Stripe' : ''}`}
      >
        {busy ? <RefreshCw size={11} className="ord-spin" aria-hidden="true" /> : k === 'paid' && !mm ? <ShieldCheck size={11} aria-hidden="true" /> : null}
        {busy ? 'Consultando' : mm ? 'Monto distinto' : c.label}
      </button>
      {cardOf(o) && <span className="ord-pay__no" title={cardOf(o)}>{cardOf(o)}</span>}
    </div>
  );
};

/* ── Pago Stripe: detalle dentro del pedido ── */
const PayDetail: React.FC<{ order: Order; busy: boolean; overridden: boolean; onVerify: () => void; onOverride: () => void }> = ({ order: o, busy, overridden, onVerify, onOverride }) => {
  const [ask, setAsk] = useState(false);
  const k = payKey(o);
  const mm = payMismatch(o);
  const pi = payInfo(o);
  const id = stripeId(o);
  const paid = PAID.includes((o.status || 'pending') as Status);
  const why = pi.stripe_decline_code ? (DECLINE[pi.stripe_decline_code] || pi.stripe_decline_code) : '';
  const rows: [string, React.ReactNode][] = [
    ['Estado', mm ? 'Monto distinto' : PAY[k].label],
    ['Tarjeta', cardOf(o) || '—'],
    ['Cobrado', payAmount(o) != null ? money(Number(payAmount(o))) : '—'],
    ...(refundedOf(o) ? [['Reembolsado', money(refundedOf(o))] as [string, React.ReactNode]] : []),
    ...((why || pi.stripe_error) && k !== 'paid' ? [['Motivo', [why, pi.stripe_error].filter(Boolean).join(' · ')] as [string, React.ReactNode]] : []),
    ['Pagado', fmtDate(pi.paid_at || o.stripe_paid_at)],
    ['ID de pago', id || '—'],
    ['Consultado', pi.stripe_verified_at ? fmtDate(pi.stripe_verified_at) : 'nunca'],
    ...(pi.stripe_livemode === false ? [['Modo', 'Prueba (test): no es dinero real'] as [string, React.ReactNode]] : []),
  ];
  return (
    <div className={`ord-paybox t-${mm ? 'bad' : PAY[k].tone}`}>
      <div className="ord-paybox__head">
        <h4><StripeMark size={12} /> Pago Stripe</h4>
        <div className="ord-inline">
          {stripeLink(o) && (
            <a className="ord-btn" href={stripeLink(o)!} target="_blank" rel="noreferrer" title="Abrir el cobro en tu panel de Stripe">
              Stripe <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
          {pi.receipt_url && (
            <a className="ord-btn" href={String(pi.receipt_url)} target="_blank" rel="noreferrer" title="Recibo que Stripe le envió a la clienta">
              Recibo <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
          <button type="button" className="ord-btn" disabled={busy || k === 'legacy'} onClick={onVerify} title="Consulta el cobro en Stripe y actualiza el pedido">
            <RefreshCw size={12} className={busy ? 'ord-spin' : ''} aria-hidden="true" /> {busy ? 'Consultando…' : 'Consultar a Stripe'}
          </button>
        </div>
      </div>
      <dl>
        {rows.map(([a, b]) => <React.Fragment key={a}><dt>{a}</dt><dd className={a === 'ID de pago' ? 'is-mono' : ''}>{b}</dd></React.Fragment>)}
      </dl>
      {paid && !payOk(o) && (
        overridden ? (
          <p className="ord-paybox__warn"><AlertTriangle size={12} aria-hidden="true" /> Envío habilitado manualmente para este pedido.</p>
        ) : ask ? (
          <p className="ord-paybox__warn">
            <AlertTriangle size={12} aria-hidden="true" /> ¿Ya confirmaste el pago (Stripe o transferencia)?
            <button type="button" className="ord-btn ord-btn--danger" onClick={() => { onOverride(); setAsk(false); }}>Sí, habilitar envío</button>
            <button type="button" className="ord-btn" onClick={() => setAsk(false)}>No</button>
          </p>
        ) : (
          <p className="ord-paybox__warn">
            <AlertTriangle size={12} aria-hidden="true" /> No se puede enviar hasta que Stripe confirme el cobro.
            <button type="button" className="ord-link" onClick={() => setAsk(true)}>Enviar de todos modos</button>
          </p>
        )
      )}
    </div>
  );
};

/* ── Modal: pagos Stripe ── */
type PayFilter = 'all' | 'paid' | 'pending' | 'problem' | 'unverified';
const PaymentsModal: React.FC<{
  orders: Order[]; verifying: string[] | 'all' | null;
  onVerify: (ids?: string[]) => void; onClose: () => void; onGo: (id: string) => void;
}> = ({ orders, verifying, onVerify, onClose, onGo }) => {
  const [f, setF] = useState<PayFilter>('all');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Cobros de Stripe + pedidos marcados como pagados sin cobro registrado (sospechosos)
  const rows = useMemo(() => orders
    .filter(o => stripeId(o) || PAID.includes((o.status || 'pending') as Status))
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')), [orders]);

  const group = (o: Order): PayFilter => {
    const k = payKey(o);
    if ((k === 'paid' && !payMismatch(o)) || k === 'legacy') return 'paid';
    if (k === 'processing' || k === 'action') return 'pending';
    if (k === 'unverified') return 'unverified';
    return 'problem'; // rechazado, cancelado, reembolsado, en disputa, monto distinto o pagado sin cobro
  };
  const n = (g: PayFilter) => rows.filter(o => group(o) === g).length;
  const charged = rows.filter(o => payKey(o) === 'paid');
  const chargedSum = charged.reduce((s, o) => s + Number(payAmount(o) ?? o.total ?? 0), 0);
  const refundedSum = rows.reduce((s, o) => s + refundedOf(o), 0);
  const shown = f === 'all' ? rows : rows.filter(o => group(o) === f);
  const all = verifying === 'all';
  const busyRow = (id: string) => all || (Array.isArray(verifying) && verifying.includes(id));
  const checkable = rows.filter(o => stripeId(o)).map(o => o.id);

  const FILTERS: [PayFilter, string, string?][] = [
    ['all', 'Todos'], ['paid', 'Cobrados', 'ok'], ['pending', 'En proceso', 'warn'], ['problem', 'Con problema', 'bad'], ['unverified', 'Sin verificar'],
  ];

  return (
    <div className="ord-modal" role="dialog" aria-modal="true" aria-labelledby="pay-title" onClick={onClose}>
      <div className="ord-modal__panel ord-paym" onClick={e => e.stopPropagation()}>
        <header className="ord-paym__head">
          <div className="ord-paym__brand">
            <span className="ord-paym__logo"><StripeMark size={18} /></span>
            <div>
              <h2 id="pay-title">Pagos Stripe</h2>
              <p>Cobros con tarjeta confirmados directo con Stripe</p>
            </div>
          </div>
          <div className="ord-inline">
            <a className="ord-btn" href={`${STRIPE_DASH}/payments`} target="_blank" rel="noreferrer">Panel de Stripe <ExternalLink size={12} aria-hidden="true" /></a>
            <button type="button" className="ord-btn ord-btn--stripe-solid" disabled={Boolean(verifying) || !checkable.length} onClick={() => onVerify(checkable.slice(0, 25))}>
              <RefreshCw size={13} className={all || Array.isArray(verifying) ? 'ord-spin' : ''} aria-hidden="true" /> {verifying ? 'Consultando a Stripe…' : 'Verificar con Stripe'}
            </button>
            <button ref={closeRef} type="button" className="ord-icon" onClick={onClose} aria-label="Cerrar"><X size={15} /></button>
          </div>
        </header>

        <div className="ord-kpis ord-kpis--tight" role="list">
          <Kpi label="Cobrado" value={money(chargedSum)} hint={`${charged.length} cobro${charged.length === 1 ? '' : 's'}`} tone="ok" />
          <Kpi label="En proceso" value={String(n('pending'))} tone={n('pending') ? 'warn' : undefined} />
          <Kpi label="Con problema" value={String(n('problem'))} tone={n('problem') ? 'warn' : undefined} />
          <Kpi label="Reembolsado" value={money(refundedSum)} />
          <Kpi label="Sin verificar" value={String(n('unverified'))} />
        </div>

        <div className="ord-chips" role="group" aria-label="Filtrar pagos">
          {FILTERS.map(([k, label, tone]) => (
            <button key={k} type="button" className={`ord-chip ${f === k ? 'is-on' : ''} ${tone ? `t-${tone}` : ''}`} aria-pressed={f === k} onClick={() => setF(k)}>
              {label} <em>{k === 'all' ? rows.length : n(k)}</em>
            </button>
          ))}
        </div>

        <div className="ord-table-wrap ord-paym__table">
          {shown.length === 0 ? <div className="ord-empty">Nada en esta vista.</div> : (
            <table className="ord-table">
              <thead>
                <tr>
                  <th>Pedido</th><th>Cliente</th><th>Tarjeta</th><th className="c-num">Monto</th><th>Estado</th><th className="c-hide-sm">Consultado</th><th className="c-act" aria-label="Acciones" />
                </tr>
              </thead>
              <tbody>
                {shown.map(o => {
                  const k = payKey(o); const mm = payMismatch(o);
                  const paidNoCharge = k === 'none' && PAID.includes((o.status || 'pending') as Status);
                  const pi = payInfo(o);
                  return (
                    <tr key={o.id}>
                      <td>
                        <button type="button" className="ord-rowbtn" onClick={() => onGo(o.id)} title="Ver pedido"><span className="ord-id">#{shortId(o.id)}</span> <ArrowRight size={11} aria-hidden="true" /></button>
                        <span className="ord-date ord-date--flat">{fmtDate(o.created_at)}</span>
                      </td>
                      <td className="c-client"><strong>{o.customer_name || '—'}</strong><span>{o.customer_email || ''}</span></td>
                      <td className="ord-mono">{cardOf(o) || '—'}</td>
                      <td className="c-num">
                        <span className="ord-money">{payAmount(o) != null ? money(Number(payAmount(o))) : '—'}</span>
                        {mm && <span className="ord-sub2 is-bad">pedido {money(o.total)}</span>}
                        {refundedOf(o) > 0 && <span className="ord-sub2 is-bad">−{money(refundedOf(o))} reemb.</span>}
                      </td>
                      <td>
                        <span className={`ord-pay__chip is-static t-${mm || paidNoCharge ? 'bad' : PAY[k].tone}`} title={pi.stripe_error || PAY[k].hint}>
                          {mm ? 'Monto distinto' : paidNoCharge ? 'Pagado sin cobro' : PAY[k].label}
                        </span>
                      </td>
                      <td className="ord-muted c-hide-sm">{pi.stripe_verified_at ? fmtDate(pi.stripe_verified_at) : '—'}</td>
                      <td className="c-act">
                        {stripeLink(o) && (
                          <a className="ord-icon" href={stripeLink(o)!} target="_blank" rel="noreferrer" title="Abrir en Stripe" aria-label={`Abrir en Stripe el pedido ${shortId(o.id)}`}><ExternalLink size={14} /></a>
                        )}
                        <button type="button" className="ord-icon" disabled={!stripeId(o) || busyRow(o.id)} onClick={() => onVerify([o.id])} title="Consultar a Stripe" aria-label={`Consultar a Stripe el pedido ${shortId(o.id)}`}>
                          <RefreshCw size={14} className={busyRow(o.id) ? 'ord-spin' : ''} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <p className="ord-muted ord-paym__note">
          Estado, tarjeta, monto y reembolsos vienen directo de Stripe. Solo se puede enviar un pedido cuando Stripe lo reporta <strong>Cobrado</strong> y el monto coincide.
        </p>
      </div>
    </div>
  );
};

/* ── Modal: borrar pedido(s) con doble confirmación ── */
const DeleteModal: React.FC<{ orders: Order[]; busy: boolean; onCancel: () => void; onConfirm: () => void }> = ({ orders, busy, onCancel, onConfirm }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [word, setWord] = useState('');
  const firstRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const n = orders.length;
  const paidOnes = orders.filter(o => PAID.includes((o.status || 'pending') as Status));
  const charged = orders.filter(o => payKey(o) === 'paid');
  const ok = word.trim().toUpperCase() === 'BORRAR';

  useEffect(() => {
    if (step === 1) firstRef.current?.focus(); else inputRef.current?.focus();
  }, [step]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onCancel]);

  if (!n) return null;
  return (
    <div className="ord-modal" role="alertdialog" aria-modal="true" aria-labelledby="del-title" aria-describedby="del-desc" onClick={() => !busy && onCancel()}>
      <div className="ord-modal__panel ord-del" onClick={e => e.stopPropagation()}>
        <header>
          <h2 id="del-title"><Trash2 size={16} aria-hidden="true" /> Borrar {n === 1 ? `pedido #${shortId(orders[0].id)}` : `${n} pedidos`}</h2>
          <span className="ord-del__step" aria-label={`Paso ${step} de 2`}><i className={step >= 1 ? 'is-on' : ''} /><i className={step >= 2 ? 'is-on' : ''} /></span>
        </header>

        <ul className="ord-del__list">
          {orders.slice(0, 5).map(o => (
            <li key={o.id}>
              <span className="ord-id">#{shortId(o.id)}</span>
              <span className="ord-del__who">{o.customer_name || o.customer_email || '—'}</span>
              <span className={`ord-tag t-${STATUS[(o.status || 'pending') as Status]?.tone || 'info'}`}>{STATUS[(o.status || 'pending') as Status]?.label || o.status}</span>
              <span className="ord-money">{money(o.total)}</span>
            </li>
          ))}
          {n > 5 && <li className="ord-muted">y {n - 5} más…</li>}
        </ul>

        {step === 1 ? (
          <>
            <p id="del-desc" className="ord-del__msg">
              Se borra{n === 1 ? '' : 'n'} de tu base para siempre: productos, dirección, avisos y notas. No se puede deshacer.
            </p>
            {charged.length > 0 && (
              <p className="ord-error" role="note">
                <AlertTriangle size={12} aria-hidden="true" />
                <span>{charged.length === 1 ? 'Este pedido tiene' : `${charged.length} pedidos tienen`} un cobro en Stripe. Borrar <strong>no devuelve el dinero</strong>: si toca reembolsar, hazlo primero en Stripe.</span>
              </p>
            )}
            {paidOnes.length > 0 && charged.length === 0 && (
              <p className="ord-error" role="note"><AlertTriangle size={12} aria-hidden="true" /><span>{paidOnes.length === 1 ? 'Es un pedido pagado' : `${paidOnes.length} son pedidos pagados`}: dejarán de contar en ventas y clientes.</span></p>
            )}
            <footer>
              <span className="ord-spacer" />
              <button ref={firstRef} type="button" className="ord-btn" onClick={onCancel}>Cancelar</button>
              <button type="button" className="ord-btn ord-btn--danger" onClick={() => setStep(2)}>Sí, quiero borrar{n === 1 ? 'lo' : 'los'}</button>
            </footer>
          </>
        ) : (
          <form onSubmit={e => { e.preventDefault(); if (ok && !busy) onConfirm(); }} className="ord-del__confirm">
            <label className="ord-field" id="del-desc"><span>Confirmación final: escribe <b className="ord-del__word">BORRAR</b> para borrar{n === 1 ? 'lo' : 'los'} para siempre</span>
              <input ref={inputRef} value={word} onChange={e => setWord(e.target.value)} autoComplete="off" spellCheck={false} placeholder="BORRAR" aria-invalid={word.length > 0 && !ok} />
            </label>
            <footer>
              <button type="button" className="ord-link" onClick={() => { setStep(1); setWord(''); }} disabled={busy}>Atrás</button>
              <span className="ord-spacer" />
              <button type="button" className="ord-btn" onClick={onCancel} disabled={busy}>Cancelar</button>
              <button type="submit" className="ord-btn ord-btn--danger-solid" disabled={!ok || busy}>
                {busy ? <><RefreshCw size={13} className="ord-spin" aria-hidden="true" /> Borrando…</> : <><Trash2 size={13} aria-hidden="true" /> Borrar para siempre</>}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
};
