/**
 * AdminPromoters.tsx — Promotores y comisiones (/admin/promotores)
 * Lista con ventas, vendido y comisión por pagar · Activo/Pausado · Estado de cuenta (modal) · Borrar (doble confirmación).
 * Estado de cuenta: datos y cuenta bancaria (CLABE, editable), resumen, movimientos con saldo (comisiones y pagos),
 * filtro por periodo, registrar pago, imprimir/PDF y CSV.
 * Cuenta bancaria y borrar requieren la migración 20261203120000_promoters_bank_delete.sql.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText, Trash2, X, Copy, Check, Printer, Download, Pencil, AlertTriangle, RefreshCw, Landmark, Link2, Wallet,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { bankFromClabe, clabeDigits, clabeMasked, clabePretty, clabeValid } from '../../lib/clabe';
import type { Order, Promoter } from '../../types';
import './AdminPromoters.css';

type PromoterSummary = Promoter & {
  orders: Order[];
  salesCount: number;
  unitsCount: number;
  salesTotal: number;
  pendingCommission: number;
  paidCommission: number;
};

const PAID = ['paid', 'shipped', 'delivered'];
const SITE = 'https://www.divinastore.com.mx';
const money = (value: number) => (Number(value) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const date = (value?: string | null) => value ? new Date(value).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const shortId = (id: string) => String(id).slice(0, 8).toUpperCase();
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const units = (o: Order) => (o.items || []).reduce((s, i) => s + (Number(i.quantity) || 0), 0);

/* ── Estado de cuenta: periodo y movimientos ── */
type Period = 'all' | 'month' | 'prev' | '90d';
const PERIODS: Record<Period, string> = { all: 'Todo', month: 'Este mes', prev: 'Mes anterior', '90d': 'Últimos 90 días' };
function periodRange(p: Period): { from: number; to: number; label: string } {
  const now = new Date();
  if (p === 'month') { const f = new Date(now.getFullYear(), now.getMonth(), 1); return { from: f.getTime(), to: Infinity, label: f.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }) }; }
  if (p === 'prev') { const f = new Date(now.getFullYear(), now.getMonth() - 1, 1); const t = new Date(now.getFullYear(), now.getMonth(), 1); return { from: f.getTime(), to: t.getTime(), label: f.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }) }; }
  if (p === '90d') return { from: now.getTime() - 90 * 86_400_000, to: Infinity, label: 'últimos 90 días' };
  return { from: -Infinity, to: Infinity, label: 'todo el historial' };
}

interface Movement {
  key: string; at: string; kind: 'sale' | 'payment' | 'cancelled';
  concept: string; detail: string; order?: string; sale: number; charge: number; credit: number; balance: number;
}

/** Comisiones (cargo) por venta pagada y pagos (abono) agrupados por fecha de pago. Saldo corrido. */
function buildStatement(orders: Order[], p: Period) {
  const { from, to, label } = periodRange(p);
  const raw: Omit<Movement, 'balance'>[] = [];
  orders.forEach(o => {
    const at = o.created_at || '';
    if (PAID.includes(o.status || '') && (o.commission_status === 'pending' || o.commission_status === 'paid')) {
      raw.push({
        key: `s-${o.id}`, at, kind: 'sale', concept: 'Comisión por venta', order: shortId(o.id),
        detail: `${o.customer_name || 'Cliente'} · ${(o.items || []).map(i => `${i.quantity}× ${i.product?.name ?? 'Producto'}`).join(', ')}`,
        sale: Number(o.total || 0), charge: Number(o.commission_amount || 0), credit: 0,
      });
    } else if (o.status === 'cancelled' || o.commission_status === 'cancelled') {
      raw.push({ key: `c-${o.id}`, at, kind: 'cancelled', concept: 'Venta cancelada (sin comisión)', order: shortId(o.id), detail: o.customer_name || 'Cliente', sale: Number(o.total || 0), charge: 0, credit: 0 });
    }
  });
  // Pagos: cada "Registrar pago" marca varios pedidos con la misma fecha
  const pays = new Map<string, { at: string; amount: number; n: number }>();
  orders.filter(o => o.commission_status === 'paid' && o.commission_paid_at).forEach(o => {
    const k = String(o.commission_paid_at);
    const cur = pays.get(k) || { at: k, amount: 0, n: 0 };
    cur.amount += Number(o.commission_amount || 0); cur.n += 1; pays.set(k, cur);
  });
  pays.forEach((v, k) => raw.push({ key: `p-${k}`, at: v.at, kind: 'payment', concept: 'Pago de comisión', detail: `${v.n} venta${v.n === 1 ? '' : 's'} · transferencia`, sale: 0, charge: 0, credit: v.amount }));

  raw.sort((a, b) => a.at.localeCompare(b.at) || (a.kind === 'payment' ? 1 : -1));
  let balance = 0; let opening = 0;
  const rows: Movement[] = [];
  raw.forEach(m => {
    balance += m.charge - m.credit;
    const t = new Date(m.at).getTime();
    if (t < from) { opening = balance; return; }
    if (t >= to) return;
    rows.push({ ...m, balance });
  });
  const inRows = (k: Movement['kind']) => rows.filter(r => r.kind === k);
  return {
    label, opening, rows,
    generated: inRows('sale').reduce((s, r) => s + r.charge, 0),
    paid: inRows('payment').reduce((s, r) => s + r.credit, 0),
    sales: inRows('sale').length,
    sold: inRows('sale').reduce((s, r) => s + r.sale, 0),
    closing: rows.length ? rows[rows.length - 1].balance : opening,
  };
}

