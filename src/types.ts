export interface Product {
  id: string;
  name: string;
  slug: string;
  price: number;
  compare_price?: number;
  image_url?: string;
  images?: string[];
  in_stock: boolean;
  stock?: number;
  brand?: string;
  tags?: string[];
  description?: string;
  category?: string;
  image_status?: string;
  sku?: string;
  ean?: string | null;
  collection?: Collection | null;
  routine_step?: string;
  concentration?: string;
  concerns?: string[];
  skin_types?: string[];
  how_to_use?: string;
  ingredients?: string[];
  benefits?: string[];
  meta_keywords?: string[];
  faq?: Array<{ q: string; a: string }>;
  ingredients_info?: Array<{ name: string; benefit: string; pct?: string }>;
}

export interface Collection {
  id: string;
  name: string;
  slug: string;
  image_url?: string;
  description?: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
  variant?: string;
}

export interface Order {
  id: string;
  total: number;
  items: CartItem[];
  created_at?: string;
  status?: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  customer_address?: string;
  customer_city?: string;
  customer_state?: string;
  customer_neighborhood?: string;
  customer_zip?: string;
  customer_reference?: string;
  /** Forma de entrega elegida: envio · didi · sucursal (migración 20261204120000_orders_delivery.sql) */
  delivery_method?: string | null;
  payment_info?: any;
  accepts_marketing?: boolean;
  promoter_id?: string;
  promoter_code?: string;
  commission_rate?: number;
  commission_amount?: number;
  commission_status?: 'not_applicable' | 'pending' | 'paid' | 'cancelled';
  commission_paid_at?: string;
  /* Cupón usado y monto descontado (migración 20261025120000_coupons.sql) */
  coupon_code?: string | null;
  discount_amount?: number | null;
  shipping_carrier?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  shipped_at?: string | null;
  internal_note?: string | null;
  admin_notified_at?: string | null;
  customer_notified_at?: string | null;
  shipping_notified_at?: string | null;
  /* Correo de confirmación al cliente (migración 20261029200000_orders_followup.sql) */
  customer_email_id?: string | null;
  customer_email_status?: 'sent' | 'delivered' | 'delayed' | 'bounced' | 'error' | null;
  customer_email_tries?: number | null;
  customer_email_checked_at?: string | null;
  customer_email_alerted_at?: string | null;
  /* Cobro confirmado con la API de Clip (solo lo escribe el servidor) */
  clip_payment_id?: string | null;
  clip_status?: string | null;
  clip_status_code?: string | null;
  clip_receipt_no?: string | null;
  clip_auth_code?: string | null;
  clip_card?: string | null;
  clip_amount?: number | null;
  clip_approved_at?: string | null;
  clip_verified_at?: string | null;
  stripe_session_id?: string | null;
  stripe_payment_intent?: string | null;
  stripe_status?: string | null;
  stripe_payment_status?: string | null;
  stripe_amount?: number | null;
  stripe_paid_at?: string | null;
}

export interface Promoter {
  id: string;
  full_name: string;
  email: string;
  phone?: string;
  social_handle?: string;
  code: string;
  status: 'active' | 'paused';
  commission_rate: number;
  terms_accepted: boolean;
  created_at?: string;
  updated_at?: string;
  /* Cuenta para pagar comisiones (migración 20261203120000_promoters_bank_delete.sql) */
  bank_name?: string | null;
  account_holder?: string | null;
  clabe?: string | null;
  bank_updated_at?: string | null;
}
