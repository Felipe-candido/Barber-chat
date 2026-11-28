-- +goose Up
ALTER TABLE public.appointments ADD COLUMN schedule_editor_id UUID,
 ADD FOREIGN KEY(schedule_editor_id,shop_id) REFERENCES public.shop_memberships(user_id,shop_id) ON DELETE RESTRICT;
CREATE INDEX sales_linked_appointment ON public.sales(shop_id,appointment_id) WHERE appointment_id IS NOT NULL;

CREATE TABLE public.appointment_schedule_edits (
    shop_id UUID NOT NULL,
    appointment_id UUID NOT NULL,
    version BIGINT NOT NULL CHECK (version > 1),
    actor_id UUID NOT NULL,
    previous_schedule JSONB NOT NULL,
    new_schedule JSONB NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL CHECK (isfinite(occurred_at)),
    PRIMARY KEY (shop_id,appointment_id,version),
    FOREIGN KEY (shop_id,appointment_id) REFERENCES public.appointments(shop_id,id) ON DELETE RESTRICT,
    FOREIGN KEY (actor_id,shop_id) REFERENCES public.shop_memberships(user_id,shop_id) ON DELETE RESTRICT
);
ALTER TABLE public.appointment_schedule_edits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appointment_schedule_edits FROM PUBLIC;

-- +goose StatementBegin
CREATE FUNCTION public.guard_and_audit_appointment_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
    schedule_columns CONSTANT TEXT[] := ARRAY['service_id','service_name','duration_minutes','price_cents','professional_id','professional_name','starts_at','ends_at'];
    metadata_columns CONSTANT TEXT[] := ARRAY['schedule_editor_id','updated_at','version'];
    previous_schedule JSONB;
    new_schedule JSONB;
BEGIN
    IF OLD.status NOT IN ('scheduled','confirmed') OR OLD.starts_at<=clock_timestamp()
       OR NOT isfinite(NEW.starts_at) OR NOT isfinite(NEW.ends_at)
       OR NEW.starts_at<=clock_timestamp() OR NEW.ends_at-NEW.starts_at<make_interval(mins=>NEW.duration_minutes)
       OR NEW.version<>OLD.version+1 OR NEW.schedule_editor_id IS NULL
       OR NOT isfinite(NEW.updated_at) OR NEW.updated_at<OLD.updated_at
       OR (to_jsonb(OLD)-(schedule_columns||metadata_columns)) IS DISTINCT FROM (to_jsonb(NEW)-(schedule_columns||metadata_columns))
       OR (OLD.service_id=NEW.service_id AND ROW(OLD.service_name,OLD.duration_minutes,OLD.price_cents)
            IS DISTINCT FROM ROW(NEW.service_name,NEW.duration_minutes,NEW.price_cents))
       OR (OLD.professional_id=NEW.professional_id AND OLD.professional_name IS DISTINCT FROM NEW.professional_name)
       OR NOT EXISTS (
          SELECT 1 FROM public.shop_memberships m JOIN public.users u ON u.id=m.user_id AND u.active
          WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.schedule_editor_id AND m.active
            AND (m.role='owner' OR (m.role='barber' AND m.professional_id=OLD.professional_id AND m.professional_id=NEW.professional_id))
       ) THEN
        RAISE EXCEPTION USING ERRCODE='23514', CONSTRAINT='appointment_schedule_edit', MESSAGE='invalid appointment schedule edit';
    END IF;
    SELECT jsonb_object_agg(k,to_jsonb(OLD)->k),jsonb_object_agg(k,to_jsonb(NEW)->k)
      INTO previous_schedule,new_schedule FROM unnest(schedule_columns) AS keys(k);
    IF previous_schedule=new_schedule THEN
        RAISE EXCEPTION USING ERRCODE='23514', CONSTRAINT='appointment_schedule_edit', MESSAGE='schedule did not change';
    END IF;
    INSERT INTO public.appointment_schedule_edits(shop_id,appointment_id,version,actor_id,previous_schedule,new_schedule,occurred_at)
    VALUES(NEW.shop_id,NEW.id,NEW.version,NEW.schedule_editor_id,previous_schedule,new_schedule,NEW.updated_at);
    RETURN NEW;
