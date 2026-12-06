-- name: GetBookingNotificationPolicy :one
SELECT enabled,reminder_lead_minutes,version,delivery_mode,message_templates FROM shop_notification_settings WHERE shop_id=$1 FOR SHARE;

-- name: InsertBookingNotificationPlan :exec
INSERT INTO appointment_notification_plans(shop_id,appointment_id,schedule_generation,policy_version,
    skip_reason,reminder_skip_reason,payload_version,payload_key_id,encrypted_payload,payload_expires_at,created_at)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11);

-- name: InsertBookingNotificationJob :exec
INSERT INTO notification_jobs(id,shop_id,appointment_id,schedule_generation,kind,due_at,expires_at,dispatch_mode)
VALUES($1,$2,$3,$4,$5,$6,$7,$8);

-- name: CreateNotificationPolicy :execrows
INSERT INTO shop_notification_settings(shop_id,enabled,reminder_lead_minutes,delivery_mode,message_templates)
VALUES($1,$2,$3,$4,COALESCE(sqlc.narg(message_templates)::jsonb,'{}'::jsonb)) ON CONFLICT(shop_id) DO NOTHING;

-- name: UpdateNotificationPolicy :execrows
UPDATE shop_notification_settings SET enabled=$2,reminder_lead_minutes=$3,delivery_mode=$4,version=version+1,updated_at=clock_timestamp(),
    message_templates=COALESCE(sqlc.narg(message_templates)::jsonb,message_templates)
WHERE shop_id=$1 AND version=$5;

-- name: ListShopNotificationDashboard :many
SELECT j.appointment_id,j.kind,j.due_at,j.dispatch_mode,
    (CASE WHEN j.delivery_state='ready' AND j.expires_at<=statement_timestamp() THEN 'expired'
          WHEN j.delivery_state='sending' AND j.delivery_lease_until<=statement_timestamp() THEN 'unknown'
          WHEN j.delivery_state='leased' AND j.delivery_lease_until<=statement_timestamp() THEN 'ready'
          ELSE j.delivery_state END)::text AS status,
    COALESCE(j.delivery_reason,'')::text AS reason
FROM notification_jobs j
JOIN appointments a ON a.shop_id=j.shop_id AND a.id=j.appointment_id AND a.schedule_generation=j.schedule_generation
WHERE j.shop_id=$1 AND j.state='pending'
  AND j.delivery_state IN ('ready','leased','sending','failed','unknown','expired')
  AND (j.expires_at > statement_timestamp()-interval '7 days')
ORDER BY CASE WHEN j.delivery_state IN ('failed','unknown','expired') THEN 0 ELSE 1 END,
    abs(extract(epoch FROM j.due_at-statement_timestamp())),j.id
LIMIT 50;

-- name: FindAppointmentNotificationJobs :many
SELECT DISTINCT ON (j.kind) j.id,j.kind,j.delivery_state,j.delivery_reason,j.delivery_lease_until,j.dispatch_mode,j.due_at,j.expires_at,j.state,
 COALESCE((SELECT a.receipt_state FROM notification_attempts a WHERE a.shop_id=j.shop_id AND a.job_id=j.id ORDER BY a.attempt_number DESC LIMIT 1),0)::smallint AS receipt_state
FROM notification_jobs j WHERE j.shop_id=$1 AND j.appointment_id=$2 ORDER BY j.kind,j.schedule_generation DESC;

-- name: FindRescheduleNotificationPayload :one
SELECT p.schedule_generation,p.payload_version,p.payload_key_id,p.encrypted_payload,p.payload_expires_at,c.phone_e164
FROM public.customer_booking_message_permissions permission
JOIN public.customers c ON c.shop_id=permission.shop_id AND c.id=permission.customer_id
JOIN LATERAL (
    SELECT schedule_generation,payload_version,payload_key_id,encrypted_payload,payload_expires_at
    FROM public.appointment_notification_plans
    WHERE shop_id=permission.shop_id AND appointment_id=permission.appointment_id
      AND encrypted_payload IS NOT NULL AND payload_expires_at>clock_timestamp()
    ORDER BY schedule_generation DESC LIMIT 1
) p ON TRUE
WHERE permission.shop_id=$1 AND permission.appointment_id=$2 AND permission.allowed AND permission.revoked_at IS NULL
FOR SHARE OF permission,c;
