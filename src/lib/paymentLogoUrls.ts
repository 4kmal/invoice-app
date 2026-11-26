// Asset URLs for payment logos, used by the on-screen invoice and the Settings picker.
// (The PDF inlines the same files separately; see InvoicePdf.tsx.)
import type { PaymentLogoKey } from './branding'
import cimb from '../assets/payments/cimb.png'
import maybank from '../assets/payments/maybank.png'
import rhb from '../assets/payments/rhb.png'
import duitnow from '../assets/payments/duitnow.png'
import tng from '../assets/payments/tng.png'

export const PAYMENT_LOGO_URLS: Record<PaymentLogoKey, string> = { cimb, maybank, rhb, duitnow, tng }
