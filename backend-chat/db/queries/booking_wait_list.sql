-- name: ListBookingWaitList :many
SELECT w.*,s.name AS service_name,p.name AS professional_name
FROM public.booking_wait_list w
JOIN public.services s ON s.shop_id=w.shop_id AND s.id=w.service_id
JOIN public.professionals p ON p.shop_id=w.shop_id AND p.id=w.professional_id
WHERE w.shop_id=sqlc.arg(shop_id)
  AND (sqlc.narg(professional)::uuid IS NULL OR w.professional_id=sqlc.narg(professional))
  AND w.removed_at IS NULL AND w.appointment_id IS NULL
ORDER BY w.created_at,w.id LIMIT 100;

-- name: InsertBookingWait :execrows
INSERT INTO public.booking_wait_list(id,shop_id,professional_id,service_id,first_name,last_name,phone_e164,preferred_date)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING;

-- name: ReadBookingWait :one
SELECT * FROM public.booking_wait_list WHERE shop_id=$1 AND id=$2;

-- name: RemoveBookingWait :exec
UPDATE public.booking_wait_list SET removed_at=clock_timestamp()
WHERE shop_id=$1 AND id=$2 AND professional_id=$3 AND removed_at IS NULL AND appointment_id IS NULL;

-- name: FulfillBookingWait :execrows
UPDATE public.booking_wait_list SET appointment_id=sqlc.arg(appointment)
WHERE shop_id=sqlc.arg(shop_id) AND id=sqlc.arg(wait_id) AND professional_id=sqlc.arg(professional_id)
  AND service_id=sqlc.arg(service_id) AND phone_e164=sqlc.arg(phone)
  AND removed_at IS NULL AND appointment_id IS NULL;
