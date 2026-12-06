-- +goose Up
ALTER TABLE public.shop_notification_settings
    ADD COLUMN message_templates jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(message_templates) = 'object' AND octet_length(message_templates::text) <= 6144);

-- +goose Down
ALTER TABLE public.shop_notification_settings DROP COLUMN message_templates;
