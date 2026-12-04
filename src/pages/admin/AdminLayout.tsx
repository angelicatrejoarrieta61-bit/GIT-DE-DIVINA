/**
 * AdminLayout.tsx — Armazón del panel de administración (v1.3)
 * Menú por grupos plegables, secciones reales (colección o página),
 * guardado contextual y menú móvil.
 * Tu tienda (3-dic-2026): subgrupos Sitio · Colecciones · Páginas; el orden de Inicio se edita en su panel
 * (AdminConfig); "Añadir" abre un globo pequeño junto al botón y crea una colección con el formato de Cremas Faciales.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, ClipboardList, HeartHandshake, Package, Search, Mail, Megaphone, PenLine,
  Settings, Home, LayoutTemplate, FileText, Users, ChevronDown, Plus, ExternalLink, LogOut, Save, Menu, X,
  Trash2, Check, Info, Phone, ShoppingCart, TicketPercent, Bot, Lightbulb, Layers, type LucideIcon,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import './AdminLayout.css';

// ─── Tipos y constantes ───────────────────────────────────────
export type SectionType = 'collection' | 'page';
export interface CustomSection { key: string; label: string; type?: SectionType }
interface HeaderLink { label: string; path: string }
type Toast = { kind: 'ok' | 'error'; text: string } | null;

export const ADMIN_PATCH_EVENT = 'divina-admin-config-patch';
export interface AdminPatchDetail {
  configs?: Record<string, string>;
  removeKeys?: string[];
  headerLinks?: HeaderLink[];
  customSections?: CustomSection[];
  reloadCollections?: boolean;
}

const ADMIN_VERSION = 'v1.3';
const NAV_STATE_KEY = 'divina_admin_nav_groups';
/** Colecciones fijas (mismo formato de página que Cremas Faciales) y páginas fijas. */
const BUILT_IN_COLLECTIONS: Array<{ key: string; label: string }> = [
  { key: 'cremas-faciales', label: 'Cremas Faciales' },
  { key: 'limpiadores', label: 'Limpiadores' },
  { key: 'fotoprotectores', label: 'Fotoprotectores' },
  { key: 'grooming', label: 'Grooming' },
  { key: 'catalogo', label: 'Catálogo completo' },
];
const BUILT_IN_PAGES: Array<{ key: string; label: string; icon: LucideIcon }> = [
  { key: 'quienes-somos', label: 'Quiénes somos', icon: Info },
  { key: 'contacto', label: 'Contacto', icon: Phone },
];
const BUILT_IN_SECTIONS = [...BUILT_IN_COLLECTIONS, ...BUILT_IN_PAGES];
const RESERVED_KEYS = new Set([
  'home', 'inicio', 'site-general', 'products-config', 'clip-payments', 'footer', 'checkout', 'blog', 'admin',
  ...BUILT_IN_SECTIONS.map((s) => s.key),
]);

/** Logo de Stripe para el menú (public/brand/stripe.svg en un cuadro morado de marca). Mismo uso que un ícono de lucide. */
const StripeNavIcon = (({ size = 15 }: { size?: number }) => (
  <span
    aria-hidden="true"
    style={{ width: size, height: size, flex: 'none', display: 'inline-grid', placeItems: 'center', borderRadius: 4, background: '#635BFF' }}
  >
    <span style={{
      width: Math.round(size * 0.62), height: Math.round(size * 0.62), background: '#fff',
      WebkitMask: 'url(/brand/stripe.svg) center / contain no-repeat', mask: 'url(/brand/stripe.svg) center / contain no-repeat',
    }} />
  </span>
)) as unknown as LucideIcon;

const slugify = (s: string) => s
  .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

const readGroups = (): Record<string, boolean> => {
  try { return JSON.parse(localStorage.getItem(NAV_STATE_KEY) || '{}') as Record<string, boolean>; } catch { return {}; }
};

const emitPatch = (detail: AdminPatchDetail) => window.dispatchEvent(new CustomEvent<AdminPatchDetail>(ADMIN_PATCH_EVENT, { detail }));

