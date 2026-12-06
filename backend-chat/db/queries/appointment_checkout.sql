-- name: ListCheckoutSales :many
SELECT s.id,s.status,s.total_cents,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('name',i.product_name_snapshot,
      'quantity',i.quantity,'total_cents',i.line_total_cents) ORDER BY i.product_name_snapshot,i.id)
      FROM public.sale_items i WHERE i.shop_id=s.shop_id AND i.sale_id=s.id),'[]'::jsonb)::jsonb AS items
FROM public.sales s
WHERE s.shop_id=$1 AND s.appointment_id=$2 ORDER BY s.sold_at,s.id FOR SHARE OF s;

-- name: ListCheckoutEntries :many
SELECT revision,actor_id,key_digest,fingerprint,tip_cents,transfers,created_at
FROM public.appointment_checkout_entries
WHERE shop_id=$1 AND appointment_id=$2 ORDER BY revision;

-- name: InsertCheckoutEntry :exec
INSERT INTO public.appointment_checkout_entries
    (shop_id,appointment_id,revision,actor_id,key_digest,fingerprint,tip_cents,transfers)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8);
