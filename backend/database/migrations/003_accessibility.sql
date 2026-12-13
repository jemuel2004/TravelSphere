-- TravelSphere · 003 · Accessibility: the facility network and on-site assessments.
--
-- Facilities are the points accessibility is measured against: gateways (airports, seaports, bus terminals), hospitals,
-- police stations and tourist information centres. An accessibility assessment records what an assessor found on site:
-- the last-mile road, the effort needed, visitor facilities and features for persons with disability (PWD).
-- The score itself is computed by the API (shared/accessibility.ts) and stored on destinations.

CREATE TABLE facilities (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text        NOT NULL,
  kind          text        NOT NULL,
  code          text,
  latitude      double precision NOT NULL,
  longitude     double precision NOT NULL,
  province      text,
  municipality  text,
  notes         text,
  is_active     boolean     NOT NULL DEFAULT true,
  created_by    integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT facilities_kind_name_key  UNIQUE (kind, name),
  CONSTRAINT facilities_kind_code_key  UNIQUE (kind, code),
  CONSTRAINT facilities_kind_check     CHECK (kind IN ('airport', 'seaport', 'terminal', 'hospital', 'police', 'tourist_center')),
  CONSTRAINT facilities_code_check     CHECK (code IS NULL OR code ~ '^[A-Z0-9-]{1,10}$'),
  CONSTRAINT facilities_latitude_check CHECK (latitude BETWEEN 4 AND 21.5),
  CONSTRAINT facilities_longitude_check CHECK (longitude BETWEEN 114 AND 127)
);
COMMENT ON TABLE facilities IS 'Transport gateways and services used to measure how accessible destinations are. Inactive ones are ignored.';
CREATE TRIGGER facilities_set_updated_at BEFORE UPDATE ON facilities FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX facilities_location_gist ON facilities USING gist (point(longitude, latitude));
CREATE INDEX facilities_kind_idx      ON facilities (kind) WHERE is_active;

CREATE TABLE accessibility_assessments (
  id                 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  destination_id     integer     NOT NULL REFERENCES destinations (id) ON DELETE CASCADE,
  assessed_on        date        NOT NULL,
  road_access        text        NOT NULL,
  effort             text        NOT NULL,
  last_mile_minutes  integer,
  public_transport   boolean     NOT NULL DEFAULT false,
  facilities         text[]      NOT NULL DEFAULT '{}',
  pwd_features       text[]      NOT NULL DEFAULT '{}',
  closed_months      smallint[]  NOT NULL DEFAULT '{}',
  seasonal_notes     text,
  notes              text,
  assessed_by        integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accessibility_assessments_road_check     CHECK (road_access IN ('paved', 'gravel', 'unpaved', 'boat_only', 'trail_only')),
  CONSTRAINT accessibility_assessments_effort_check   CHECK (effort IN ('easy', 'moderate', 'difficult', 'strenuous')),
  CONSTRAINT accessibility_assessments_minutes_check  CHECK (last_mile_minutes IS NULL OR last_mile_minutes BETWEEN 0 AND 720),
  CONSTRAINT accessibility_assessments_date_check     CHECK (assessed_on >= DATE '1990-01-01'),
  CONSTRAINT accessibility_assessments_facilities_check CHECK (facilities <@ ARRAY[
    'parking', 'restrooms', 'drinking_water', 'food', 'lodging', 'mobile_signal', 'tourist_info', 'first_aid']::text[]),
  CONSTRAINT accessibility_assessments_pwd_check      CHECK (pwd_features <@ ARRAY[
    'wheelchair_paths', 'ramps', 'accessible_restrooms', 'pwd_parking', 'handrails', 'tactile_signage', 'assistance',
    'rest_areas']::text[]),
  CONSTRAINT accessibility_assessments_closed_check   CHECK (closed_months <@ ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]::smallint[])
);
COMMENT ON TABLE accessibility_assessments IS 'On-site accessibility assessments. The latest one (by date) feeds the destination''s score.';
CREATE TRIGGER accessibility_assessments_set_updated_at BEFORE UPDATE ON accessibility_assessments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX accessibility_assessments_destination_idx ON accessibility_assessments (destination_id, assessed_on DESC, id DESC);
