import { PaymentProvider } from './provider';
import { MockPaymentProvider } from './mock-provider';
import { PaystackProvider } from './paystack-provider';
import { StripeProvider } from './stripe-provider';

type GlobalPaymentState = {
  __lablinksMockPaymentProvider?: MockPaymentProvider;
};

const globalPaymentState = globalThis as unknown as GlobalPaymentState;

export function getPaymentProvider(): PaymentProvider {
  const secretKey = process.env.PAYSTACK_SECRET_KEY || '';
  const isRealPaystackKey =
    (secretKey.startsWith('sk_live_') || secretKey.startsWith('sk_test_')) &&
    !secretKey.startsWith('sk_test_mock');

  if (isRealPaystackKey) {
    return new PaystackProvider(secretKey);
  }

  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_MOCK_PAYMENTS !== 'true') {
    throw new Error('PAYSTACK_SECRET_KEY is required in production (or explicitly set ALLOW_MOCK_PAYMENTS=true for sandbox previews).');
  }

  if (!globalPaymentState.__lablinksMockPaymentProvider) {
    globalPaymentState.__lablinksMockPaymentProvider = new MockPaymentProvider();
  }
  return globalPaymentState.__lablinksMockPaymentProvider;
}

/**
 * Selects the configured payment gateway for a given ISO country code.
 * Defaults to Paystack for NG/GH/KE and Stripe for GB/US/global markets when keys are present;
 * falls back cleanly to MockPaymentProvider in local/test or ALLOW_MOCK_PAYMENTS=true environments.
 */
export function getPaymentProviderForCountry(countryCode = 'NG', preferredProvider?: string): PaymentProvider {
  const cc = (countryCode || 'NG').trim().toUpperCase();
  const useStripe = preferredProvider === 'stripe' || ['GB', 'US', 'CA', 'DE', 'FR'].includes(cc);

  if (useStripe) {
    const stripeKey = process.env.STRIPE_SECRET_KEY || '';
    const isRealStripeKey =
      (stripeKey.startsWith('sk_live_') || stripeKey.startsWith('sk_test_')) &&
      !stripeKey.startsWith('sk_test_mock');
    if (isRealStripeKey) {
      return new StripeProvider(stripeKey);
    }
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_MOCK_PAYMENTS !== 'true') {
      throw new Error(`STRIPE_SECRET_KEY is required for live payments in ${cc}.`);
    }
    if (!globalPaymentState.__lablinksMockPaymentProvider) {
      globalPaymentState.__lablinksMockPaymentProvider = new MockPaymentProvider();
    }
    return globalPaymentState.__lablinksMockPaymentProvider;
  }

  return getPaymentProvider();
}

export * from './provider';
export * from './mock-provider';
export * from './paystack-provider';
export * from './stripe-provider';
