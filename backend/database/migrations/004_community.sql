-- TravelSphere · 004 · Community: reviews, favourites, trip plans and suggestions.

CREATE TABLE reviews (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  destination_id  integer     NOT NULL REFERENCES destinations (id) ON DELETE CASCADE,
  user_id         integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  rating          smallint    NOT NULL,
  access_rating   smallint,
  body            text        NOT NULL,
  visited_on      date,
  is_hidden       boolean     NOT NULL DEFAULT false,
  hidden_by       integer     REFERENCES users (id) ON DELETE SET NULL,
  hidden_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reviews_user_destination_key UNIQUE (user_id, destination_id),
  CONSTRAINT reviews_rating_check         CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_access_rating_check  CHECK (access_rating IS NULL OR access_rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_body_check           CHECK (char_length(body) BETWEEN 10 AND 2000)
);
COMMENT ON TABLE reviews IS 'One review per person and destination. Hidden reviews (moderation) are excluded from ratings.';
CREATE TRIGGER reviews_set_updated_at BEFORE UPDATE OF rating, access_rating, body, visited_on ON reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX reviews_destination_idx ON reviews (destination_id, created_at DESC);
CREATE INDEX reviews_created_idx     ON reviews (created_at DESC);

-- Keeps destinations.rating_avg / rating_count in step with the visible reviews.
CREATE FUNCTION refresh_destination_rating() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  target integer;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN NEW.destination_id END,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN OLD.destination_id END]
  LOOP
    CONTINUE WHEN target IS NULL;
    UPDATE destinations d
       SET rating_avg = s.avg, rating_count = s.n
      FROM (SELECT round(avg(rating)::numeric, 2) AS avg, count(*)::int AS n
              FROM reviews WHERE destination_id = target AND NOT is_hidden) s
     WHERE d.id = target;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE TRIGGER reviews_refresh_rating AFTER INSERT OR UPDATE OR DELETE ON reviews
  FOR EACH ROW EXECUTE FUNCTION refresh_destination_rating();

CREATE TABLE favorites (
  user_id         integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  destination_id  integer     NOT NULL REFERENCES destinations (id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, destination_id)
);
CREATE INDEX favorites_destination_idx ON favorites (destination_id);

-- ── Trip plans ───────────────────────────────────────────────────────────────
CREATE TABLE trips (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  share_id     uuid        NOT NULL DEFAULT gen_random_uuid(),
  name         text        NOT NULL,
  notes        text,
  start_date   date,
  travel_mode  text        NOT NULL DEFAULT 'car',
  is_public    boolean     NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trips_share_id_key  UNIQUE (share_id),
  CONSTRAINT trips_name_check    CHECK (char_length(name) BETWEEN 2 AND 120),
  CONSTRAINT trips_mode_check    CHECK (travel_mode IN ('car', 'motorcycle', 'bus', 'bicycle', 'walk'))
);
COMMENT ON COLUMN trips.share_id IS 'Unguessable id for the read-only link of a trip its owner made public.';
CREATE TRIGGER trips_set_updated_at BEFORE UPDATE ON trips FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX trips_user_idx ON trips (user_id, updated_at DESC);

CREATE TABLE trip_stops (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  trip_id         integer     NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  position        integer     NOT NULL,
  day             smallint    NOT NULL DEFAULT 1,
  destination_id  integer     REFERENCES destinations (id) ON DELETE CASCADE,
  facility_id     integer     REFERENCES facilities (id) ON DELETE CASCADE,
  note            text,
  CONSTRAINT trip_stops_position_key UNIQUE (trip_id, position),
  CONSTRAINT trip_stops_day_check    CHECK (day BETWEEN 1 AND 30),
  CONSTRAINT trip_stops_target_check CHECK (num_nonnulls(destination_id, facility_id) = 1)
);
CREATE INDEX trip_stops_destination_idx ON trip_stops (destination_id);
CREATE INDEX trip_stops_facility_idx    ON trip_stops (facility_id);

-- ── Suggestions from the community ───────────────────────────────────────────
CREATE TABLE suggestions (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind            text        NOT NULL,
  status          text        NOT NULL DEFAULT 'submitted',
  title           text        NOT NULL,
  details         text        NOT NULL,
  destination_id  integer     REFERENCES destinations (id) ON DELETE SET NULL,
  latitude        double precision,
  longitude       double precision,
  user_id         integer     REFERENCES users (id) ON DELETE SET NULL,
  response        text,
  reviewed_by     integer     REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT suggestions_kind_check     CHECK (kind IN ('new_place', 'update', 'closure', 'hazard', 'accessibility')),
  CONSTRAINT suggestions_status_check   CHECK (status IN ('submitted', 'accepted', 'rejected')),
  CONSTRAINT suggestions_location_check CHECK (num_nulls(latitude, longitude) IN (0, 2)),
  CONSTRAINT suggestions_latitude_check CHECK (latitude IS NULL OR latitude BETWEEN 4 AND 21.5),
  CONSTRAINT suggestions_longitude_check CHECK (longitude IS NULL OR longitude BETWEEN 114 AND 127),
  CONSTRAINT suggestions_review_check   CHECK (status = 'submitted' OR reviewed_at IS NOT NULL)
);
COMMENT ON TABLE suggestions IS 'New places, corrections, closures, hazards and accessibility information sent in by travellers.';
CREATE TRIGGER suggestions_set_updated_at BEFORE UPDATE ON suggestions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX suggestions_status_idx ON suggestions (status, created_at DESC);
CREATE INDEX suggestions_user_idx   ON suggestions (user_id);
