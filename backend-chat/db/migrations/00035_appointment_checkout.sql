-- +goose Up
CREATE TABLE public.appointment_checkout_entries (
    shop_id UUID NOT NULL,
    appointment_id UUID NOT NULL,
    revision INTEGER NOT NULL CHECK (revision > 0),
    actor_id UUID NOT NULL,
    key_digest BYTEA NOT NULL CHECK (octet_length(key_digest)=32),
    fingerprint BYTEA NOT NULL CHECK (octet_length(fingerprint)=32),
    tip_cents BIGINT NOT NULL CHECK (tip_cents BETWEEN 0 AND 9007199254740991),
    transfers JSONB NOT NULL CHECK (jsonb_typeof(transfers)='array' AND jsonb_array_length(transfers)<=12),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (shop_id,appointment_id,revision),
    UNIQUE (shop_id,appointment_id,actor_id,key_digest),
    FOREIGN KEY (shop_id,appointment_id) REFERENCES public.appointments(shop_id,id) ON DELETE RESTRICT,
    FOREIGN KEY (actor_id,shop_id) REFERENCES public.shop_memberships(user_id,shop_id) ON DELETE RESTRICT
);
ALTER TABLE public.appointment_checkout_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appointment_checkout_entries FROM PUBLIC;
CREATE TRIGGER appointment_checkout_immutable BEFORE UPDATE OR DELETE ON public.appointment_checkout_entries
FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_event();
-- +goose StatementBegin
DO $$ DECLARE member TEXT; BEGIN
  FOR member IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON public.appointment_checkout_entries FROM %I', member);
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT FROM public.appointment_checkout_entries) THEN
    RAISE EXCEPTION 'Cannot remove recorded checkout entries';
  END IF;
END $$;
-- +goose StatementEnd
DROP TABLE public.appointment_checkout_entries;
