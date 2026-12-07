/**
 * Smoke-test DTDC staging (test) APIs from the PDFs.
 *
 * Prerequisites: set in JapaSiddhi-Backend/.env
 *   DTDC_ENV=test
 *   DTDC_API_KEY=<from DTDC>
 *   DTDC_CUSTOMER_CODE=GL25631   (or the code DTDC confirmed)
 *   DTDC_TRACKING_TOKEN=<from DTDC>   (optional for booking-only)
 *   DTDC_ORIGIN_* address fields (recommended; uses placeholders if empty)
 *
 * Run from backend folder:
 *   npx ts-node -T scripts/dtdc_test_env.ts
 *   npx ts-node -T scripts/dtdc_test_env.ts --skip-cancel
 *   npx ts-node -T scripts/dtdc_test_env.ts --awb 7D111521048
 */
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

dotenv.config({path: path.join(__dirname, '../.env')});

import {
  bookConsignment,
  cancelConsignments,
  getDtdcRuntimeInfo,
  getShippingLabel,
  isDtdcConfigured,
  isDtdcTrackingConfigured,
  trackConsignment,
} from '../src/services/dtdc.service';

const args = process.argv.slice(2);
const skipCancel = args.includes('--skip-cancel');
const awbOnlyIdx = args.indexOf('--awb');
const awbOnly = awbOnlyIdx >= 0 ? String(args[awbOnlyIdx + 1] || '').trim() : '';

const log = (label: string, value: unknown) => {
  console.log(`\n=== ${label} ===`);
  if (typeof value === 'string') {
    console.log(value);
  } else {
    console.log(JSON.stringify(value, null, 2));
  }
};

const main = async () => {
  const info = getDtdcRuntimeInfo();
  log('Runtime', info);

  if (!isDtdcConfigured()) {
    console.error(
      '\nMissing DTDC_API_KEY and/or DTDC_CUSTOMER_CODE in .env. Paste the values DTDC sent, then re-run.',
    );
    process.exit(1);
  }

  if (awbOnly) {
    if (!isDtdcTrackingConfigured()) {
      console.error('\nDTDC_TRACKING_TOKEN (or username/password) required for --awb track.');
      process.exit(1);
    }
    const tracked = await trackConsignment({number: awbOnly, type: 'cnno'});
    log('Track', {
      ok: tracked.ok,
      status: tracked.status,
      error: tracked.error,
      header: tracked.header,
      detailCount: tracked.details.length,
    });
    process.exit(tracked.ok ? 0 : 2);
  }

  const ref = `JS${Date.now().toString().slice(-10)}`.slice(0, 12);
  console.log(`\nBooking test consignment (customer_reference_number=${ref})…`);

  const booked = await bookConsignment({
    customerReferenceNumber: ref,
    description: 'Japa Siddhi DTDC staging test',
    declaredValue: 100,
    weightKg: 0.5,
    destination: {
      name: 'Test Receiver',
      phone: '9876543210',
      addressLine1: 'Test address line 1',
      addressLine2: 'Near test landmark',
      pincode: '636010',
      city: 'Salem',
      state: 'Tamil Nadu',
    },
  });

  log('Book', {
    ok: booked.ok,
    awb: booked.awb,
    customerReferenceNumber: booked.customerReferenceNumber,
    error: booked.error,
    rawStatus: booked.raw?.status,
    rawFirst: Array.isArray(booked.raw?.data) ? booked.raw.data[0] : booked.raw,
  });

  if (!booked.ok || !booked.awb) {
    process.exit(2);
  }

  // Label often needs a few seconds after booking sync completes.
  let label = await getShippingLabel({
    awb: booked.awb,
    labelCode: 'SHIP_LABEL_A4',
    labelFormat: 'pdf',
  });
  for (let attempt = 1; attempt <= 3 && !label.ok; attempt += 1) {
    const syncPending = String(label.error || '').includes(
      'booking sync is complete',
    );
    if (!syncPending) {
      break;
    }
    console.log(`Label not ready yet; retry ${attempt}/3 in 3s…`);
    await new Promise(resolve => setTimeout(resolve, 3000));
    label = await getShippingLabel({
      awb: booked.awb,
      labelCode: 'SHIP_LABEL_A4',
      labelFormat: 'pdf',
    });
  }
  log('Label', {
    ok: label.ok,
    contentType: label.contentType,
    error: label.error,
    bytes:
      typeof label.body === 'string'
        ? label.body.length
        : Buffer.isBuffer(label.body)
          ? label.body.length
          : 0,
  });

  if (label.ok && Buffer.isBuffer(label.body) && label.body.length > 0) {
    const outDir = path.join(__dirname, '../exports');
    fs.mkdirSync(outDir, {recursive: true});
    const outPath = path.join(outDir, `dtdc_label_${booked.awb}.pdf`);
    fs.writeFileSync(outPath, label.body);
    console.log(`Saved label PDF → ${outPath}`);
  }

  if (isDtdcTrackingConfigured()) {
    const tracked = await trackConsignment({
      number: booked.awb,
      type: 'cnno',
    });
    log('Track', {
      ok: tracked.ok,
      status: tracked.status,
      error: tracked.error,
      header: tracked.header,
      detailCount: tracked.details.length,
    });
  } else {
    console.log(
      '\n(Skipping track — set DTDC_TRACKING_TOKEN to exercise Pull Tracking API)',
    );
  }

  if (!skipCancel) {
    const cancelled = await cancelConsignments([booked.awb]);
    log('Cancel', {
      ok: cancelled.ok,
      error: cancelled.error,
      raw: cancelled.raw,
    });
  } else {
    console.log(`\n(--skip-cancel) Left AWB ${booked.awb} open on staging`);
  }

  console.log('\nDTDC smoke test finished.');
};

main().catch(error => {
  console.error(error);
  process.exit(1);
});
