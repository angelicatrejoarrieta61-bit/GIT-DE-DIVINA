/**
 * TermsPage.tsx — Términos y Condiciones de compra de Divina Store MX.
 * URL oficial: /info/terminos-y-condiciones (TERMS_PATH en src/lib/legal.js).
 * /terminos y /terminos-y-condiciones redirigen aquí (301 en vercel.json + Navigate en App.tsx).
 * Mismo marco visual que el Aviso de Privacidad. Montos de envío: src/lib/seoRules.js (única fuente).
 */
import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { TERMS_PATH, TERMS_UPDATED, PRIVACY_PATH, LEGAL_EMAIL, LEGAL_PAGES, legalDateLabel } from '../lib/legal.js';
import { SHIPPING_COST, FREE_SHIPPING_FROM, DIDI_COST, PICKUP_ADDRESS, money } from '../lib/seoRules.js';
import './ContactPage.css';

export { TERMS_PATH };

const UPDATED = legalDateLabel(TERMS_UPDATED);
const META = LEGAL_PAGES.find((pg) => pg.path === TERMS_PATH)!;

const h2: React.CSSProperties = { color: 'var(--c-lime)', fontSize: 20, margin: '28px 0 12px', scrollMarginTop: 'calc(var(--nav-h) + 24px)' };
const p: React.CSSProperties = { margin: '0 0 18px' };
const ul: React.CSSProperties = { listStyle: 'disc', paddingLeft: 22, margin: '0 0 18px' };
const a: React.CSSProperties = { color: 'var(--c-lime)', textDecoration: 'underline', textUnderlineOffset: 3 };

const Mail: React.FC = () => <a href={`mailto:${LEGAL_EMAIL}`} style={a}>{LEGAL_EMAIL}</a>;

