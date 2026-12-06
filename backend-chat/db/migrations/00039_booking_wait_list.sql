-- +goose Up
CREATE TABLE public.booking_wait_list (
    id UUID PRIMARY KEY,
    shop_id UUID NOT NULL,
    professional_id UUID NOT NULL,
    service_id UUID NOT NULL,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    phone_e164 TEXT NOT NULL,
    preferred_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    removed_at TIMESTAMPTZ,
    appointment_id UUID,
    FOREIGN KEY (shop_id,professional_id) REFERENCES public.professionals(shop_id,id) ON DELETE RESTRICT,
    FOREIGN KEY (shop_id,service_id) REFERENCES public.services(shop_id,id) ON DELETE RESTRICT,
    FOREIGN KEY (shop_id,appointment_id) REFERENCES public.appointments(shop_id,id) ON DELETE RESTRICT
);
CREATE INDEX booking_wait_list_fifo ON public.booking_wait_list(shop_id,created_at,id)
WHERE removed_at IS NULL AND appointment_id IS NULL;
ALTER TABLE public.booking_wait_list ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_wait_list FROM PUBLIC;
-- +goose StatementBegin
DO $$ DECLARE member TEXT; BEGIN
 FOR member IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
  EXECUTE format('REVOKE ALL ON public.booking_wait_list FROM %I',member);
 END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT FROM public.booking_wait_list) THEN RAISE EXCEPTION 'Cannot remove wait list history'; END IF;
END $$;
-- +goose StatementEnd
DROP TABLE public.booking_wait_list;