/** Estado de cuenta imprimible (o "Guardar como PDF") en una ventana nueva. */
function printStatement(p: PromoterSummary, st: ReturnType<typeof buildStatement>) {
  const w = window.open('', '_blank', 'width=900,height=1000');
  if (!w) { window.alert('El navegador bloqueó la ventana. Permite ventanas emergentes para este sitio.'); return; }
  const row = (m: Movement) => `<tr class="${m.kind}"><td>${esc(date(m.at))}</td><td><b>${esc(m.concept)}</b><small>${esc(m.order ? `#${m.order} · ` : '')}${esc(m.detail)}</small></td><td class="n">${m.sale ? esc(money(m.sale)) : ''}</td><td class="n">${m.charge ? esc(money(m.charge)) : ''}</td><td class="n">${m.credit ? '−' + esc(money(m.credit)) : ''}</td><td class="n"><b>${esc(money(m.balance))}</b></td></tr>`;
  w.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Estado de cuenta · ${esc(p.full_name)}</title>
<style>
  @page { size: letter; margin: 14mm; }
  * { box-sizing: border-box; } body { margin: 0; font: 12px/1.45 Arial, Helvetica, sans-serif; color: #111; background: #eee; }
  .sheet { max-width: 820px; margin: 16px auto; background: #fff; padding: 28px 32px; border-radius: 6px; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #12261f; padding-bottom: 10px; }
  .brand { font-size: 22px; font-weight: 800; letter-spacing: 5px; color: #12261f; } .brand small { display: block; font-size: 10px; letter-spacing: 2px; color: #666; font-weight: 600; }
  h1 { margin: 0; font-size: 16px; text-align: right; } h1 small { display: block; font-size: 11px; color: #666; font-weight: 400; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin: 16px 0; }
  .k { font-size: 9px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase; color: #777; margin-bottom: 3px; }
  .box { border: 1px solid #ddd; border-radius: 6px; padding: 10px 12px; } .mono { font-family: ui-monospace, Menlo, monospace; letter-spacing: 1px; }
  .sum { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; } .sum div { border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; }
  .sum b { display: block; font-size: 15px; } .sum .hi { background: #12261f; color: #fff; border-color: #12261f; } .sum .hi .k { color: #b9c9bd; }
  table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 9px; letter-spacing: 1.2px; text-transform: uppercase; color: #666; border-bottom: 2px solid #12261f; padding: 6px 6px; }
  td { padding: 6px; border-bottom: 1px solid #eee; vertical-align: top; } td small { display: block; color: #777; font-size: 10.5px; } .n { text-align: right; white-space: nowrap; }
  tr.payment td { background: #f3f7f2; } tr.cancelled td { color: #999; } tr.open td { font-style: italic; color: #555; }
  footer { margin-top: 18px; font-size: 10px; color: #777; border-top: 1px solid #ddd; padding-top: 8px; }
  .actions { max-width: 820px; margin: 0 auto 20px; display: flex; gap: 8px; } .actions button { flex: 1; padding: 10px; font-weight: 700; border: 0; border-radius: 8px; cursor: pointer; background: #12261f; color: #fff; }
  @media print { body { background: #fff; } .sheet { margin: 0; padding: 0; } .actions { display: none; } }
</style></head><body>
<div class="sheet">
  <header><div class="brand">DIVINA<small>PROGRAMA DE PROMOCIÓN</small></div><h1>Estado de cuenta<small>${esc(st.label)} · emitido ${esc(date(new Date().toISOString()))}</small></h1></header>
  <div class="cols">
    <div class="box"><div class="k">Promotor/a</div><b>${esc(p.full_name)}</b><br>${esc(p.email)}${p.phone ? ' · ' + esc(p.phone) : ''}<br>Código <b class="mono">${esc(p.code)}</b> · comisión ${Math.round(Number(p.commission_rate || 0.12) * 100)}%</div>
    <div class="box"><div class="k">Cuenta para depósito</div>${p.clabe ? `<b>${esc(p.bank_name || '')}</b> · ${esc(p.account_holder || '')}<br>CLABE <span class="mono">${esc(clabePretty(p.clabe))}</span>` : '<em>Sin cuenta registrada</em>'}</div>
  </div>
  <div class="sum">
    <div><div class="k">Saldo anterior</div><b>${esc(money(st.opening))}</b></div>
    <div><div class="k">Comisiones (${st.sales} ventas)</div><b>${esc(money(st.generated))}</b></div>
    <div><div class="k">Pagado</div><b>−${esc(money(st.paid))}</b></div>
    <div class="hi"><div class="k">Saldo por pagar</div><b>${esc(money(st.closing))}</b></div>
  </div>
  <table><thead><tr><th>Fecha</th><th>Concepto</th><th class="n">Venta</th><th class="n">Comisión</th><th class="n">Pago</th><th class="n">Saldo</th></tr></thead><tbody>
    ${st.opening ? `<tr class="open"><td></td><td>Saldo anterior</td><td></td><td></td><td></td><td class="n"><b>${esc(money(st.opening))}</b></td></tr>` : ''}
    ${st.rows.map(row).join('') || '<tr><td colspan="6" style="text-align:center;color:#999;padding:18px">Sin movimientos en este periodo</td></tr>'}
  </tbody></table>
  <footer>La comisión se calcula sobre el total pagado de cada venta atribuida a tu código o liga. Pedidos cancelados, rechazados o reembolsados no generan comisión. Divina Store MX · divinastore.com.mx</footer>
</div>
<div class="actions"><button onclick="window.print()">Imprimir / Guardar PDF</button><button onclick="window.close()" style="background:#777">Cerrar</button></div>
</body></html>`);
  w.document.close();
}

function downloadCsv(name: string, rows: string[][]) {
  const csv = '﻿' + rows.map(row => row.map(value => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = href; a.download = name; a.click(); URL.revokeObjectURL(href);
}

/* ───────────────────────────────────────────────────────────────── */

export const AdminPromoters: React.FC = () => {
  const [promoters, setPromoters] = useState<Promoter[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [statementFor, setStatementFor] = useState<string | null>(null);
  const [deleteFor, setDeleteFor] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const load = async () => {
    setLoading(true);
    setError('');
    const [promotersResult, ordersResult] = await Promise.all([
      supabase.from('promoters').select('*').order('created_at', { ascending: false }),
      supabase.from('orders').select('*').not('promoter_id', 'is', null).order('created_at', { ascending: false }),
    ]);
    if (promotersResult.error) setError('No se pudo leer el programa. Verifica que la migración de promotores esté aplicada.');
    setPromoters((promotersResult.data || []) as Promoter[]);
    setOrders((ordersResult.data || []) as Order[]);
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const all = useMemo<PromoterSummary[]>(() => promoters.map(promoter => {
    const mine = orders.filter(order => order.promoter_id === promoter.id);
    const paidOrders = mine.filter(order => PAID.includes(order.status || ''));
    return {
      ...promoter,
      orders: mine,
      salesCount: paidOrders.length,
      unitsCount: paidOrders.reduce((sum, order) => sum + units(order), 0),
      salesTotal: paidOrders.reduce((sum, order) => sum + Number(order.total || 0), 0),
      pendingCommission: paidOrders.filter(order => order.commission_status === 'pending').reduce((sum, order) => sum + Number(order.commission_amount || 0), 0),
      paidCommission: paidOrders.filter(order => order.commission_status === 'paid').reduce((sum, order) => sum + Number(order.commission_amount || 0), 0),
    };
  }), [promoters, orders]);

  const summaries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return !query ? all : all.filter(p => [p.full_name, p.email, p.code, p.phone || '', p.clabe || ''].some(v => v.toLowerCase().includes(query)));
  }, [all, search]);

  const totals = useMemo(() => summaries.reduce((acc, promoter) => ({
    sales: acc.sales + promoter.salesCount,
    amount: acc.amount + promoter.salesTotal,
    pending: acc.pending + promoter.pendingCommission,
  }), { sales: 0, amount: 0, pending: 0 }), [summaries]);

  const toggleStatus = async (promoter: Promoter) => {
    setWorking(promoter.id);
    const nextStatus = promoter.status === 'active' ? 'paused' : 'active';
    const { error: updateError } = await supabase.from('promoters').update({ status: nextStatus, updated_at: new Date().toISOString() }).eq('id', promoter.id);
    if (updateError) notify('err', 'No se pudo cambiar el estado.');
    else setPromoters(current => current.map(item => item.id === promoter.id ? { ...item, status: nextStatus } : item));
    setWorking(null);
  };

  /** Marca como pagadas todas las comisiones pendientes del promotor (misma fecha = un pago en el estado de cuenta). */
  const markPaid = async (promoter: PromoterSummary): Promise<boolean> => {
    const pendingIds = promoter.orders.filter(order => PAID.includes(order.status || '') && order.commission_status === 'pending').map(order => order.id);
    if (!pendingIds.length) return false;
    setWorking(promoter.id);
    const paidAt = new Date().toISOString();
    const { error: updateError } = await supabase.from('orders').update({ commission_status: 'paid', commission_paid_at: paidAt }).in('id', pendingIds);
    setWorking(null);
    if (updateError) { notify('err', `No se pudo registrar el pago: ${updateError.message}`); return false; }
    setOrders(current => current.map(order => pendingIds.includes(order.id) ? { ...order, commission_status: 'paid', commission_paid_at: paidAt } : order));
    notify('ok', `Pago de ${money(promoter.pendingCommission)} registrado a ${promoter.full_name}.`);
    return true;
  };

  const saveBank = async (promoter: Promoter, bank: { bank_name: string; account_holder: string; clabe: string }): Promise<string | null> => {
    const patch = { ...bank, bank_updated_at: new Date().toISOString(), updated_at: new Date().toISOString() };
    const { error: e } = await supabase.from('promoters').update(patch).eq('id', promoter.id);
    if (e) return /column|schema cache|PGRST204|permission/i.test(e.message) ? 'Falta aplicar la migración de cuenta bancaria (20261203120000_promoters_bank_delete.sql).' : e.message;
    setPromoters(current => current.map(item => item.id === promoter.id ? { ...item, ...patch } : item));
    notify('ok', 'Cuenta bancaria guardada.');
    return null;
  };

  const doDelete = async (promoter: PromoterSummary) => {
    setWorking(promoter.id);
    const { data, error: e } = await supabase.from('promoters').delete().eq('id', promoter.id).select('id');
    setWorking(null);
    if (e || !data?.length) {
      notify('err', e ? `No se pudo borrar: ${e.message}` : 'No se pudo borrar: falta aplicar la migración que da permiso de borrar (20261203120000_promoters_bank_delete.sql).');
      return;
    }
    setPromoters(current => current.filter(item => item.id !== promoter.id));
    setOrders(current => current.map(order => order.promoter_id === promoter.id ? { ...order, promoter_id: undefined } : order));
    setDeleteFor(null);
    if (statementFor === promoter.id) setStatementFor(null);
    notify('ok', `${promoter.full_name} se borró del programa. Sus ventas conservan el código.`);
  };

  const exportCsv = () => {
    const rows = [['Nombre', 'Correo', 'Teléfono', 'Código', 'Estado', 'Banco', 'Titular', 'CLABE', 'Ventas', 'Unidades', 'Total vendido', 'Comisión pendiente', 'Comisión pagada']];
    summaries.forEach(p => rows.push([p.full_name, p.email, p.phone || '', p.code, p.status, p.bank_name || '', p.account_holder || '', p.clabe || '', String(p.salesCount), String(p.unitsCount), p.salesTotal.toFixed(2), p.pendingCommission.toFixed(2), p.paidCommission.toFixed(2)]));
    downloadCsv(`promotores-divina-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const current = all.find(p => p.id === statementFor) || null;
  const toDelete = all.find(p => p.id === deleteFor) || null;

  return (
    <div className="promoters-admin">
      <div className="promoters-admin__header">
        <div><span className="promoters-admin__kicker">PROGRAMA DE PROMOCIÓN</span><h1>Promotores y comisiones</h1><p>Consulta quién vendió, cuánto generó, su estado de cuenta y qué comisión falta pagar.</p></div>
        <button className="btn btn-outline" onClick={exportCsv} disabled={!summaries.length}>Exportar CSV</button>
      </div>

      <div className="promoters-admin__stats">
        <article><span>Promotores</span><strong>{promoters.length}</strong></article>
        <article><span>Ventas atribuidas</span><strong>{totals.sales}</strong></article>
        <article><span>Total vendido</span><strong>{money(totals.amount)}</strong></article>
        <article className="is-lime"><span>Por pagar</span><strong>{money(totals.pending)}</strong></article>
      </div>

      <div className="promoters-admin__toolbar">
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar por nombre, correo, código, teléfono o CLABE" aria-label="Buscar promotor" />
        <button onClick={() => void load()} disabled={loading}><RefreshCw size={14} className={loading ? 'prm-spin' : ''} aria-hidden="true" /> Actualizar</button>
      </div>
      {error && <div className="promoters-admin__error">{error}</div>}
      {loading ? <div className="promoters-admin__empty">Cargando promotores…</div> : summaries.length === 0 ? <div className="promoters-admin__empty">{promoters.length ? 'Ningún promotor coincide con la búsqueda.' : 'Todavía no hay promotores registrados.'}</div> : (
        <div className="promoters-admin__list">
          {summaries.map(promoter => (
            <article className="promoter-row" key={promoter.id}>
              <div className="promoter-row__main">
                <button className="promoter-row__identity" onClick={() => setStatementFor(promoter.id)} title="Abrir estado de cuenta">
                  <span className="promoter-avatar">{promoter.full_name.slice(0, 1).toUpperCase()}</span>
                  <span>
                    <strong>{promoter.full_name}</strong>
                    <small>{promoter.email} · {promoter.code}</small>
                    <small className={promoter.clabe ? 'prm-bank-ok' : 'prm-bank-missing'}>
                      <Landmark size={11} aria-hidden="true" /> {promoter.clabe ? `${promoter.bank_name || 'Banco'} ${clabeMasked(promoter.clabe)}` : 'Sin cuenta bancaria'}
                    </small>
                  </span>
                </button>
                <div className="promoter-row__metric"><span>Ventas</span><strong>{promoter.salesCount} <small>({promoter.unitsCount} productos)</small></strong></div>
                <div className="promoter-row__metric"><span>Vendido</span><strong>{money(promoter.salesTotal)}</strong></div>
                <div className="promoter-row__metric promoter-row__metric--lime"><span>Por pagar</span><strong>{money(promoter.pendingCommission)}</strong></div>
                <div className="promoter-row__actions">
                  <button className={promoter.status === 'active' ? 'status-active' : 'status-paused'} onClick={() => void toggleStatus(promoter)} disabled={working === promoter.id} title="Pausado: su código deja de sumar ventas nuevas">{promoter.status === 'active' ? 'Activo' : 'Pausado'}</button>
                  <button className="prm-statement-btn" onClick={() => setStatementFor(promoter.id)}><FileText size={13} aria-hidden="true" /> Estado de cuenta</button>
                  <button className="prm-icon prm-icon--danger" onClick={() => setDeleteFor(promoter.id)} title="Borrar promotor" aria-label={`Borrar a ${promoter.full_name}`}><Trash2 size={15} /></button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {current && (
        <StatementModal
          promoter={current}
          busy={working === current.id}
          onClose={() => setStatementFor(null)}
          onPay={() => markPaid(current)}
          onSaveBank={(b) => saveBank(current, b)}
          onDelete={() => setDeleteFor(current.id)}
          onCopy={(ok) => notify(ok ? 'ok' : 'err', ok ? 'Copiado.' : 'No se pudo copiar.')}
        />
      )}
      {toDelete && (
        <DeletePromoterModal promoter={toDelete} busy={working === toDelete.id} onCancel={() => setDeleteFor(null)} onConfirm={() => void doDelete(toDelete)} />
      )}
      {toast && <div className={`prm-toast is-${toast.kind}`} role="status">{toast.text}</div>}
    </div>
  );
};

/* ── Hook: cerrar con Escape ── */
function useEscape(onEscape: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onEscape(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onEscape, active]);
}

/* ── Modal: estado de cuenta ── */
const StatementModal: React.FC<{
  promoter: PromoterSummary; busy: boolean;
  onClose: () => void; onPay: () => Promise<boolean>; onDelete: () => void; onCopy: (ok: boolean) => void;
  onSaveBank: (b: { bank_name: string; account_holder: string; clabe: string }) => Promise<string | null>;
}> = ({ promoter: p, busy, onClose, onPay, onDelete, onCopy, onSaveBank }) => {
  const [period, setPeriod] = useState<Period>('all');
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  const st = useMemo(() => buildStatement(p.orders, period), [p.orders, period]);
  const link = `${SITE}/?ref=${encodeURIComponent(p.code)}`;
  const pendingCount = p.orders.filter(o => PAID.includes(o.status || '') && o.commission_status === 'pending').length;

  useEffect(() => { closeRef.current?.focus(); }, []);
  useEscape(useCallback(() => { if (!busy) onClose(); }, [busy, onClose]));

  const copy = async (key: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); window.setTimeout(() => setCopied(''), 1500); } catch { onCopy(false); }
  };
  const exportStatement = () => downloadCsv(`estado-cuenta-${p.code}-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Fecha', 'Concepto', 'Pedido', 'Detalle', 'Venta', 'Comisión', 'Pago', 'Saldo'],
    ...(st.opening ? [['', 'Saldo anterior', '', '', '', '', '', st.opening.toFixed(2)]] : []),
    ...st.rows.map(m => [date(m.at), m.concept, m.order || '', m.detail, m.sale ? m.sale.toFixed(2) : '', m.charge ? m.charge.toFixed(2) : '', m.credit ? m.credit.toFixed(2) : '', m.balance.toFixed(2)]),
  ]);

  return (
    <div className="prm-modal" role="dialog" aria-modal="true" aria-labelledby="prm-st-title" onClick={() => !busy && onClose()}>
      <div className="prm-panel prm-statement" onClick={e => e.stopPropagation()}>
        <header className="prm-statement__head">
          <div className="prm-statement__who">
            <span className="promoter-avatar">{p.full_name.slice(0, 1).toUpperCase()}</span>
            <div>
              <span className="prm-eyebrow">ESTADO DE CUENTA</span>
              <h2 id="prm-st-title">{p.full_name}</h2>
              <p>{p.code} · {Math.round(Number(p.commission_rate || 0.12) * 100)}% · <span className={p.status === 'active' ? 'prm-chip is-ok' : 'prm-chip is-warn'}>{p.status === 'active' ? 'Activo' : 'Pausado'}</span></p>
            </div>
          </div>
          <div className="prm-inline">
            <label className="prm-select">
              <span className="prm-sr">Periodo</span>
              <select value={period} onChange={e => setPeriod(e.target.value as Period)} aria-label="Periodo del estado de cuenta">
                {(Object.keys(PERIODS) as Period[]).map(k => <option key={k} value={k}>{PERIODS[k]}</option>)}
              </select>
            </label>
            <button type="button" className="prm-btn" onClick={() => printStatement(p, st)} title="Imprimir o guardar como PDF"><Printer size={13} aria-hidden="true" /> PDF</button>
            <button type="button" className="prm-btn" onClick={exportStatement}><Download size={13} aria-hidden="true" /> CSV</button>
            <button ref={closeRef} type="button" className="prm-icon" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={16} /></button>
          </div>
        </header>

        <div className="prm-statement__body">
          <div className="prm-cards">
            <div><span>Saldo anterior</span><strong>{money(st.opening)}</strong></div>
            <div><span>Comisiones</span><strong>{money(st.generated)}</strong><small>{st.sales} venta{st.sales === 1 ? '' : 's'} · {money(st.sold)} vendido</small></div>
            <div><span>Pagado</span><strong>−{money(st.paid)}</strong><small>Histórico: {money(p.paidCommission)}</small></div>
            <div className="is-lime"><span>Saldo por pagar</span><strong>{money(period === 'all' ? p.pendingCommission : st.closing)}</strong><small>{pendingCount} venta{pendingCount === 1 ? '' : 's'} pendiente{pendingCount === 1 ? '' : 's'}</small></div>
          </div>

          <div className="prm-grid">
            <section className="prm-box">
              <h3>Datos</h3>
              <dl>
                <dt>Correo</dt><dd><a href={`mailto:${p.email}`}>{p.email}</a></dd>
                <dt>Teléfono</dt><dd>{p.phone || '—'}</dd>
                <dt>Red social</dt><dd>{p.social_handle || '—'}</dd>
                <dt>Inscrito</dt><dd>{date(p.created_at)}</dd>
                <dt>Liga</dt>
                <dd className="prm-copyline"><span>{link}</span><button type="button" className="prm-icon prm-icon--sm" onClick={() => void copy('link', link)} aria-label="Copiar liga">{copied === 'link' ? <Check size={13} /> : <Link2 size={13} />}</button></dd>
              </dl>
            </section>

            <section className={`prm-box prm-bankbox ${p.clabe ? '' : 'is-missing'}`}>
              <div className="prm-box__head">
                <h3><Landmark size={13} aria-hidden="true" /> Cuenta para depósito</h3>
                {!editing && <button type="button" className="prm-link" onClick={() => setEditing(true)}><Pencil size={12} aria-hidden="true" /> {p.clabe ? 'Editar' : 'Capturar'}</button>}
              </div>
              {editing ? (
                <BankForm promoter={p} onCancel={() => setEditing(false)} onSave={async (b) => { const e = await onSaveBank(b); if (!e) setEditing(false); return e; }} />
              ) : p.clabe ? (
                <dl>
                  <dt>Banco</dt><dd>{p.bank_name || '—'}</dd>
                  <dt>Titular</dt><dd>{p.account_holder || '—'}</dd>
                  <dt>CLABE</dt>
                  <dd className="prm-copyline">
                    <span className="prm-mono">{clabePretty(p.clabe)}</span>
                    <button type="button" className="prm-icon prm-icon--sm" onClick={() => void copy('clabe', clabeDigits(p.clabe!))} aria-label="Copiar CLABE">{copied === 'clabe' ? <Check size={13} /> : <Copy size={13} />}</button>
                  </dd>
                  {!clabeValid(p.clabe) && <><dt /><dd className="prm-warn">El dígito verificador no cuadra: confírmala antes de transferir.</dd></>}
                </dl>
              ) : (
                <p className="prm-muted">No registró cuenta (se inscribió antes de pedirla). Pídesela y captúrala aquí.</p>
              )}
            </section>
          </div>

          {/* Registrar pago */}
          {p.pendingCommission > 0 && (
            <section className={`prm-pay ${paying ? 'is-confirm' : ''}`}>
              {!paying ? (
                <>
                  <Wallet size={16} aria-hidden="true" />
                  <div><strong>{money(p.pendingCommission)} por pagar</strong><span>{pendingCount} venta{pendingCount === 1 ? '' : 's'} con comisión pendiente</span></div>
                  <button type="button" className="prm-btn prm-btn--lime" onClick={() => setPaying(true)} disabled={busy}>Registrar pago</button>
                </>
              ) : (
                <>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <div>
                    <strong>¿Ya transferiste {money(p.pendingCommission)}?</strong>
                    <span>{p.clabe ? <>A {p.account_holder || p.full_name} · {p.bank_name} · CLABE <b className="prm-mono">{clabePretty(p.clabe)}</b></> : 'Sin cuenta registrada: confirma por otro medio.'}</span>
                  </div>
                  <button type="button" className="prm-btn" onClick={() => setPaying(false)} disabled={busy}>No</button>
                  <button type="button" className="prm-btn prm-btn--lime" disabled={busy} onClick={async () => { if (await onPay()) setPaying(false); }}>{busy ? 'Guardando…' : 'Sí, ya pagué'}</button>
                </>
              )}
            </section>
          )}

          <section className="prm-box prm-moves">
            <h3>Movimientos · {st.label}</h3>
            <div className="prm-table-wrap">
              <table className="prm-table">
                <thead><tr><th>Fecha</th><th>Concepto</th><th className="n">Venta</th><th className="n">Comisión</th><th className="n">Pago</th><th className="n">Saldo</th></tr></thead>
                <tbody>
                  {st.opening !== 0 && <tr className="is-open"><td /><td>Saldo anterior</td><td /><td /><td /><td className="n"><b>{money(st.opening)}</b></td></tr>}
                  {st.rows.length === 0 && <tr><td colSpan={6} className="prm-empty">Sin movimientos en este periodo.</td></tr>}
                  {st.rows.map(m => (
                    <tr key={m.key} className={`is-${m.kind}`}>
                      <td className="prm-nowrap">{date(m.at)}</td>
                      <td><strong>{m.concept}{m.order ? <span className="prm-mono"> #{m.order}</span> : null}</strong><small>{m.detail}</small></td>
                      <td className="n">{m.sale ? money(m.sale) : ''}</td>
                      <td className="n is-plus">{m.charge ? `+${money(m.charge)}` : m.kind === 'cancelled' ? '$0.00' : ''}</td>
                      <td className="n is-minus">{m.credit ? `−${money(m.credit)}` : ''}</td>
                      <td className="n"><b>{money(m.balance)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <footer className="prm-statement__foot">
          <button type="button" className="prm-link prm-link--danger" onClick={onDelete}><Trash2 size={12} aria-hidden="true" /> Borrar promotor</button>
          <span className="prm-muted">Comisión sobre el total pagado de cada venta; canceladas no generan comisión.</span>
        </footer>
      </div>
    </div>
  );
};

/* ── Formulario: cuenta bancaria (admin) ── */
const BankForm: React.FC<{ promoter: Promoter; onCancel: () => void; onSave: (b: { bank_name: string; account_holder: string; clabe: string }) => Promise<string | null> }> = ({ promoter, onCancel, onSave }) => {
  const [clabe, setClabe] = useState(clabeDigits(promoter.clabe || ''));
  const [bank, setBank] = useState(promoter.bank_name || bankFromClabe(promoter.clabe || ''));
  const [holder, setHolder] = useState(promoter.account_holder || promoter.full_name);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const ok = clabeValid(clabe);
  return (
    <form className="prm-bankform" onSubmit={async e => {
      e.preventDefault();
      if (!ok) return setErr('CLABE no válida: revisa los 18 dígitos.');
      if (holder.trim().length < 3) return setErr('Escribe el titular.');
      if (bank.trim().length < 2) return setErr('Escribe el banco.');
      setSaving(true); setErr('');
      const e2 = await onSave({ clabe, bank_name: bank.trim(), account_holder: holder.trim() });
      setSaving(false);
      if (e2) setErr(e2);
    }} noValidate>
      <label>CLABE (18 dígitos)
        <input value={clabePretty(clabe)} inputMode="numeric" autoComplete="off" maxLength={22} aria-invalid={clabe.length > 0 && !ok}
          onChange={e => { const d = clabeDigits(e.target.value); setClabe(d); const g = bankFromClabe(d); if (g) setBank(g); }} className="prm-mono" autoFocus />
        <small className={ok ? 'is-ok' : clabe.length === 18 ? 'is-bad' : ''}>{ok ? '✓ CLABE válida' : clabe.length === 18 ? 'El dígito verificador no cuadra' : `${clabe.length}/18 dígitos`}</small>
      </label>
      <div className="prm-two">
        <label>Banco<input value={bank} onChange={e => setBank(e.target.value)} maxLength={60} /></label>
        <label>Titular<input value={holder} onChange={e => setHolder(e.target.value)} maxLength={120} /></label>
      </div>
      {err && <p className="prm-error" role="alert">{err}</p>}
      <div className="prm-inline prm-inline--end">
        <button type="button" className="prm-btn" onClick={onCancel} disabled={saving}>Cancelar</button>
        <button type="submit" className="prm-btn prm-btn--lime" disabled={saving || !ok}>{saving ? 'Guardando…' : 'Guardar cuenta'}</button>
      </div>
    </form>
  );
};

/* ── Modal: borrar promotor (doble confirmación) ── */
const DeletePromoterModal: React.FC<{ promoter: PromoterSummary; busy: boolean; onCancel: () => void; onConfirm: () => void }> = ({ promoter: p, busy, onCancel, onConfirm }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [word, setWord] = useState('');
  const firstRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ok = word.trim().toUpperCase() === 'BORRAR';
  useEffect(() => { if (step === 1) firstRef.current?.focus(); else inputRef.current?.focus(); }, [step]);
  useEscape(useCallback(() => { if (!busy) onCancel(); }, [busy, onCancel]));

  return (
    <div className="prm-modal prm-modal--top" role="alertdialog" aria-modal="true" aria-labelledby="prm-del-title" onClick={() => !busy && onCancel()}>
      <div className="prm-panel prm-del" onClick={e => e.stopPropagation()}>
        <header className="prm-del__head">
          <h2 id="prm-del-title"><Trash2 size={16} aria-hidden="true" /> Borrar a {p.full_name}</h2>
          <span className="prm-steps" aria-label={`Paso ${step} de 2`}><i className="is-on" /><i className={step === 2 ? 'is-on' : ''} /></span>
        </header>
        <div className="prm-del__card">
          <span className="promoter-avatar">{p.full_name.slice(0, 1).toUpperCase()}</span>
          <div><strong>{p.full_name}</strong><small>{p.email} · {p.code}</small></div>
          <div className="prm-del__nums"><span>{p.salesCount} ventas</span><b>{money(p.pendingCommission)} por pagar</b></div>
        </div>
        {step === 1 ? (
          <>
            <ul className="prm-del__list">
              <li>Su código y liga dejan de funcionar: las ventas nuevas ya no se le atribuyen.</li>
              <li>Se borran sus datos y su cuenta bancaria. No se puede deshacer.</li>
              <li>Sus ventas pasadas se quedan en Pedidos con el código, pero ya no aparecen en esta pantalla ni en su estado de cuenta.</li>
            </ul>
            {p.pendingCommission > 0 && (
              <p className="prm-error"><AlertTriangle size={13} aria-hidden="true" /><span>Tiene <b>{money(p.pendingCommission)}</b> de comisión por pagar. Págala (o descarga su estado de cuenta) antes de borrarlo.</span></p>
            )}
            <p className="prm-muted">Si solo quieres que deje de sumar ventas, mejor ponlo en <b>Pausado</b>.</p>
            <footer className="prm-inline prm-inline--end">
              <button ref={firstRef} type="button" className="prm-btn" onClick={onCancel}>Cancelar</button>
              <button type="button" className="prm-btn prm-btn--danger" onClick={() => setStep(2)}>Sí, quiero borrarlo</button>
            </footer>
          </>
        ) : (
          <form onSubmit={e => { e.preventDefault(); if (ok && !busy) onConfirm(); }} className="prm-del__confirm">
            <label><span>Confirmación final: escribe <b className="prm-danger-word">BORRAR</b></span>
              <input ref={inputRef} value={word} onChange={e => setWord(e.target.value)} placeholder="BORRAR" autoComplete="off" spellCheck={false} aria-invalid={word.length > 0 && !ok} />
            </label>
            <footer className="prm-inline">
              <button type="button" className="prm-link" onClick={() => { setStep(1); setWord(''); }} disabled={busy}>Atrás</button>
              <span className="prm-spacer" />
              <button type="button" className="prm-btn" onClick={onCancel} disabled={busy}>Cancelar</button>
              <button type="submit" className="prm-btn prm-btn--danger-solid" disabled={!ok || busy}>{busy ? 'Borrando…' : <><Trash2 size={13} aria-hidden="true" /> Borrar para siempre</>}</button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
};
