/**
 * PrivacyPage.tsx — Aviso de Privacidad Integral de Divina Store MX.
 * URL oficial (la que va en Meta, Stripe y Google): /info/aviso-de-privacidad
 * /privacidad y /aviso-de-privacidad redirigen aquí (ver App.tsx).
 * Usa el mismo marco visual que las páginas de /info/:slug.
 */
import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Seo } from '../components/Seo';
import { PRIVACY_PATH, PRIVACY_UPDATED, TERMS_PATH, LEGAL_EMAIL, legalDateLabel } from '../lib/legal.js';
import './ContactPage.css';

export { PRIVACY_PATH };

const UPDATED = legalDateLabel(PRIVACY_UPDATED);
const EMAIL = LEGAL_EMAIL;

const h2: React.CSSProperties = { color: 'var(--c-lime)', fontSize: 20, margin: '28px 0 12px', scrollMarginTop: 'calc(var(--nav-h) + 24px)' };
const p: React.CSSProperties = { margin: '0 0 18px' };
const ul: React.CSSProperties = { listStyle: 'disc', paddingLeft: 22, margin: '0 0 18px' };
const a: React.CSSProperties = { color: 'var(--c-lime)', textDecoration: 'underline', textUnderlineOffset: 3 };

const Mail: React.FC = () => <a href={`mailto:${EMAIL}`} style={a}>{EMAIL}</a>;