END $$;

DROP TRIGGER appointment_transition_guard ON public.appointments;
DROP TRIGGER appointment_transition_audit ON public.appointments;
CREATE TRIGGER appointment_transition_guard BEFORE UPDATE ON public.appointments
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.guard_appointment_transition();
CREATE TRIGGER appointment_delete_guard BEFORE DELETE ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_transition();
CREATE TRIGGER appointment_transition_audit AFTER UPDATE ON public.appointments
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.record_appointment_transition();
CREATE TRIGGER appointment_schedule_edit_guard BEFORE UPDATE ON public.appointments
FOR EACH ROW WHEN (OLD.status IS NOT DISTINCT FROM NEW.status) EXECUTE FUNCTION public.guard_and_audit_appointment_schedule();
CREATE TRIGGER appointment_schedule_edits_immutable BEFORE UPDATE OR DELETE ON public.appointment_schedule_edits
FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_event();

CREATE OR REPLACE FUNCTION public.invalidate_appointment_notification_jobs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
    IF NEW.status NOT IN('scheduled','confirmed') OR
       ROW(NEW.starts_at,NEW.ends_at,NEW.professional_id,NEW.customer_id,NEW.service_id)
         IS DISTINCT FROM ROW(OLD.starts_at,OLD.ends_at,OLD.professional_id,OLD.customer_id,OLD.service_id) THEN
      UPDATE public.notification_jobs SET state='invalidated',invalidated_at=clock_timestamp()
      WHERE shop_id=NEW.shop_id AND appointment_id=NEW.id AND state='pending';
    END IF;
    RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION public.guard_and_audit_appointment_schedule() FROM PUBLIC;
DO $$ DECLARE browser_role TEXT; BEGIN
    FOR browser_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
        EXECUTE format('REVOKE ALL ON public.appointment_schedule_edits FROM %I',browser_role);
        EXECUTE format('REVOKE ALL ON FUNCTION public.guard_and_audit_appointment_schedule() FROM %I',browser_role);
    END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM public.appointment_schedule_edits) THEN
        RAISE EXCEPTION 'Cannot remove recorded appointment schedule edits';
    END IF;
END $$;

DROP TRIGGER appointment_schedule_edit_guard ON public.appointments;
DROP TRIGGER appointment_delete_guard ON public.appointments;
DROP TRIGGER appointment_transition_guard ON public.appointments;
DROP TRIGGER appointment_transition_audit ON public.appointments;
CREATE TRIGGER appointment_transition_guard BEFORE UPDATE OR DELETE ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_transition();
CREATE TRIGGER appointment_transition_audit AFTER UPDATE ON public.appointments
FOR EACH ROW EXECUTE FUNCTION public.record_appointment_transition();
DROP FUNCTION public.guard_and_audit_appointment_schedule();
DROP TABLE public.appointment_schedule_edits;
ALTER TABLE public.appointments DROP COLUMN schedule_editor_id;
DROP INDEX public.sales_linked_appointment;

CREATE OR REPLACE FUNCTION public.invalidate_appointment_notification_jobs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
    IF NEW.status NOT IN('scheduled','confirmed') OR
       ROW(NEW.starts_at,NEW.ends_at,NEW.professional_id,NEW.customer_id)
         IS DISTINCT FROM ROW(OLD.starts_at,OLD.ends_at,OLD.professional_id,OLD.customer_id) THEN
      UPDATE public.notification_jobs SET state='invalidated',invalidated_at=clock_timestamp()
      WHERE shop_id=NEW.shop_id AND appointment_id=NEW.id AND state='pending';
    END IF;
    RETURN NULL;
END $$;
-- +goose StatementEnd
