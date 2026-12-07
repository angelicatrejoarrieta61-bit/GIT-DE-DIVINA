import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { getImageUrl, getImageSrcSet } from '../lib/supabase';
import { SocialIcon, type SocialLink } from '../components/SocialIcons';
import type { Product } from '../types';
import './HeroSection.css';

/** Diapositiva de productos dentro de la tarjeta de cristal (Recién llegados, Recomendaciones). */
export interface HeroProductSlide {
  key: string;
  eyebrow: string;
  title: string;
  text?: string;
  link: { to: string; label: string };
  products: Product[];
}

interface Props {
  imageUrl?: string;
  title?: string;
  subtitle?: string;
  btn1?: string;
  btn2?: string;
  socials?: SocialLink[];
  /** Diapositivas extra (si hay): la tarjeta se vuelve carrusel con la diapositiva principal primero. */
  slides?: HeroProductSlide[];
  /** Segundos por diapositiva (4–12). */
  interval?: number;
}

const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

export const HeroSection: React.FC<Props> = ({
  imageUrl,
  title = 'NOVEDADES DIVINA',
  subtitle = 'Descubre la nueva generación de tratamientos cremas, Sérums, fotoprotectores y vitamínicos, así como agua micelar y otros que ayudarán a la mejora de tu piel.',
  btn1 = 'Explorar Catálogo',
  btn2 = 'Ver Cremas & Sérums',
  socials = [],
  slides = [],
  interval = 6,
}) => {
  // ── Carrusel de la tarjeta: cambio suave (fundido + desliz corto), pausa al pasar el cursor o al enfocar ──
  const total = 1 + slides.length;
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const go = useCallback((i: number) => setActive(((i % total) + total) % total), [total]);
  useEffect(() => { if (active >= total) setActive(0); }, [active, total]);
  // Sigue avanzando aunque el sistema pida "menos movimiento" (Firefox/Windows lo reporta seguido):
  // en ese caso el CSS cambia el desliz por un fundido simple.
  useEffect(() => {
    if (total < 2 || paused) return;
    const t = window.setTimeout(() => go(active + 1), Math.min(12, Math.max(4, interval)) * 1000);
    return () => window.clearTimeout(t);
  }, [active, total, paused, interval, go]);
  // Deslizar con el dedo en celular
  const touchX = useRef<number | null>(null);

  const [leftColor, setLeftColor] = useState('rgba(6,6,6,1)');
  const [rightColor, setRightColor] = useState('rgba(6,6,6,1)');

  useEffect(() => {
    if (!imageUrl) return;
    const imgUrl = getImageUrl(imageUrl, { width: 400, quality: 60 });
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = imgUrl;
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const leftPixel = ctx.getImageData(0, Math.floor(img.height / 2), 1, 1).data;
          const rightPixel = ctx.getImageData(img.width - 1, Math.floor(img.height / 2), 1, 1).data;
          setLeftColor(`rgb(${leftPixel[0]}, ${leftPixel[1]}, ${leftPixel[2]})`);
          setRightColor(`rgb(${rightPixel[0]}, ${rightPixel[1]}, ${rightPixel[2]})`);
        }
      } catch (e) {
        console.warn('Canvas color extraction failed:', e);
      }
    };
  }, [imageUrl]);

  // ── La tarjeta de cristal nunca se sale de la imagen ─────────────
  // Los ajustes X/Y/escala del admin se respetan, pero si en esta pantalla
  // la tarjeta quedaría fuera del hero, se corrige con --hero-fix-x / --hero-fix-y.
  const heroRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const hero = heroRef.current;
    const card = cardRef.current;
    if (!hero || !card) return;
    let frame = 0;

    const clamp = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (window.matchMedia('(max-width: 768px)').matches) {
          hero.style.setProperty('--hero-fix-x', '0px');
          hero.style.setProperty('--hero-fix-y', '0px');
          return;
        }
        const cs = getComputedStyle(hero);
        const curX = parseFloat(cs.getPropertyValue('--hero-fix-x')) || 0;
        const curY = parseFloat(cs.getPropertyValue('--hero-fix-y')) || 0;
        const h = hero.getBoundingClientRect();
        const c = card.getBoundingClientRect();
        const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 62;
        const margin = 16;
        // Posición sin corrección
        const left = c.left - curX, right = c.right - curX, top = c.top - curY, bottom = c.bottom - curY;
        const minL = h.left + margin, maxR = h.right - margin;
        const minT = h.top + navH + margin, maxB = h.bottom - margin;
        let dx = 0, dy = 0;
        if (left < minL) dx = minL - left; else if (right > maxR) dx = maxR - right;
        if (top < minT) dy = minT - top; else if (bottom > maxB) dy = maxB - bottom;
        hero.style.setProperty('--hero-fix-x', `${Math.round(dx)}px`);
        hero.style.setProperty('--hero-fix-y', `${Math.round(dy)}px`);
      });
    };

    clamp();
    card.addEventListener('animationend', clamp);
    window.addEventListener('resize', clamp);
    // Cambios de posición/escala desde el admin (variables en <html>)
    const mo = new MutationObserver(clamp);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    const ro = new ResizeObserver(clamp);
    ro.observe(card);
    return () => {
      cancelAnimationFrame(frame);
      card.removeEventListener('animationend', clamp);
      window.removeEventListener('resize', clamp);
      mo.disconnect();
      ro.disconnect();
    };
  }, [title, subtitle, btn1, btn2, slides.length]);

  return (
    <section 
      ref={heroRef}
      className="hero" 
      id="hero" 
      aria-label="Hero principal"
      style={{
        background: `linear-gradient(to right, ${leftColor} 0%, ${leftColor} 25%, ${rightColor} 75%, ${rightColor} 100%)`
      }}
    >
      {/* Background */}
      <div className="hero__media">
        {imageUrl ? (
          <>
          {/* Relleno: la misma foto difuminada cubre siempre de orilla a orilla */}
          <img
            src={getImageUrl(imageUrl, { width: 400, quality: 60 })}
            alt=""
            aria-hidden="true"
            className="hero__bg-fill"
          />
          <img
            src={getImageUrl(imageUrl, { width: 1200, quality: 80 })}
            srcSet={getImageSrcSet(imageUrl, [480, 768, 1200, 1920, 2560], { quality: 80 })}
            sizes="100vw"
            alt="Banner Hero"
            className="hero__bg-img"
            fetchPriority="high"
          />
          </>
        ) : (
          <div className="hero__media-placeholder" />
        )}
      </div>

      <div className="hero__overlay" />
      <div className="hero__glow" />

      {socials.length > 0 && (
        <nav className="hero__socials" aria-label="Síguenos en redes sociales">
          {socials.map((l) => (
            <a key={l.key} href={l.url} target="_blank" rel="noopener noreferrer" className="hero__social" aria-label={l.label} title={l.label}>
              <SocialIcon name={l.key} size={20} />
            </a>
          ))}
          <span className="hero__socials-line" aria-hidden="true" />
        </nav>
      )}

      <div className="hero__scroll-hint" aria-hidden="true">
        <div className="hero__scroll-line" />
        <span>SCROLL EXPERIENCE</span>
      </div>

      {/* Content */}
      <div className="hero__container page-width">
        <div
          ref={cardRef}
          className={`hero__content glass ${total > 1 ? 'is-carousel' : ''}`}
          style={{ '--hero-dur': `${Math.min(12, Math.max(4, interval))}s` } as React.CSSProperties}
          // Pausa solo con cursor real encima o con foco de teclado (no al hacer clic ni con el dedo)
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPaused(true); }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPaused(false); }}
          onFocus={(e) => { if ((e.target as HTMLElement).matches?.(':focus-visible')) setPaused(true); }}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false); }}
          onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
          onTouchEnd={(e) => {
            if (touchX.current === null) return;
            const dx = e.changedTouches[0].clientX - touchX.current;
            touchX.current = null;
            if (Math.abs(dx) > 40) go(active + (dx < 0 ? 1 : -1));
          }}
          aria-roledescription={total > 1 ? 'carrusel' : undefined}
        >
          <div className="hero__slides">
            {/* 1 · Principal (texto y botones del admin; conserva el H1 de la página) */}
            <div className={`hero__slide ${active === 0 ? 'is-active' : ''}`} aria-hidden={active !== 0} inert={active !== 0} role={total > 1 ? 'group' : undefined} aria-label={total > 1 ? `1 de ${total}` : undefined}>
          <div className="hero__label">
            <span className="hero__label-line" />
            NUEVA COLECCIÓN 2026
          </div>

          <h1 className="hero__heading">
            {title.includes(' ') ? (
              <>
                {title.split(' ').slice(0, -1).join(' ')}{' '}
                <span className="hero__heading-accent">{title.split(' ').slice(-1)[0]}</span>
              </>
            ) : (
              <span className="hero__heading-accent">{title}</span>
            )}
            {/* Texto para Google y lectores de pantalla: no se ve, da contexto de búsqueda al H1 */}
            <span className="sr-only"> — Skincare 100% original en México: ISDIN, La Roche-Posay, Avène y CeraVe</span>
          </h1>

          <p className="hero__text">{subtitle}</p>

          <div className="hero__ctas">
            <Link to="/catalogo" className="btn btn-primary">{btn1}</Link>
            <Link to="/coleccion/cremas-faciales" className="btn btn-outline">{btn2}</Link>
          </div>
            </div>

            {/* 2…n · Productos */}
            {slides.map((sl, i) => (
              <div key={sl.key} className={`hero__slide hero__slide--products ${active === i + 1 ? 'is-active' : ''}`} aria-hidden={active !== i + 1} inert={active !== i + 1} role="group" aria-label={`${i + 2} de ${total}: ${sl.title}`}>
                <div className="hero__label">
                  <span className="hero__label-line" />
                  {sl.eyebrow}
                </div>
                <h2 className="hero__heading hero__heading--sm">
                  {sl.title.includes(' ') ? (
                    <>
                      {sl.title.split(' ').slice(0, -1).join(' ')}{' '}
                      <span className="hero__heading-accent">{sl.title.split(' ').slice(-1)[0]}</span>
                    </>
                  ) : <span className="hero__heading-accent">{sl.title}</span>}
                </h2>
                {sl.text && <p className="hero__text hero__text--sm">{sl.text}</p>}
                <ul className="hero__products">
                  {sl.products.slice(0, 4).map((p, j) => (
                    <li key={p.id} style={{ '--d': `${j * 90}ms` } as React.CSSProperties}>
                      <Link to={`/producto/${p.slug}`} className="hero__product">
                        <span className="hero__product-img">
                          {p.image_url
                            ? <img src={getImageUrl(p.image_url, { width: 300, quality: 75 })} alt="" loading="lazy" />
                            : <span aria-hidden="true">🌿</span>}
                        </span>
                        <span className="hero__product-name">{p.name}</span>
                        <span className="hero__product-price">{money(p.price)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link to={sl.link.to} className="hero__products-more">{sl.link.label} <span aria-hidden="true">→</span></Link>
              </div>
            ))}
          </div>

          {total > 1 && (
            <div className="hero__dots" role="tablist" aria-label="Cambiar diapositiva">
              <span className="hero__count" aria-hidden="true"><b>{String(active + 1).padStart(2, '0')}</b> / {String(total).padStart(2, '0')}</span>
              {Array.from({ length: total }).map((_, i) => (
                <button
                  key={i} type="button" role="tab" aria-selected={active === i}
                  aria-label={i === 0 ? 'Principal' : slides[i - 1].title}
                  className={`hero__dot ${active === i ? 'is-active' : ''} ${paused ? 'is-paused' : ''}`}
                  onClick={() => go(i)}
                >
                  <span />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
