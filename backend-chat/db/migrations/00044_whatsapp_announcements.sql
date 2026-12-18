-- +goose Up
-- Full message bodies (confirmation and reminder) are stored with the templates.
ALTER TABLE public.shop_notification_settings DROP CONSTRAINT shop_notification_settings_message_templates_check,
    ADD CONSTRAINT shop_notification_settings_message_templates_check
    CHECK (jsonb_typeof(message_templates) = 'object' AND octet_length(message_templates::text) <= 16384);

-- An announcement is an owner-written notice sent from the shop's WhatsApp to
-- chosen contacts, one at a time and slowly, by the notification worker.
CREATE TABLE public.whatsapp_announcements (
    id UUID PRIMARY KEY,
    shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
    created_by UUID NOT NULL,
    body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
    state VARCHAR(16) NOT NULL DEFAULT 'sending' CHECK (state IN ('sending', 'completed', 'canceled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now() CHECK (isfinite(created_at)),
    finished_at TIMESTAMPTZ CHECK (isfinite(finished_at)),
    UNIQUE (shop_id, id),
    CHECK ((state = 'sending') = (finished_at IS NULL))
);
-- One announcement in progress per shop keeps pacing simple and predictable.
CREATE UNIQUE INDEX whatsapp_announcements_one_sending ON public.whatsapp_announcements(shop_id) WHERE state = 'sending';
CREATE INDEX whatsapp_announcements_history ON public.whatsapp_announcements(shop_id, created_at DESC, id DESC);

CREATE TABLE public.whatsapp_announcement_recipients (
    announcement_id UUID NOT NULL,
    shop_id UUID NOT NULL,
    customer_id UUID NOT NULL,
    state VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sending', 'sent', 'failed', 'uncertain', 'canceled')),
    attempt_id UUID UNIQUE,
    attempted_at TIMESTAMPTZ CHECK (isfinite(attempted_at)),
    reason VARCHAR(40) NOT NULL DEFAULT '',
    PRIMARY KEY (announcement_id, customer_id),
    FOREIGN KEY (shop_id, announcement_id) REFERENCES public.whatsapp_announcements(shop_id, id) ON DELETE CASCADE,
    FOREIGN KEY (shop_id, customer_id) REFERENCES public.customers(shop_id, id) ON DELETE CASCADE,
    CHECK (state IN ('pending', 'canceled') OR (attempt_id IS NOT NULL AND attempted_at IS NOT NULL))
);
CREATE INDEX whatsapp_announcement_recipients_work ON public.whatsapp_announcement_recipients(shop_id, state) WHERE state IN ('pending', 'sending');
CREATE INDEX whatsapp_announcement_recipients_pacing ON public.whatsapp_announcement_recipients(shop_id, attempted_at) WHERE attempted_at IS NOT NULL;

-- +goose StatementBegin
DO $$ DECLARE table_name TEXT; browser_role TEXT; BEGIN
    FOREACH table_name IN ARRAY ARRAY['whatsapp_announcements','whatsapp_announcement_recipients'] LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',table_name);
      FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN('anon','authenticated') LOOP
        EXECUTE format('REVOKE ALL ON public.%I FROM %I',table_name,browser_role);
      END LOOP;
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.shop_notification_settings WHERE octet_length(message_templates::text) > 6144) THEN
  RAISE EXCEPTION 'Rollback requires message templates within the previous size limit';
 END IF;
END $$;
-- +goose StatementEnd
DROP TABLE public.whatsapp_announcement_recipients;
DROP TABLE public.whatsapp_announcements;
ALTER TABLE public.shop_notification_settings DROP CONSTRAINT shop_notification_settings_message_templates_check,
    ADD CONSTRAINT shop_notification_settings_message_templates_check
    CHECK (jsonb_typeof(message_templates) = 'object' AND octet_length(message_templates::text) <= 6144);
