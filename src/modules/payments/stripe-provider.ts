import crypto from 'crypto';
import {
  PaymentProvider,
  InitializePaymentParams,
  PaymentInitializationResult,
  PaymentVerificationResult
} from './provider';

/**
 * Stripe Payment Provider adapter for non-NGN international markets (GB, US, EU, etc.).
 * Requires STRIPE_SECRET_KEY & STRIPE_WEBHOOK_SECRET in production deployments.
 */
export class StripeProvider implements PaymentProvider {
  name = 'stripe';
  private secretKey: string;
  private webhookSecret: string;

  constructor(secretKey?: string, webhookSecret?: string) {
    this.secretKey = secretKey || process.env.STRIPE_SECRET_KEY || '';
    this.webhookSecret = webhookSecret || process.env.STRIPE_WEBHOOK_SECRET || '';
  }

  async initializePayment(params: InitializePaymentParams): Promise<PaymentInitializationResult> {
    if (!this.secretKey) {
      throw new Error('STRIPE_SECRET_KEY is required for Stripe checkout initialization.');
    }

    const currency = (params.currency || 'USD').toLowerCase();
    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', params.callbackUrl || 'https://lablinks.com/book?status=success');
    form.set('cancel_url', params.callbackUrl || 'https://lablinks.com/book?status=cancelled');
    form.set('client_reference_id', params.reference);
    form.set('customer_email', params.email);
    form.set('line_items[0][price_data][currency]', currency);
    form.set('line_items[0][price_data][product_data][name]', `Diagnostic Booking ${params.reference}`);
    form.set('line_items[0][price_data][unit_amount]', String(params.amountKobo));
    form.set('line_items[0][quantity]', '1');

    const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString()
    });

    const data = await res.json();
    if (!res.ok || !data.url) {
      throw new Error(`Stripe initialization failed: ${data.error?.message || res.statusText}`);
    }

    return {
      authorizationUrl: data.url,
      reference: params.reference,
      accessCode: data.id
    };
  }

  async verifyPayment(reference: string): Promise<PaymentVerificationResult> {
    if (!this.secretKey) {
      return {
        success: false,
        reference,
        amountKobo: 0,
        currency: 'USD',
        status: 'failed',
        channel: 'stripe'
      };
    }

    const res = await fetch(
      `https://api.stripe.com/v1/checkout/sessions?client_reference_id=${encodeURIComponent(reference)}&limit=1`,
      {
        headers: { Authorization: `Bearer ${this.secretKey}` }
      }
    );

    const data = await res.json();
    const session = data?.data?.[0];
    if (!res.ok || !session) {
      return {
        success: false,
        reference,
        amountKobo: 0,
        currency: 'USD',
        status: 'failed',
        channel: 'stripe'
      };
    }

    const paid = session.payment_status === 'paid';
    return {
      success: paid,
      reference,
      amountKobo: Number(session.amount_total || 0),
      currency: String(session.currency || 'usd').toUpperCase(),
      status: paid ? 'successful' : 'pending',
      channel: 'stripe'
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string): boolean {
    if (!this.webhookSecret || !signatureHeader) return false;
    const parts = Object.fromEntries(signatureHeader.split(',').map((p) => p.split('=')));
    const timestamp = parts.t;
    const v1 = parts.v1;
    if (!timestamp || !v1) return false;

    const expected = crypto
      .createHmac('sha256', this.webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');

    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(v1, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
}
