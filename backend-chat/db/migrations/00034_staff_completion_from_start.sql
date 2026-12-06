-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.guard_appointment_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
    IF TG_OP='DELETE' THEN
        RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_history_immutable',MESSAGE='appointment history cannot be deleted';
    END IF;
    IF (to_jsonb(OLD)-ARRAY['status','version','updated_at','status_source','status_reason','status_actor_id'])
        IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['status','version','updated_at','status_source','status_reason','status_actor_id'])
        OR NEW.version<>OLD.version+1 OR NEW.status=OLD.status OR NOT isfinite(NEW.updated_at)
        OR NEW.updated_at<OLD.updated_at OR length(btrim(NEW.status_reason))=0 THEN
        RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_transition',MESSAGE='transition requires immutable snapshots, version and audit';
    END IF;
    IF NEW.status_source='automatic' THEN
        IF OLD.status NOT IN('scheduled','confirmed') OR NEW.status<>'completed' OR NEW.status_actor_id IS NOT NULL
            OR NEW.updated_at<OLD.ends_at OR OLD.ends_at>clock_timestamp()
            OR NOT EXISTS(SELECT 1 FROM public.appointment_completion_policy WHERE id AND OLD.ends_at>=activated_at) THEN
            RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_automatic_completion',MESSAGE='only eligible ended appointments may complete automatically';
        END IF;
    ELSIF NEW.status_source='public' THEN
        IF OLD.status NOT IN('scheduled','confirmed') OR NEW.status<>'cancelled' OR NEW.status_actor_id IS NOT NULL OR NEW.updated_at>=OLD.starts_at THEN
            RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_public_cancellation',MESSAGE='public cancellation must precede start';
        END IF;
    ELSIF NEW.status_source='staff' THEN
        IF NEW.status_actor_id IS NULL OR NEW.status NOT IN('completed','no_show','cancelled')
                OR (NEW.status IN ('completed','no_show') AND (NEW.updated_at<OLD.starts_at OR clock_timestamp()<OLD.starts_at)) THEN
            RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_staff_transition',MESSAGE='staff transition is invalid for this time or state';
        END IF;
    ELSE
        RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_transition_source',MESSAGE='status changes require a trusted source';
    END IF;
    RETURN NEW;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION public.guard_appointment_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
    IF TG_OP='DELETE' THEN
        RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_history_immutable',MESSAGE='appointment history cannot be deleted';
    END IF;
    IF (to_jsonb(OLD)-ARRAY['status','version','updated_at','status_source','status_reason','status_actor_id'])
        IS DISTINCT FROM (to_jsonb(NEW)-ARRAY['status','version','updated_at','status_source','status_reason','status_actor_id'])
        OR NEW.version<>OLD.version+1 OR NEW.status=OLD.status OR NOT isfinite(NEW.updated_at)
        OR NEW.updated_at<OLD.updated_at OR length(btrim(NEW.status_reason))=0 THEN
        RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_transition',MESSAGE='transition requires immutable snapshots, version and audit';
    END IF;
    IF NEW.status_source='automatic' THEN
        IF OLD.status NOT IN('scheduled','confirmed') OR NEW.status<>'completed' OR NEW.status_actor_id IS NOT NULL
            OR NEW.updated_at<OLD.ends_at OR OLD.ends_at>clock_timestamp()
            OR NOT EXISTS(SELECT 1 FROM public.appointment_completion_policy WHERE id AND OLD.ends_at>=activated_at) THEN
            RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_automatic_completion',MESSAGE='only eligible ended appointments may complete automatically';
        END IF;
    ELSIF NEW.status_source='public' THEN
        IF OLD.status NOT IN('scheduled','confirmed') OR NEW.status<>'cancelled' OR NEW.status_actor_id IS NOT NULL OR NEW.updated_at>=OLD.starts_at THEN
            RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_public_cancellation',MESSAGE='public cancellation must precede start';
        END IF;
    ELSIF NEW.status_source='staff' THEN
        IF NEW.status_actor_id IS NULL OR NEW.status NOT IN('completed','no_show','cancelled')
            OR (NEW.status='completed' AND NEW.updated_at<OLD.ends_at)
            OR (NEW.status='no_show' AND NEW.updated_at<OLD.starts_at) THEN
            RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_staff_transition',MESSAGE='staff transition is invalid for this time or state';
        END IF;
    ELSE
        RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='appointment_transition_source',MESSAGE='status changes require a trusted source';
    END IF;
    RETURN NEW;
END $$;
-- +goose StatementEnd
