import {Alert, DeviceEventEmitter, NativeModules} from 'react-native';

import apiService, {getApiError} from '../../services/apiService';
import {navigateTo} from '../../navigation/navigationRef';
import {paymentsPageUrl} from './paymentsPageUrl';
import {openWebLink} from '../../utils/openWebLink';
import {translateNow} from '../../i18n';

export type AppPaymentInput = {
  amount?: number;
  purpose?: string;
  seva?: string;
  name?: string;
  phone?: string;
  mobileCountryCode?: string;
  preferDate?: string;
  occasion?: string;
  forWhom?: string;
  personName?: string;
  gothram?: string;
  nakshatram?: string;
  comments?: string;
  /** Anna Santharpana: shown on the thank-you greeting card only. */
  persons?: number;
  /** Opens the Monthly Support greeting card in every app language. */
  monthlySupport?: boolean;
  onVerified?: (info: {
    paymentId: string;
    orderId: string;
    amount: number;
  }) => Promise<void> | void;
  skipNavigation?: boolean;
};

const websiteFallback = (input: AppPaymentInput) =>
  openWebLink(
    paymentsPageUrl({
      amount:
        Number.isFinite(Number(input.amount)) && Number(input.amount) > 0
          ? Math.round(Number(input.amount))
          : undefined,
      purpose: input.purpose,
      seva: input.seva,
      name: input.name,
      phone: input.phone,
    }),
  ).catch(() => {
    Alert.alert(translateNow('alertCouldNotOpenPayment'), 'Could not open payments page.');
  });

const showFailure = (input: AppPaymentInput) => {
  Alert.alert(translateNow('alertPaymentFailed'), 'Please try again.', [
    {text: 'OK', style: 'cancel'},
    {
      text: 'Retry',
      onPress: () => {
        void startAppPayment(input);
      },
    },
  ]);
};

let paying = false;

const openCheckout = (options: Record<string, unknown>) => {
  const native = NativeModules.RNRazorpayCheckout;
  if (!native?.open) {
    throw new Error('Razorpay checkout is not linked');
  }
  return new Promise<any>((resolve, reject) => {
    const success = DeviceEventEmitter.addListener(
      'Razorpay::PAYMENT_SUCCESS',
      data => {
        cleanup();
        resolve(data);
      },
    );
    const failure = DeviceEventEmitter.addListener(
      'Razorpay::PAYMENT_ERROR',
      data => {
        cleanup();
        reject(data);
      },
    );
    const cleanup = () => {
      success.remove();
      failure.remove();
    };
    try {
      native.open(options);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
};

const checkoutOpened = (error: any) => {
  const description = String(error?.description || '');
  const code = Number(error?.code);
  return description.length > 0 || code === 0 || code === 2 || code === 3;
};

export async function startAppPayment(input: AppPaymentInput) {
  if (paying) {
    return;
  }
  const amount = Math.round(Number(input.amount));
  if (!Number.isFinite(amount) || amount < 1) {
    await websiteFallback(input);
    return;
  }
  paying = true;
  try {
    const orderRes = await apiService.post('/payments/razorpay/order', {
      amountRupees: amount,
      name: input.name || '',
      phone: input.phone || '',
      note: String(input.seva || input.purpose || 'Seva offering').slice(0, 80),
      source: 'app',
      preferDate: String(input.preferDate || '')
        .split(/[,|;]+/)
        .map(part => part.trim().slice(0, 10))
        .filter(part => /^\d{4}-\d{2}-\d{2}$/.test(part))
        .filter((part, index, all) => all.indexOf(part) === index)
        .sort()
        .join(',')
        .slice(0, 220),
      occasion: String(input.occasion || input.purpose || '').slice(0, 40),
      forWhom: String(input.forWhom || '').slice(0, 20),
      personName: String(input.personName || '').slice(0, 80),
      gothram: String(input.gothram || '').trim().slice(0, 80),
      nakshatram: String(input.nakshatram || '').trim().slice(0, 80),
      comments: String(input.comments || '').trim().slice(0, 1000),
    });
    const order = orderRes.data?.data || {};
    const keyId = String(order.keyId || '');
    const orderId = String(order.orderId || '');
    const amountPaise = Number(order.amount);
    if (!keyId || !orderId || !Number.isFinite(amountPaise) || amountPaise < 100) {
      await websiteFallback(input);
      return;
    }
    let result: any;
    try {
      result = await openCheckout({
        key: keyId,
        amount: String(amountPaise),
        currency: String(order.currency || 'INR'),
        name: 'Japa Siddhi',
        description: String(input.seva || input.purpose || 'Seva offering').slice(0, 80),
        order_id: orderId,
        prefill: {
          name: String(input.name || ''),
          contact: String(input.phone || '').replace(/\D/g, '').slice(-10),
        },
        theme: {color: '#C9881D'},
      });
    } catch (error: any) {
      if (!checkoutOpened(error)) {
        await websiteFallback(input);
        return;
      }
      showFailure(input);
      return;
    }
    const paymentId = String(result?.razorpay_payment_id || '');
    const paidOrderId = String(result?.razorpay_order_id || orderId);
    const signature = String(result?.razorpay_signature || '');
    let verifyError: any = null;
    try {
      await apiService.post('/payments/razorpay/verify', {
        razorpay_order_id: paidOrderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: signature,
      });
    } catch (error) {
      verifyError = error;
    }
    try {
      if (!verifyError && String(input.seva || input.purpose || '').toLowerCase().includes('annadanam')) {
        void apiService.post('/japa/annadanam-prompt/payment-done').catch(() => {});
      }
      // onVerified confirms the payment with Razorpay on the server, so it
      // still runs when verify failed (e.g. a timeout on a slow server).
      if (input.onVerified && paymentId) {
        await input.onVerified({
          paymentId,
          orderId: paidOrderId,
          amount: amountPaise / 100,
        });
      } else if (verifyError) {
        throw verifyError;
      }
    } catch (error) {
      const reason = getApiError(error, '');
      Alert.alert(
        translateNow('alertPaymentNotConfirmed'),
        `Payment could not be confirmed${
          reason ? ` (${reason})` : ''
        }. If money was deducted, we will update it shortly.`,
      );
      return;
    }
    const confirmationParams = {
      kind: 'RAZORPAY' as const,
      seva: input.seva,
      itemName: input.seva || input.purpose || 'Seva offering',
      purpose: input.purpose,
      orderNumber: paymentId,
      confirmationId: paymentId,
      razorpayOrderId: paidOrderId,
      // Show what Razorpay actually charged (the server may set the amount,
      // e.g. Nithya Homam dakshina by payment date).
      amount: amountPaise / 100,
      name: input.name,
      phone: input.phone,
    };
    const isMonthlySupport =
      Boolean(input.monthlySupport) ||
      /monthly\s*support/i.test(String(input.seva || input.purpose || ''));
    const isAnnadanam = /annadanam/i.test(String(input.seva || ''));
    if (input.skipNavigation) {
      return;
    }
    navigateTo(
      isMonthlySupport || isAnnadanam
        ? 'MonthlySupportThankYou'
        : 'PaymentConfirmation',
      isAnnadanam
        ? {
            ...confirmationParams,
            variant: 'annadanam',
            persons: Number(input.persons) || 0,
            preferDate: String(input.preferDate || ''),
          }
        : confirmationParams,
    );
  } catch {
    await websiteFallback(input);
  } finally {
    paying = false;
  }
}