export const PrivacyPage: React.FC = () => {
  useEffect(() => {
    // Respeta los anclas (#eliminar-datos, #derechos-arco); si no hay, sube al inicio.
    const id = window.location.hash.slice(1);
    const el = id ? document.getElementById(id) : null;
    if (el) el.scrollIntoView();
    else window.scrollTo(0, 0);
  }, []);

  return (
    <div className="contact-page collection-page" style={{ paddingTop: 'calc(var(--nav-h) + 60px)', minHeight: '80vh' }}>
      <Seo
        title="Aviso de Privacidad | Divina Store MX"
        description="Aviso de Privacidad Integral de Divina Store MX: qué datos personales recabamos, para qué los usamos, con quién los compartimos y cómo ejercer tus derechos ARCO o pedir que se borren."
        path={PRIVACY_PATH}
      />
      <div className="page-width section" style={{ maxWidth: 800 }}>
        <h1 className="contact-page__title" style={{ fontSize: 36, fontFamily: 'var(--f-heading)', marginBottom: 8, color: 'var(--c-white)', textAlign: 'left' }}>
          Aviso de Privacidad
        </h1>
        <p style={{ margin: '0 0 32px', color: 'var(--c-text-muted)', fontSize: 14 }}>
          <em>Última actualización: {UPDATED}</em>
        </p>

        <article className="contact-page__form-wrapper glass" style={{ padding: 'clamp(20px, 5vw, 40px)', borderRadius: 16, color: '#ccc', lineHeight: 1.8 }}>
          <h2 id="responsable" style={{ ...h2, marginTop: 0 }}>1. Responsable de tus datos</h2>
          <p style={p}>
            <strong>Divina Store®</strong> (en adelante, “Divina”), tienda en línea de dermocosmética que opera en{' '}
            <strong>www.divinastore.com.mx</strong> desde la Ciudad de México, es responsable del tratamiento de los datos
            personales que nos proporcionas, conforme a la Ley Federal de Protección de Datos Personales en Posesión de los
            Particulares. Para cualquier tema de privacidad escríbenos a <Mail />.
          </p>

          <h2 id="datos" style={h2}>2. Datos que recabamos</h2>
          <ul style={ul}>
            <li><strong>Identificación y contacto:</strong> nombre, correo electrónico y teléfono.</li>
            <li><strong>Entrega:</strong> calle, número, colonia, código postal, ciudad, estado y referencias del domicilio.</li>
            <li><strong>Compra:</strong> productos, montos, código de descuento usado y estado del pedido.</li>
            <li><strong>Navegación:</strong> páginas visitadas, tipo de dispositivo y datos técnicos que generan las cookies de analítica.</li>
            <li><strong>Mensajes:</strong> lo que nos escribas en el formulario de contacto o en el newsletter.</li>
          </ul>
          <p style={p}>
            <strong>Datos de tarjeta:</strong> no los recibimos ni los guardamos. Los capturas directamente en el formulario
            seguro de <strong>Stripe</strong>, nuestro procesador de pagos certificado PCI DSS. Divina solo recibe la
            confirmación del pago. No recabamos datos personales sensibles.
          </p>

          <h2 id="finalidades" style={h2}>3. Para qué usamos tus datos</h2>
          <p style={{ ...p, marginBottom: 8 }}><strong>Finalidades necesarias</strong> (sin ellas no podemos venderte):</p>
          <ul style={ul}>
            <li>Procesar, cobrar y enviar tu pedido.</li>
            <li>Mostrarte el estado y seguimiento de tu pedido y avisarte por correo de cada cambio.</li>
            <li>Atender dudas, aclaraciones, cambios o reportes de producto dañado.</li>
            <li>Prevenir fraudes y cumplir obligaciones legales y fiscales.</li>
          </ul>
          <p style={{ ...p, marginBottom: 8 }}><strong>Finalidades adicionales</strong> (puedes negarte sin afectar tu compra):</p>
          <ul style={ul}>
            <li>Enviarte el newsletter, ofertas y promociones (solo si te suscribiste).</li>
            <li>Medir el uso del sitio para mejorar la tienda.</li>
          </ul>
          <p style={p}>
            Para dejar de recibir promociones usa el enlace de baja del correo o escríbenos a <Mail /> con el asunto
            “Baja de promociones”.
          </p>

          <h2 id="compartir" style={h2}>4. Con quién compartimos tus datos</h2>
          <p style={{ ...p, marginBottom: 8 }}>
            <strong>No vendemos ni rentamos tus datos.</strong> Solo los usan, a nuestro nombre y para las finalidades de
            este aviso, los proveedores que hacen funcionar la tienda:
          </p>
          <ul style={ul}>
            <li><strong>Stripe:</strong> procesamiento de pagos.</li>
            <li><strong>Paqueterías y mensajería:</strong> entrega de tu pedido (nombre, teléfono y domicilio).</li>
            <li><strong>Supabase y Vercel:</strong> base de datos y hospedaje del sitio.</li>
            <li><strong>Resend:</strong> envío de correos de pedido y newsletter.</li>
            <li><strong>Google Analytics:</strong> estadísticas de uso del sitio.</li>
            <li><strong>Meta (WhatsApp):</strong> avisos internos de nuevos pedidos para el equipo de Divina.</li>
          </ul>
          <p style={p}>
            Solo entregaremos tus datos a una autoridad cuando una ley o una orden competente lo exija.
          </p>

          <h2 id="derechos-arco" style={h2}>5. Tus derechos ARCO y cómo revocar tu consentimiento</h2>
          <p style={p}>
            Puedes <strong>Acceder</strong> a tus datos, <strong>Rectificarlos</strong>, <strong>Cancelarlos</strong> u{' '}
            <strong>Oponerte</strong> a su uso, así como revocar el consentimiento que nos diste. Envía tu solicitud a{' '}
            <Mail /> con:
          </p>
          <ul style={ul}>
            <li>Tu nombre completo y el correo o teléfono con el que compraste.</li>
            <li>Una identificación que acredite que eres el titular (o tu representante).</li>
            <li>Qué derecho quieres ejercer y sobre qué datos.</li>
          </ul>
          <p style={p}>
            Te responderemos en un máximo de <strong>20 días hábiles</strong> y, si procede, aplicaremos el cambio dentro de
            los <strong>15 días hábiles</strong> siguientes.
          </p>

          <h2 id="eliminar-datos" style={h2}>6. Cómo pedir que borremos tus datos</h2>
          <p style={p}>
            Escribe a <Mail /> con el asunto <strong>“Eliminar mis datos”</strong>, indicando tu nombre y el correo o
            teléfono que usaste en Divina (o en nuestras redes y WhatsApp). Borraremos tus datos de contacto, de envío y de
            newsletter, y te confirmaremos por correo. Solo conservaremos, bloqueados, los registros de compra que la ley
            fiscal nos obliga a guardar, y los eliminaremos al terminar ese plazo.
          </p>

          <h2 id="cookies" style={h2}>7. Cookies y almacenamiento del navegador</h2>
          <p style={p}>
            Usamos cookies de Google Analytics para medir visitas, y el almacenamiento local de tu navegador para recordar
            tu carrito y cargar la tienda más rápido. No usamos esta información para identificarte. Puedes borrarla o
            bloquearla desde la configuración de tu navegador; la tienda seguirá funcionando, pero el carrito podría
            vaciarse.
          </p>

          <h2 id="conservacion" style={h2}>8. Cuánto tiempo guardamos tus datos</h2>
          <p style={p}>
            Mientras tengas pedidos activos o sigas suscrito, y después solo el tiempo que exigen las obligaciones legales
            y fiscales aplicables.
          </p>

          <h2 id="cambios" style={h2}>9. Cambios a este aviso</h2>
          <p style={p}>
            Cualquier cambio se publicará en esta misma página, con su fecha de actualización. Si consideras que tus
            derechos no fueron atendidos, puedes acudir a la autoridad competente en protección de datos personales.
          </p>

          <p style={{ ...p, marginBottom: 0, fontSize: 14, color: 'var(--c-text-muted)' }}>
            ¿Dudas? Escríbenos a <Mail /> o visita <Link to="/contacto" style={a}>Contacto</Link>. Consulta también los{' '}
            <Link to={TERMS_PATH} style={a}>Términos y Condiciones</Link>.
          </p>
        </article>
      </div>
    </div>
  );
};
