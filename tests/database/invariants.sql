-- Each row identifies a violation. A consistent store returns zero rows.
SELECT 'orphan item' AS violation FROM order_items i LEFT JOIN orders o ON o.id=i.order_id WHERE o.id IS NULL
UNION ALL SELECT 'negative stock' FROM products WHERE stock<0
UNION ALL SELECT 'duplicate order' FROM orders GROUP BY id HAVING COUNT(*)>1
UNION ALL SELECT 'duplicate retry key' FROM idempotency_records GROUP BY user_id,key HAVING COUNT(*)>1
UNION ALL SELECT 'order value' FROM orders o WHERE o.subtotal<>COALESCE(
 (SELECT SUM(price*quantity) FROM order_items WHERE order_id=o.id),0)
 OR o.total<>o.subtotal-o.discount+o.shipping OR o.discount NOT BETWEEN 0 AND o.subtotal
 OR o.shipping<>CASE WHEN o.subtotal-o.discount>=500000 THEN 0 ELSE 20000 END
UNION ALL SELECT 'settlement' FROM orders o LEFT JOIN payment_simulations p ON p.order_id=o.id
 WHERE p.id IS NULL OR p.amount<>o.total OR p.user_id<>o.user_id OR p.outcome<>'success'
UNION ALL SELECT 'decline linked to order' FROM payment_simulations WHERE outcome='decline' AND order_id IS NOT NULL
UNION ALL SELECT 'retry ownership' FROM payment_simulations p LEFT JOIN idempotency_records i ON i.payment_id=p.id
 WHERE i.user_id IS NULL OR p.user_id<>i.user_id;