export const TermsPage: React.FC = () => {
  useEffect(() => {
    // Respeta anclas (#envios, #cancelaciones…); si no hay, sube al inicio.
    const id = window.location.hash.slice(1);
    const el = id ? document.getElementById(id) : null;
    if (el) el.scrollIntoView();
    else window.scrollTo(0, 0);
  }, []);

  return (
    <div className="contact-page collection-page" style={{ paddingTop: 'calc(var(--nav-h) + 60px)', minHeight: '80vh' }}>
      <Seo title={META.title} description={META.description} path={TERMS_PATH} />
      <div className="page-width section" style={{ maxWidth: 800 }}>
        <h1 className="contact-page__title" style={{ fontSize: 36, fontFamily: 'var(--f-heading)', marginBottom: 8, color: 'var(--c-white)', textAlign: 'left' }}>
          Términos y Condiciones
        </h1>
        <p style={{ margin: '0 0 32px', color: 'var(--c-text-muted)', fontSize: 14 }}>
          <em>Última actualización: {UPDATED}</em>
        </p>

        <article className="contact-page__form-wrapper glass" style={{ padding: 'clamp(20px, 5vw, 40px)', borderRadius: 16, color: '#ccc', lineHeight: 1.8 }}>
          <h2 id="quienes-somos" style={{ ...h2, marginTop: 0 }}>1. Quién te vende</h2>
          <p style={p}>
            <strong>Divina Store®</strong> (en adelante, “Divina”) es una tienda en línea de dermocosmética con sede en la
            Ciudad de México que vende a través de <strong>www.divinastore.com.mx</strong>. Al comprar en el sitio aceptas
            estos Términos y el <Link to={PRIVACY_PATH} style={a}>Aviso de Privacidad</Link>. Para cualquier duda escríbenos
            a <Mail />.
          </p>

          <h2 id="productos" style={h2}>2. Productos 100% originales</h2>
          <ul style={ul}>
            <li>Todos los productos son <strong>originales y nuevos</strong>, adquiridos con distribuidores y tiendas autorizadas en México. No vendemos réplicas, muestras ni productos usados.</li>
            <li>Algunos productos se surten <strong>bajo pedido</strong>: al recibir tu pago confirmamos la existencia con el proveedor. Si un producto ya no está disponible, te avisamos por correo y te devolvemos el <strong>100%</strong> de lo pagado a la misma tarjeta.</li>
            <li>Las fotos son ilustrativas; el empaque puede cambiar según el lote de la marca sin que cambie el producto.</li>
            <li>La información de uso e ingredientes viene del fabricante y no sustituye la opinión de tu dermatólogo. Revisa los ingredientes si tienes alergias o piel sensible.</li>
          </ul>

          <h2 id="precios" style={h2}>3. Precios y pago</h2>
          <ul style={ul}>
            <li>Los precios están en <strong>pesos mexicanos (MXN) e incluyen IVA</strong>.</li>
            <li>Los precios pueden cambiar sin previo aviso. Vale el precio que ves en el checkout al momento de pagar: si cambió mientras comprabas, el checkout te lo muestra antes de cobrar.</li>
            <li>Aceptamos <strong>tarjetas de crédito y débito</strong>. El cobro lo procesa <strong>Stripe</strong>; Divina nunca recibe ni guarda los datos de tu tarjeta. Tu banco puede pedirte una autorización adicional (3-D Secure).</li>
            <li>Tu pedido queda confirmado cuando el pago es aprobado. Recibirás la confirmación por correo y podrás seguirlo en <Link to="/mi-pedido" style={a}>Mi pedido</Link>.</li>
          </ul>

          <h2 id="cupones" style={h2}>4. Códigos de descuento</h2>
          <p style={p}>
            Se aplica un código por pedido, sobre el precio de los productos y antes del envío. Cada código puede tener
            vigencia, compra mínima o límite de usos; el checkout te dice si aplica. Los códigos no son canjeables por
            dinero.
          </p>

          <h2 id="envios" style={h2}>5. Formas de entrega</h2>
          <ul style={ul}>
            <li><strong>Envío a domicilio (todo México):</strong> {money(SHIPPING_COST)} por pedido; <strong>gratis</strong> si tus productos suman {money(FREE_SHIPPING_FROM)} o más.</li>
            <li><strong>DiDi Entrega (solo CDMX):</strong> {money(DIDI_COST)} por pedido.</li>
            <li><strong>Recoger en sucursal:</strong> gratis, en {PICKUP_ADDRESS}. Te avisamos por correo cuando tu pedido esté listo.</li>
          </ul>
          <p style={p}>
            Preparamos los pedidos en 24 a 48 horas hábiles. El envío a domicilio suele tardar de 3 a 5 días hábiles según
            la zona. Cuando sale tu pedido te mandamos por correo la paquetería y la guía de rastreo. Verifica que tu
            domicilio y teléfono sean correctos: un dato incorrecto puede retrasar la entrega.
          </p>

          <h2 id="cancelaciones" style={h2}>6. Cancelaciones, productos dañados y devoluciones</h2>
          <ul style={ul}>
            <li><strong>Cancelar:</strong> si tu pedido aún no sale, escríbenos a <Mail /> y te reembolsamos el total a la misma tarjeta.</li>
            <li><strong>Producto dañado, incompleto o equivocado:</strong> repórtalo dentro de los <strong>7 días naturales</strong> siguientes a la entrega en <Mail />, con tu número de pedido y fotos del paquete y del producto. Te enviamos el producto correcto o te reembolsamos, sin costo para ti.</li>
            <li><strong>Higiene:</strong> por ser productos de cuidado personal, no aceptamos devoluciones de productos abiertos, usados o con el sello de seguridad roto.</li>
            <li>Los reembolsos se hacen a la misma tarjeta; el tiempo en que se reflejan depende de tu banco (normalmente de 5 a 10 días hábiles).</li>
          </ul>
          <p style={p}>
            Nada de lo anterior limita los derechos que te otorga la Ley Federal de Protección al Consumidor.
          </p>

          <h2 id="uso" style={h2}>7. Uso del sitio</h2>
          <ul style={ul}>
            <li>Para comprar debes ser mayor de edad y dar información verdadera.</li>
            <li>Podemos cancelar y reembolsar pedidos con señales de fraude o con errores evidentes de precio.</li>
            <li>Los textos, fotos, diseño y código del sitio son propiedad de Divina Store® o de sus licenciantes. Las marcas de los productos pertenecen a sus fabricantes.</li>
          </ul>

          <h2 id="promotoras" style={h2}>8. Programa de promoción</h2>
          <p style={p}>
            Las comisiones por recomendación se rigen por las condiciones del{' '}
            <Link to="/programa-promocion" style={a}>Programa de promoción</Link>.
          </p>

          <h2 id="ley" style={h2}>9. Cambios y ley aplicable</h2>
          <p style={p}>
            Podemos actualizar estos Términos; la versión vigente es la publicada en esta página con su fecha. A cada compra
            le aplican los Términos vigentes el día en que la hiciste. Estos Términos se rigen por las leyes de los Estados
            Unidos Mexicanos. Si tienes una queja que no resolvimos, puedes acudir a la Procuraduría Federal del Consumidor
            (PROFECO).
          </p>

          <p style={{ ...p, marginBottom: 0, fontSize: 14, color: 'var(--c-text-muted)' }}>
            ¿Dudas? Escríbenos a <Mail /> o visita <Link to="/contacto" style={a}>Contacto</Link>.
          </p>
        </article>
      </div>
    </div>
  );
};