// ═══════════════════════════════════════════════════════════════
export const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(true);
  const [customSections, setCustomSections] = useState<CustomSection[]>([]);
  const [closed, setClosed] = useState<Record<string, boolean>>(readGroups);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [toast, setToast] = useState<Toast>(null);

  const query = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const currentSection = query.get('section') || '';
  const addBtnRef = React.useRef<HTMLButtonElement>(null);
  const onConfig = location.pathname === '/admin/config';

  const notify = useCallback((t: Toast) => {
    setToast(t);
    if (t) window.setTimeout(() => setToast(null), 4200);
  }, []);

  // ── Sesión ─────────────────────────────────────────────────
  useEffect(() => {
    supabase.auth.getSession()
      .then(async ({ data: { session } }) => {
        if (!session) { navigate('/admin/login'); return; }
        // Con verificación en 2 pasos activada, la sesión debe haber pasado el código (aal2)
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') navigate('/admin/login');
      })
      .catch((err) => console.error('Session check error:', err))
      .finally(() => setLoading(false));

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) navigate('/admin/login');
    });
    return () => subscription.unsubscribe();
  }, [navigate]);

  // La pantalla vieja de productos redirige a la sección única
  useEffect(() => {
    if (onConfig && currentSection === 'products-config') navigate('/admin/productos', { replace: true });
  }, [onConfig, currentSection, navigate]);

  // Cerrar el menú móvil al navegar
  useEffect(() => { setMenuOpen(false); setConfirmRemove(null); }, [location.pathname, location.search]);

  // ── Datos del menú ─────────────────────────────────────────
  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('store_config').select('key,value').in('key', ['admin_custom_sections']);
      const map = Object.fromEntries((data ?? []).map((r) => [r.key, r.value as string]));
      if (map.admin_custom_sections) {
        try {
          const parsed = JSON.parse(map.admin_custom_sections);
          if (Array.isArray(parsed)) setCustomSections(parsed.filter((x) => x?.key && x?.label));
        } catch { setCustomSections([]); }
      }
    })();
  }, []);

  // ── Secciones personalizadas ───────────────────────────────
  const persistSections = async (next: CustomSection[]) => {
    setCustomSections(next);
    const value = JSON.stringify(next);
    const { error } = await supabase.from('store_config').upsert({ key: 'admin_custom_sections', value }, { onConflict: 'key' });
    if (error) throw error;
    return value;
  };

  const readHeaderLinks = async (): Promise<HeaderLink[] | null> => {
    const { data } = await supabase.from('store_config').select('value').eq('key', 'header_links').maybeSingle();
    if (!data?.value) return null;
    try { const parsed = JSON.parse(data.value); return Array.isArray(parsed) ? parsed as HeaderLink[] : null; } catch { return null; }
  };

  const createSection = async (input: { name: string; type: SectionType; inMenu: boolean }): Promise<string | null> => {
    const name = input.name.trim().replace(/\s+/g, ' ');
    if (name.length < 2) return 'Escribe un nombre de al menos 2 letras.';

    const { data: cols, error: colErr } = await supabase.from('collections').select('id,name,slug,sort_order');
    if (colErr) return `No pude leer las colecciones: ${colErr.message}`;
    const taken = new Set<string>([
      ...RESERVED_KEYS,
      ...customSections.map((s) => s.key),
      ...(cols ?? []).flatMap((c) => [String(c.slug ?? ''), slugify(String(c.name ?? ''))]),
    ]);
    const base = slugify(name) || `seccion-${Date.now()}`;
    let key = base;
    for (let i = 2; taken.has(key); i += 1) key = `${base}-${i}`;

    const patch: AdminPatchDetail = { configs: {} };
    const path = input.type === 'collection' ? `/coleccion/${key}` : `/info/${key}`;

    if (input.type === 'collection') {
      const nextOrder = Math.max(-1, ...(cols ?? []).map((c) => Number(c.sort_order ?? 0))) + 1;
      const { error } = await supabase.from('collections').insert({ name, slug: key, description: '', sort_order: nextOrder });
      if (error) return `No se pudo crear la colección: ${error.message}`;
      patch.reloadCollections = true;
    } else {
      const rows = [{ key: `page_${key}_title`, value: name }, { key: `page_${key}_body`, value: '' }];
      const { error } = await supabase.from('store_config').upsert(rows, { onConflict: 'key' });
      if (error) return `No se pudo crear la página: ${error.message}`;
      rows.forEach((r) => { patch.configs![r.key] = r.value; });
    }

    try {
      const next = [...customSections, { key, label: name, type: input.type }];
      patch.configs!.admin_custom_sections = await persistSections(next);
      patch.customSections = next;
    } catch (e) {
      return `Se creó, pero no pude guardarla en el menú: ${(e as { message?: string }).message ?? 'error'}`;
    }

    let menuNote = '';
    if (input.inMenu) {
      const links = await readHeaderLinks();
      if (links && !links.some((l) => l.path === path)) {
        const nextLinks = [...links, { label: name.toUpperCase(), path }];
        const { error } = await supabase.from('store_config').upsert({ key: 'header_links', value: JSON.stringify(nextLinks) }, { onConflict: 'key' });
        if (error) menuNote = ' No pude agregarla al menú de la tienda; hazlo desde General del sitio.';
        else patch.headerLinks = nextLinks;
      } else if (!links) {
        menuNote = ' Agrégala al menú de la tienda desde General del sitio.';
      }
    }

    emitPatch(patch);
    setAddOpen(false);
    notify({ kind: 'ok', text: `${input.type === 'collection' ? 'Página' : 'Página de información'} "${name}" creada con el formato de Cremas Faciales.${menuNote}` });
    navigate(`/admin/config?section=${key}`);
    return null;
  };

  const removeSection = async (s: CustomSection) => {
    const type: SectionType = s.type ?? 'collection';
    const path = type === 'collection' ? `/coleccion/${s.key}` : `/info/${s.key}`;
    const patch: AdminPatchDetail = { configs: {} };
    let note = '';

    try {
      if (type === 'page') {
        const keys = [`page_${s.key}_title`, `page_${s.key}_body`];
        await supabase.from('store_config').delete().in('key', keys);
        patch.removeKeys = keys;
      } else {
        const { data: col } = await supabase.from('collections').select('id').eq('slug', s.key).maybeSingle();
        if (col?.id) {
          const { count } = await supabase.from('products').select('id', { count: 'exact', head: true }).eq('category', col.id);
          if ((count ?? 0) === 0) {
            await supabase.from('collections').delete().eq('id', col.id);
            patch.reloadCollections = true;
          } else {
            note = ` La colección conserva sus ${count} productos; reasígnalos en Productos si quieres borrarla.`;
          }
        }
      }

      const links = await readHeaderLinks();
      if (links?.some((l) => l.path === path)) {
        const nextLinks = links.filter((l) => l.path !== path);
        await supabase.from('store_config').upsert({ key: 'header_links', value: JSON.stringify(nextLinks) }, { onConflict: 'key' });
        patch.headerLinks = nextLinks;
      }

      const next = customSections.filter((x) => x.key !== s.key);
      patch.configs!.admin_custom_sections = await persistSections(next);
      patch.customSections = next;
      emitPatch(patch);
      notify({ kind: 'ok', text: `"${s.label}" eliminada.${note}` });
      if (currentSection === s.key) navigate('/admin/config?section=site-general');
    } catch (e) {
      notify({ kind: 'error', text: `No se pudo eliminar: ${(e as { message?: string }).message ?? 'error'}` });
    } finally {
      setConfirmRemove(null);
    }
  };

  // ── Acciones globales ──────────────────────────────────────
  const handleSave = () => {
    setSaveState('saving');
    window.dispatchEvent(new Event('admin-manual-save'));
    window.setTimeout(() => setSaveState('saved'), 900);
    window.setTimeout(() => setSaveState('idle'), 2600);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate('/admin/login');
  };

  const toggleGroup = (id: string) => setClosed((prev) => {
    const next = { ...prev, [id]: !prev[id] };
    try { localStorage.setItem(NAV_STATE_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
    return next;
  });

  // Scroll natural del documento dentro del admin
  useLayoutEffect(() => {
    const apply = () => {
      document.documentElement.style.overflowY = 'auto';
      document.documentElement.style.height = 'auto';
      document.body.style.overflowY = 'auto';
      document.body.style.height = 'auto';
      const root = document.getElementById('root');
      if (root) { root.style.height = 'auto'; root.style.overflow = 'visible'; }
      const main = document.querySelector<HTMLElement>('.admin-main');
      if (main) main.style.cssText = 'flex:1;min-width:0;height:auto;overflow:visible;';
    };
    apply();
    const id = window.setTimeout(apply, 100);
    return () => {
      window.clearTimeout(id);
      document.documentElement.style.overflowY = '';
      document.documentElement.style.height = '';
      document.body.style.overflowY = '';
      document.body.style.height = '';
      const root = document.getElementById('root');
      if (root) { root.style.height = ''; root.style.overflow = ''; }
    };
  }, [location.pathname]);

  if (loading) return null;

  // ── Helpers de render ──────────────────────────────────────
  const isPath = (p: string) => location.pathname === p || location.pathname.startsWith(`${p}/`);
  const isSection = (key: string) => onConfig && currentSection === key;
  const payOpen = new URLSearchParams(location.search).has('pagos'); // modal Pagos Stripe dentro de Pedidos

  const showSave = onConfig && currentSection !== 'clip-payments';

  /** Sección creada con "Añadir": enlace + borrar con confirmación en línea. */
  const renderCustom = (s: CustomSection) => (
    <div key={s.key} className="adm-custom">
      {confirmRemove === s.key ? (
        <div className="adm-confirm">
          <span>¿Eliminar "{s.label}"?</span>
          <button type="button" className="adm-confirm__yes" onClick={() => void removeSection(s)}>Sí</button>
          <button type="button" onClick={() => setConfirmRemove(null)}>No</button>
        </div>
      ) : (
        <>
          <NavItem to={`/admin/config?section=${s.key}`} icon={s.type === 'page' ? FileText : LayoutTemplate} label={s.label} active={isSection(s.key)} />
          <button type="button" className="adm-custom__del" onClick={() => setConfirmRemove(s.key)} aria-label={`Eliminar ${s.label}`} title="Eliminar sección">
            <Trash2 size={13} />
          </button>
        </>
      )}
    </div>
  );

  return (
    <div className="admin-layout">
      {/* Barra superior (solo móvil) */}
      <header className="adm-topbar">
        <button type="button" className="adm-icon-btn" onClick={() => setMenuOpen((v) => !v)} aria-expanded={menuOpen} aria-controls="adm-sidebar" aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'}>
          {menuOpen ? <X size={18} /> : <Menu size={18} />}
        </button>
        <span className="adm-brand"><b>DIVINA</b> ADMIN</span>
        <Link to="/" target="_blank" className="adm-icon-btn" aria-label="Ver sitio"><ExternalLink size={16} /></Link>
      </header>
      {menuOpen && <button type="button" className="adm-scrim" aria-label="Cerrar menú" onClick={() => setMenuOpen(false)} />}

      <aside id="adm-sidebar" className={`admin-sidebar ${menuOpen ? 'is-open' : ''}`}>
        <div className="adm-side__head">
          <span className="adm-brand"><b>DIVINA</b> ADMIN <i>{ADMIN_VERSION}</i></span>
          <Link to="/" target="_blank" className="adm-site-link" title="Abrir la tienda en otra pestaña">
            Ver sitio <ExternalLink size={12} aria-hidden="true" />
          </Link>
        </div>

        <nav className="adm-nav" aria-label="Administración">
          <NavItem to="/admin" icon={LayoutDashboard} label="Resumen" active={location.pathname === '/admin'} />

          <NavGroup id="ventas" title="Ventas" closed={!!closed.ventas} onToggle={toggleGroup}>
            <NavItem to="/admin/reportes" icon={ClipboardList} label="Pedidos" active={isPath('/admin/reportes') && !payOpen} />
            <NavItem to="/admin/reportes?pagos=stripe" icon={StripeNavIcon} label="Pagos Stripe" active={isPath('/admin/reportes') && payOpen} />
            <NavItem to="/admin/cupones" icon={TicketPercent} label="Códigos de descuento" active={isPath('/admin/cupones')} />
            <NavItem to="/admin/promotores" icon={HeartHandshake} label="Promotores y comisiones" active={isPath('/admin/promotores')} />
          </NavGroup>

          <NavGroup id="catalogo" title="Catálogo" closed={!!closed.catalogo} onToggle={toggleGroup}>
            <NavItem to="/admin/productos" icon={Package} label="Productos" active={isPath('/admin/productos') || isPath('/admin/import')} />
            <NavItem to="/admin/abastecimiento" icon={Search} label="Abastecimiento" active={isPath('/admin/abastecimiento')} />
            <NavItem to="/admin/automatizacion" icon={Bot} label="Precios automáticos" active={isPath('/admin/automatizacion')} />
            <NavItem to="/admin/oportunidades" icon={Lightbulb} label="Oportunidades y resultados" active={isPath('/admin/oportunidades')} />
          </NavGroup>

          <NavGroup id="clientes" title="Clientes y contenido" closed={!!closed.clientes} onToggle={toggleGroup}>
            <NavItem to="/admin/mensajes" icon={Mail} label="Mensajes de contacto" active={isPath('/admin/mensajes')} />
            <NavItem to="/admin/newsletter" icon={Megaphone} label="Newsletter y campañas" active={isPath('/admin/newsletter')} />
            <NavItem to="/admin/blog" icon={PenLine} label="Blog" active={isPath('/admin/blog')} />
          </NavGroup>

          <NavGroup
            id="tienda"
            title="Tu tienda"
            closed={!!closed.tienda}
            onToggle={toggleGroup}
            action={(
              <button ref={addBtnRef} type="button" className={`adm-add ${addOpen ? 'is-on' : ''}`} onClick={() => setAddOpen((v) => !v)} aria-expanded={addOpen} aria-haspopup="dialog" title="Añadir una colección nueva (mismo formato que Cremas Faciales)">
                <Plus size={12} strokeWidth={3} aria-hidden="true" /> Añadir
              </button>
            )}
          >
            <NavSub title="Sitio" />
            <NavItem to="/admin/config?section=site-general" icon={Settings} label="General del sitio" active={isSection('site-general') || (onConfig && !currentSection)} />
            <NavItem to="/admin/config?section=home&part=home-order" icon={Home} label="Inicio" active={isSection('home')} />
            <NavItem to="/admin/config?section=checkout" icon={ShoppingCart} label="Checkout (pago)" active={isSection('checkout')} />

            <NavSub title="Colecciones" count={BUILT_IN_COLLECTIONS.length + customSections.filter((s) => s.type !== 'page').length} />
            {BUILT_IN_COLLECTIONS.map((s) => (
              <React.Fragment key={s.key}><NavItem to={`/admin/config?section=${s.key}`} icon={Layers} label={s.label} active={isSection(s.key)} /></React.Fragment>
            ))}
            {customSections.filter((s) => s.type !== 'page').map((s) => renderCustom(s))}

            <NavSub title="Páginas" />
            {BUILT_IN_PAGES.map((s) => (
              <React.Fragment key={s.key}><NavItem to={`/admin/config?section=${s.key}`} icon={s.icon} label={s.label} active={isSection(s.key)} /></React.Fragment>
            ))}
            {customSections.filter((s) => s.type === 'page').map((s) => renderCustom(s))}
          </NavGroup>

          <NavGroup id="sistema" title="Sistema" closed={!!closed.sistema} onToggle={toggleGroup}>
            <NavItem to="/admin/usuarios" icon={Users} label="Usuarios" active={isPath('/admin/usuarios')} />
          </NavGroup>
        </nav>

        <div className="adm-side__foot">
          {showSave && (
            <button type="button" id="global-save-btn" className={`adm-save is-${saveState}`} onClick={handleSave} disabled={saveState === 'saving'}>
              {saveState === 'saved' ? <Check size={15} aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
              {saveState === 'saving' ? 'Guardando…' : saveState === 'saved' ? 'Cambios guardados' : 'Guardar cambios'}
            </button>
          )}
          <button type="button" className="adm-logout" onClick={() => void handleLogout()}>
            <LogOut size={14} aria-hidden="true" /> Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="admin-main">
        <Outlet />
      </main>

      {addOpen && <AddSectionPopover anchor={addBtnRef} onClose={() => setAddOpen(false)} onCreate={(name, inMenu) => createSection({ name, type: 'collection', inMenu })} />}
      {toast && <div className={`adm-toast adm-toast--${toast.kind}`} role="status">{toast.text}</div>}
    </div>
  );
};

// ─── Átomos del menú ─────────────────────────────────────────
function NavItem({ to, icon: Icon, label, active }: { to: string; icon?: LucideIcon; label: string; active: boolean }) {
  return (
    <Link to={to} className={`adm-link ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined}>
      {Icon && <Icon size={15} strokeWidth={2} aria-hidden="true" />}
      <span>{label}</span>
    </Link>
  );
}

function NavSub({ title, count }: { title: string; count?: number }) {
  return (
    <div className="adm-navsub" role="presentation">
      <span>{title}</span>{typeof count === 'number' && <em>{count}</em>}
    </div>
  );
}

function NavGroup({ id, title, closed, onToggle, action, children }: {
  id: string; title: string; closed: boolean; onToggle: (id: string) => void; action?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <section className="adm-group">
      <div className="adm-group__head">
        <button type="button" className="adm-group__toggle" onClick={() => onToggle(id)} aria-expanded={!closed} aria-controls={`adm-g-${id}`}>
          <ChevronDown size={14} strokeWidth={2.5} className={closed ? 'is-closed' : ''} aria-hidden="true" />
          <span>{title}</span>
        </button>
        {action}
      </div>
      {!closed && <div id={`adm-g-${id}`} className="adm-group__body">{children}</div>}
    </section>
  );
}

// ─── Globo: añadir sección (colección con el formato de Cremas Faciales) ───
function AddSectionPopover({ anchor, onClose, onCreate }: {
  anchor: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onCreate: (name: string, inMenu: boolean) => Promise<string | null>;
}) {
  const [name, setName] = useState('');
  const [inMenu, setInMenu] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; up: boolean } | null>(null);
  const panelRef = React.useRef<HTMLFormElement>(null);

  // Se coloca pegado al botón "Añadir": encima si hay espacio, si no, debajo
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.current?.getBoundingClientRect();
      if (!r) return;
      const w = 272;
      const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
      const up = r.top > 250;
      setPos(up ? { left, bottom: window.innerHeight - r.top + 8, up } : { left, top: r.bottom + 8, up });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (busy || panelRef.current?.contains(t) || anchor.current?.contains(t)) return;
      onClose();
    };
    const onScroll = (e: Event) => { if (!panelRef.current?.contains(e.target as Node) && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('scroll', onScroll, true);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); document.removeEventListener('scroll', onScroll, true); };
  }, [onClose, busy, anchor]);

  const slug = slugify(name);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) { setError('Escribe al menos 2 letras.'); return; }
    setBusy(true); setError('');
    const problem = await onCreate(name, inMenu);
    if (problem) { setError(problem); setBusy(false); }
  };

  if (!pos) return null;
  return (
    <form
      ref={panelRef}
      className={`adm-pop ${pos.up ? 'is-up' : 'is-down'}`}
      style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
      role="dialog"
      aria-label="Añadir sección"
      onSubmit={submit}
    >
      <div className="adm-pop__head">
        <strong>Nueva sección</strong>
        <button type="button" className="adm-pop__x" onClick={onClose} disabled={busy} aria-label="Cerrar"><X size={13} /></button>
      </div>
      <label className="adm-pop__label" htmlFor="adm-pop-name">Título</label>
      <input
        id="adm-pop-name" className="adm-input adm-pop__input" value={name} onChange={(e) => { setName(e.target.value); setError(''); }}
        placeholder="Ej. Cuidado Corporal" autoFocus maxLength={60} autoComplete="off" aria-invalid={Boolean(error)}
      />
      <span className="adm-pop__hint">{slug ? <>divinastore.com.mx/coleccion/<b>{slug}</b></> : 'Misma página que Cremas Faciales: portada y sus productos.'}</span>
      <label className="adm-pop__check">
        <input type="checkbox" checked={inMenu} onChange={(e) => setInMenu(e.target.checked)} />
        Mostrar en el menú de la tienda
      </label>
      {error && <div className="adm-pop__error" role="alert">{error}</div>}
      <button type="submit" className="adm-pop__go" disabled={busy || name.trim().length < 2}>
        {busy ? 'Creando…' : <><Plus size={12} strokeWidth={3} aria-hidden="true" /> Crear página</>}
      </button>
    </form>
  );
}
