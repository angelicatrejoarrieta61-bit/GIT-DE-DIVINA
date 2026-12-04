/**
 * DeliveryOptions — elegir forma de entrega (carrito y checkout).
 * Envío a domicilio $99 (gratis desde $999) · DiDi Entrega $70 (solo CDMX) · Recoger en sucursal gratis.
 * Toma el color del texto donde se use (carrito claro o checkout).
 */
import React from 'react';
import { Bike, Store, Truck } from 'lucide-react';
import { DELIVERY_INFO, PICKUP_ADDRESS, baseShipping, isCdmx, type DeliveryMethod } from '../lib/shipping';
import './DeliveryOptions.css';

const ICONS: Record<DeliveryMethod, React.ReactNode> = {
  envio: <Truck size={17} aria-hidden="true" />,
  didi: <Bike size={17} aria-hidden="true" />,
  sucursal: <Store size={17} aria-hidden="true" />,
};
const ORDER: DeliveryMethod[] = ['envio', 'didi', 'sucursal'];
const money = (n: number) => (n === 0 ? 'Gratis' : n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 2 }));

export const DeliveryOptions: React.FC<{
  value: DeliveryMethod;
  onChange: (m: DeliveryMethod) => void;
  /** Productos (ya con cupón): define si el envío a domicilio es gratis. */
  productsTotal: number;
  /** Estado de la dirección (checkout): si no es CDMX, DiDi se desactiva. */
  state?: string;
  name?: string;
}> = ({ value, onChange, productsTotal, state, name = 'delivery' }) => {
  const didiBlocked = Boolean(state) && !isCdmx(state!);
  return (
    <div className="dlv" role="radiogroup" aria-label="Forma de entrega">
      {ORDER.map((m) => {
        const info = DELIVERY_INFO[m];
        const price = baseShipping(productsTotal, m);
        const disabled = m === 'didi' && didiBlocked;
        const on = value === m;
        return (
          <label key={m} className={`dlv__opt ${on ? 'is-on' : ''} ${disabled ? 'is-disabled' : ''}`}>
            <input
              type="radio" name={name} value={m} checked={on} disabled={disabled}
              onChange={() => onChange(m)} className="dlv__radio"
            />
            <span className="dlv__icon">{ICONS[m]}</span>
            <span className="dlv__text">
              <strong>{info.title}</strong>
              <small>{disabled ? 'Solo para direcciones en Ciudad de México' : m === 'sucursal' ? PICKUP_ADDRESS : info.hint}</small>
              <em>{info.eta}</em>
            </span>
            <span className={`dlv__price ${price === 0 ? 'is-free' : ''}`}>{money(price)}</span>
          </label>
        );
      })}
    </div>
  );
};
