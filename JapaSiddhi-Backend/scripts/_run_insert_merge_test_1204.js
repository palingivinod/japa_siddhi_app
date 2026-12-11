/**
 * One-off: insert 3 merge-test orders for user 1204 (Vinod Palingi).
 * Usage: node scripts/_run_insert_merge_test_1204.js
 */
const {Client} = require('pg');

const CONNECTION = process.env.DATABASE_URL;
if (!CONNECTION) {
  console.error('Set DATABASE_URL before running.');
  process.exit(1);
}

async function nextOrderNumber(client, prefix) {
  const r = await client.query(
    `SELECT order_number FROM orders WHERE order_number ~* $1 ORDER BY id DESC LIMIT 200`,
    [`^${prefix}\\d+`],
  );
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)`, 'i');
  for (const row of r.rows) {
    const m = String(row.order_number).match(re);
    if (m) {
      max = Math.max(max, parseInt(m[1], 10));
    }
  }
  return `${prefix}${max + 1}`;
}

(async () => {
  const client = new Client({
    connectionString: CONNECTION,
    ssl: {rejectUnauthorized: false},
  });
  await client.connect();
  try {
    await client.query('BEGIN');

    const u = await client.query(
      `SELECT id, full_name, mobile_number, address, region, postal_code,
        (SELECT name FROM cities WHERE id = u.city_id) AS city,
        (SELECT name FROM states WHERE id = u.state_id) AS state
       FROM users u
       WHERE id = 1204 AND deleted_at IS NULL`,
    );
    if (!u.rows.length) {
      throw new Error('User 1204 not found or deleted');
    }
    const user = u.rows[0];
    const name = String(user.full_name || '').trim();
    if (!/^vinod\s+palingi$/i.test(name)) {
      throw new Error(`Name mismatch (expected Vinod Palingi): ${name}`);
    }

    const saved = await client.query(
      `SELECT address FROM user_addresses WHERE user_id = 1204 ORDER BY id DESC LIMIT 1`,
    );
    const deliveryAddress = String(
      (saved.rows[0] && saved.rows[0].address) || user.address || '',
    ).trim();
    if (!deliveryAddress) {
      throw new Error('No saved/profile address for user 1204');
    }

    const pins = deliveryAddress.match(/\b(\d{6})\b/g) || [];
    const pin = (
      pins[pins.length - 1] ||
      String(user.postal_code || '')
        .replace(/\D/g, '')
        .slice(0, 6) ||
      ''
    ).slice(0, 6);

    const remarks = [
      `Name: ${name}`,
      user.mobile_number ? `Mobile: ${user.mobile_number}` : '',
      `Address: ${deliveryAddress}`,
      user.region ? `Region: ${String(user.region).trim()}` : '',
      user.city ? `City: ${String(user.city).trim()}` : '',
      user.state ? `State: ${String(user.state).trim()}` : '',
      pin ? `PIN: ${pin}` : '',
      'Source: MERGE_TEST_USER_1204',
    ]
      .filter(Boolean)
      .join(' | ');

    const bp = await nextOrderNumber(client, 'BP');
    const rk = await nextOrderNumber(client, 'RK');
    const sk = await nextOrderNumber(client, 'SK');

    const items = [
      [bp, 'BIRAVA_PENDANT', 'Bhirava Pendent'],
      [rk, 'RAMAKOTI_BOOKS', 'Ramakoti Books'],
      [sk, 'SHIVAKOTI_BOOKS', 'Shivakoti Books'],
    ];

    const inserted = [];
    for (const [orderNumber, orderType, itemName] of items) {
      const ins = await client.query(
        `INSERT INTO orders (
          user_id, order_number, order_type, order_source, item_name, quantity,
          payment_status, order_status, remarks, deleted_from_orders, deleted_by_user,
          created_at, updated_at
        ) VALUES (
          1204, $1, $2, 'PURCHASE', $3, 1,
          'SUCCESS', 'UNDER_REVIEW', $4, 0, 0,
          NOW(), NOW()
        ) RETURNING id, order_number, order_type, item_name, order_status`,
        [orderNumber, orderType, itemName, remarks],
      );
      inserted.push(ins.rows[0]);
    }

    await client.query('COMMIT');
    console.log(
      JSON.stringify(
        {
          ok: true,
          user: name,
          address: deliveryAddress,
          pin,
          inserted,
        },
        null,
        2,
      ),
    );
  } catch (e) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore
    }
    console.error('ERROR', e.message);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
})();
