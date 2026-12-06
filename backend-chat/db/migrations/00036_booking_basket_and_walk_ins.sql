-- +goose Up
CREATE TABLE public.booking_service_items (
    shop_id UUID NOT NULL,
    appointment_id UUID NOT NULL,
    position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 8),
    service_id UUID NOT NULL,
    service_name TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
    price_cents BIGINT NOT NULL CHECK (price_cents BETWEEN 0 AND 9007199254740991),
    PRIMARY KEY (shop_id,appointment_id,position),
    FOREIGN KEY (shop_id,appointment_id) REFERENCES public.appointments(shop_id,id) ON DELETE RESTRICT,
    FOREIGN KEY (shop_id,service_id) REFERENCES public.services(shop_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.booking_walk_ins (
    shop_id UUID NOT NULL,
    appointment_id UUID NOT NULL,
    authorized_by UUID NOT NULL,
    reason VARCHAR(300) NOT NULL CHECK (length(btrim(reason))>0 AND reason !~ '[[:cntrl:]]'),
    PRIMARY KEY (shop_id,appointment_id),
    FOREIGN KEY (shop_id,appointment_id) REFERENCES public.appointments(shop_id,id) ON DELETE RESTRICT,
    FOREIGN KEY (authorized_by,shop_id) REFERENCES public.shop_memberships(user_id,shop_id) ON DELETE RESTRICT
);
ALTER TABLE public.booking_service_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_walk_ins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_service_items,public.booking_walk_ins FROM PUBLIC;
CREATE TRIGGER booking_service_items_immutable BEFORE UPDATE OR DELETE ON public.booking_service_items
FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_event();
CREATE TRIGGER booking_walk_in_immutable BEFORE UPDATE OR DELETE ON public.booking_walk_ins
FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_event();
-- +goose StatementBegin
DO $$ DECLARE member TEXT; BEGIN
  FOR member IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON public.booking_service_items,public.booking_walk_ins FROM %I', member);
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  IF EXISTS (SELECT FROM public.booking_service_items) OR EXISTS (SELECT FROM public.booking_walk_ins) THEN
    RAISE EXCEPTION 'Cannot remove booking service snapshots or walk-in authorizations';
  END IF;
END $$;
-- +goose StatementEnd
DROP TABLE public.booking_walk_ins,public.booking_service_items;
