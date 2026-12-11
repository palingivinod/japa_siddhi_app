-- ============================================================
-- SAFE: insert 3 merge-test orders for user_id = 1204 only.
-- Address comes from that user's latest saved address, else profile.
-- Does NOT update/delete any other users or orders.
-- Run on production Postgres, then verify with the SELECT at the end.
-- ============================================================

BEGIN;

-- Guard: user must exist
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = 1204 AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'User 1204 not found or deleted — aborting.';
  END IF;
END $$;

-- Build remarks + insert three different product types (same address / PIN for merge).
WITH src AS (
  SELECT
    u.id AS user_id,
    COALESCE(NULLIF(TRIM(u.full_name), ''), 'Devotee') AS full_name,
    COALESCE(NULLIF(TRIM(u.mobile_number), ''), '') AS mobile,
    COALESCE(
      (
        SELECT NULLIF(TRIM(a.address), '')
        FROM user_addresses a
        WHERE a.user_id = u.id
        ORDER BY a.id DESC
        LIMIT 1
      ),
      NULLIF(TRIM(u.address), '')
    ) AS delivery_address,
    COALESCE(NULLIF(TRIM(ci.name), ''), '') AS city,
    COALESCE(NULLIF(TRIM(st.name), ''), '') AS state,
    COALESCE(NULLIF(TRIM(u.postal_code), ''), '') AS postal_code
  FROM users u
  LEFT JOIN cities ci ON ci.id = u.city_id
  LEFT JOIN states st ON st.id = u.state_id
  WHERE u.id = 1204
),
addr AS (
  SELECT
    user_id,
    full_name,
    mobile,
    delivery_address,
    city,
    state,
    -- Prefer 6-digit PIN from address text, else profile postal_code
    COALESCE(
      (
        SELECT (regexp_matches(COALESCE(delivery_address, ''), '(\d{6})', 'g'))[1]
        ORDER BY 1 DESC
        LIMIT 1
      ),
      NULLIF(regexp_replace(postal_code, '\D', '', 'g'), '')
    ) AS pin_code
  FROM src
),
-- Street only in Address — city/state/PIN are separate remark fields.
street AS (
  SELECT
    user_id,
    full_name,
    mobile,
    city,
    state,
    pin_code,
    TRIM(BOTH ', ' FROM regexp_replace(
      regexp_replace(
        regexp_replace(
          COALESCE(delivery_address, ''),
          '(?i)(,\\s*)+' || COALESCE(pin_code, '___') || '\\s*$',
          ''
        ),
        '(?i)(,\\s*)+' || COALESCE(NULLIF(state, ''), '___') || '\\s*$',
        ''
      ),
      '(?i)(,\\s*)+' || COALESCE(NULLIF(city, ''), '___') || '\\s*$',
      ''
    )) AS street_address
  FROM addr
),
remarks_row AS (
  SELECT
    user_id,
    CONCAT_WS(
      ' | ',
      'Name: ' || full_name,
      CASE WHEN mobile <> '' THEN 'Mobile: ' || mobile END,
      CASE WHEN street_address IS NOT NULL AND street_address <> ''
        THEN 'Address: ' || street_address END,
      CASE WHEN city <> '' THEN 'City: ' || city END,
      CASE WHEN state <> '' THEN 'State: ' || state END,
      CASE WHEN pin_code IS NOT NULL AND pin_code <> ''
        THEN 'PIN: ' || LEFT(pin_code, 6) END,
      'Source: MERGE_TEST_USER_1204'
    ) AS remarks
  FROM street
),
-- Next sequences for BP / RK / SK (avoid colliding with existing numbers)
seq AS (
  SELECT
    COALESCE((
      SELECT MAX(CAST(substring(order_number FROM 'BP(\d+)') AS INT))
      FROM orders WHERE order_number ~* '^BP\d+'
    ), 0) + 1 AS bp_next,
    COALESCE((
      SELECT MAX(CAST(substring(order_number FROM 'RK(\d+)') AS INT))
      FROM orders WHERE order_number ~* '^RK\d+'
    ), 0) + 1 AS rk_next,
    COALESCE((
      SELECT MAX(CAST(substring(order_number FROM 'SK(\d+)') AS INT))
      FROM orders WHERE order_number ~* '^SK\d+'
    ), 0) + 1 AS sk_next
),
ins AS (
  INSERT INTO orders (
    user_id,
    order_number,
    order_type,
    order_source,
    item_name,
    quantity,
    payment_status,
    order_status,
    remarks,
    deleted_from_orders,
    deleted_by_user,
    created_at,
    updated_at
  )
  SELECT
    r.user_id,
    v.order_number,
    v.order_type,
    'PURCHASE',
    v.item_name,
    1,
    'SUCCESS',
    'UNDER_REVIEW',
    r.remarks,
    0,
    0,
    NOW(),
    NOW()
  FROM remarks_row r
  CROSS JOIN seq s
  CROSS JOIN LATERAL (
    VALUES
      (
        'BP' || s.bp_next::text,
        'BIRAVA_PENDANT',
        'Bhirava Pendent'
      ),
      (
        'RK' || s.rk_next::text,
        'RAMAKOTI_BOOKS',
        'Ramakoti Books'
      ),
      (
        'SK' || s.sk_next::text,
        'SHIVAKOTI_BOOKS',
        'Shivakoti Books'
      )
  ) AS v(order_number, order_type, item_name)
  RETURNING id, order_number, order_type, item_name, user_id, remarks
)
SELECT * FROM ins;

COMMIT;

-- Verify
SELECT
  o.id,
  o.order_number,
  o.order_type,
  o.item_name,
  o.order_status,
  o.user_id,
  o.remarks,
  o.created_at
FROM orders o
WHERE o.user_id = 1204
  AND o.remarks LIKE '%MERGE_TEST_USER_1204%'
ORDER BY o.id DESC;
