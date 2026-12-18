-- name: CountShopContacts :one
SELECT count(*)::bigint FROM customers WHERE shop_id=$1;

-- name: HasSendingWhatsAppAnnouncement :one
SELECT EXISTS(SELECT 1 FROM whatsapp_announcements WHERE shop_id=$1 AND state='sending')::boolean;

-- name: CreateWhatsAppAnnouncement :exec
INSERT INTO whatsapp_announcements(id,shop_id,created_by,body,state,created_at) VALUES($1,$2,$3,$4,'sending',clock_timestamp());

-- name: AddAllWhatsAppAnnouncementRecipients :execrows
INSERT INTO whatsapp_announcement_recipients(announcement_id,shop_id,customer_id)
SELECT $1,c.shop_id,c.id FROM customers c WHERE c.shop_id=$2;

-- name: AddSelectedWhatsAppAnnouncementRecipients :execrows
INSERT INTO whatsapp_announcement_recipients(announcement_id,shop_id,customer_id)
SELECT $1,c.shop_id,c.id FROM customers c WHERE c.shop_id=$2 AND c.id=ANY($3::uuid[]);

-- name: ListWhatsAppAnnouncements :many
SELECT a.id,a.body,a.state,a.created_at,a.finished_at,
    count(r.customer_id)::bigint AS total,
    (count(*) FILTER (WHERE r.state='sent'))::bigint AS sent,
    (count(*) FILTER (WHERE r.state IN ('failed','uncertain')))::bigint AS failed,
    (count(*) FILTER (WHERE r.state IN ('pending','sending')))::bigint AS pending,
    (count(*) FILTER (WHERE r.state='canceled'))::bigint AS canceled
FROM whatsapp_announcements a LEFT JOIN whatsapp_announcement_recipients r ON r.shop_id=a.shop_id AND r.announcement_id=a.id
WHERE a.shop_id=$1 GROUP BY a.id ORDER BY a.created_at DESC,a.id DESC LIMIT 10;

-- name: CancelWhatsAppAnnouncement :execrows
UPDATE whatsapp_announcements SET state='canceled',finished_at=clock_timestamp() WHERE shop_id=$1 AND id=$2 AND state='sending';

-- name: CancelPendingWhatsAppAnnouncementRecipients :exec
UPDATE whatsapp_announcement_recipients SET state='canceled' WHERE shop_id=$1 AND announcement_id=$2 AND state='pending';

-- name: RecoverStaleWhatsAppAnnouncementSends :execrows
UPDATE whatsapp_announcement_recipients SET state='uncertain',reason='interrupted'
WHERE state='sending' AND attempted_at < clock_timestamp()-interval '5 minutes';

-- name: CompleteFinishedWhatsAppAnnouncements :execrows
UPDATE whatsapp_announcements a SET state='completed',finished_at=clock_timestamp()
WHERE a.state='sending' AND NOT EXISTS(SELECT 1 FROM whatsapp_announcement_recipients r
    WHERE r.shop_id=a.shop_id AND r.announcement_id=a.id AND r.state IN ('pending','sending'));

-- name: ClaimNextWhatsAppAnnouncementRecipient :one
SELECT r.announcement_id,r.shop_id,r.customer_id,a.body,s.name AS shop_name,c.first_name,c.phone_e164,w.instance_name
FROM whatsapp_announcement_recipients r
JOIN whatsapp_announcements a ON a.shop_id=r.shop_id AND a.id=r.announcement_id AND a.state='sending'
JOIN shops s ON s.id=r.shop_id
JOIN customers c ON c.shop_id=r.shop_id AND c.id=r.customer_id
JOIN shop_whatsapp_connections w ON w.shop_id=r.shop_id AND w.state='connected' AND w.desired_connected
WHERE r.state='pending'
  AND NOT EXISTS(SELECT 1 FROM whatsapp_announcement_recipients p WHERE p.shop_id=r.shop_id
      AND p.attempted_at > clock_timestamp()-make_interval(secs => sqlc.arg(min_gap_seconds)::double precision))
  AND (SELECT count(*) FROM whatsapp_announcement_recipients d WHERE d.shop_id=r.shop_id AND d.state<>'pending'
      AND d.attempted_at > clock_timestamp()-interval '24 hours') < sqlc.arg(daily_limit)::bigint
ORDER BY a.created_at,r.customer_id
LIMIT 1 FOR UPDATE OF r SKIP LOCKED;

-- name: StartWhatsAppAnnouncementRecipient :execrows
UPDATE whatsapp_announcement_recipients SET state='sending',attempt_id=$3,attempted_at=clock_timestamp(),reason=''
WHERE announcement_id=$1 AND customer_id=$2 AND state='pending';

-- name: FinishWhatsAppAnnouncementRecipient :execrows
UPDATE whatsapp_announcement_recipients SET state=$4,reason=$5
WHERE announcement_id=$1 AND customer_id=$2 AND attempt_id=$3 AND state='sending';
