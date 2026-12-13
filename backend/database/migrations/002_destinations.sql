-- TravelSphere · 002 · Tourism destinations and their photos.
--
-- A destination moves through the publishing workflow draft → published → unpublished; only published ones are shown
-- on the public site. Its accessibility score is derived data: the API recomputes it (shared/accessibility.ts) whenever
-- the location, the facility network or the latest on-site assessment changes. Ratings are kept current by a trigger
-- on reviews (004).

CREATE TABLE destinations (
  id                  integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug                text        NOT NULL,
  name                text        NOT NULL,
  category            text        NOT NULL,
  summary             text        NOT NULL,
  description         text,
  region_code         text        NOT NULL,
  province            text        NOT NULL,
  municipality        text        NOT NULL,
  address             text,
  latitude            double precision NOT NULL,
  longitude           double precision NOT NULL,
  best_months         smallint[]  NOT NULL DEFAULT '{}',
  activities          text[]      NOT NULL DEFAULT '{}',
  entrance_fee        numeric(10, 2),
  fee_notes           text,
  opening_hours       text,
  contact_phone       text,
  website             text,
  travel_tips         text,
  -- Derived: accessibility index (0–100), grade A–E, its components and the distances it was computed from.
  access_score        numeric(5, 1),
  access_grade        text,
  access_components   jsonb       NOT NULL DEFAULT '{}'::jsonb,
  access_inputs       jsonb       NOT NULL DEFAULT '{}'::jsonb,
  access_provisional  boolean     NOT NULL DEFAULT true,
  access_computed_at  timestamptz,
  -- Derived: average of the visible reviews.
  rating_avg          numeric(3, 2),
  rating_count        integer     NOT NULL DEFAULT 0,
  status              text        NOT NULL DEFAULT 'draft',
  published_at        timestamptz,
  published_by        integer     REFERENCES users (id) ON DELETE SET NULL,
  created_by          integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT destinations_slug_key              UNIQUE (slug),
  CONSTRAINT destinations_name_municipality_key UNIQUE (name, municipality, province),
  CONSTRAINT destinations_slug_check            CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT destinations_name_check            CHECK (char_length(name) BETWEEN 3 AND 140),
  CONSTRAINT destinations_category_check        CHECK (category IN (
    'beach', 'island', 'dive_site', 'mountain', 'waterfall', 'lake_river', 'cave', 'nature_park', 'viewpoint',
    'heritage', 'church', 'museum', 'city_landmark', 'agri_eco')),
  CONSTRAINT destinations_region_check          CHECK (region_code IN (
    'NCR', 'CAR', 'I', 'II', 'III', 'IV-A', 'MIMAROPA', 'V', 'VI', 'NIR', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'BARMM')),
  CONSTRAINT destinations_latitude_check        CHECK (latitude BETWEEN 4 AND 21.5),
  CONSTRAINT destinations_longitude_check       CHECK (longitude BETWEEN 114 AND 127),
  CONSTRAINT destinations_best_months_check     CHECK (best_months <@ ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]::smallint[]),
  CONSTRAINT destinations_activities_check      CHECK (activities <@ ARRAY[
    'swimming', 'snorkeling', 'diving', 'island_hopping', 'surfing', 'kayaking', 'hiking', 'camping', 'canyoneering',
    'caving', 'rafting', 'biking', 'ziplining', 'wildlife', 'birdwatching', 'photography', 'sightseeing',
    'sunset_viewing', 'heritage_walk', 'pilgrimage', 'museum_visit', 'food_trip', 'shopping', 'farm_tour']::text[]),
  CONSTRAINT destinations_fee_check             CHECK (entrance_fee IS NULL OR entrance_fee >= 0),
  CONSTRAINT destinations_website_check         CHECK (website IS NULL OR website ~ '^https?://'),
  CONSTRAINT destinations_access_score_check    CHECK (access_score IS NULL OR access_score BETWEEN 0 AND 100),
  CONSTRAINT destinations_access_grade_check    CHECK (access_grade IS NULL OR access_grade IN ('A', 'B', 'C', 'D', 'E')),
  CONSTRAINT destinations_rating_check          CHECK (rating_avg IS NULL OR rating_avg BETWEEN 1 AND 5),
  CONSTRAINT destinations_status_check          CHECK (status IN ('draft', 'published', 'unpublished'))
);
COMMENT ON TABLE destinations IS 'Tourism destinations. Only status = published rows are shown on the public site.';
COMMENT ON COLUMN destinations.best_months IS 'Months (1–12) when the destination is at its best.';
COMMENT ON COLUMN destinations.access_inputs IS 'Distances (metres) and ids of the nearest airport, port/terminal and hospital used for the score.';

-- updated_at follows the content only – recomputed scores and ratings do not count as an edit.
CREATE TRIGGER destinations_set_updated_at
  BEFORE UPDATE OF slug, name, category, summary, description, region_code, province, municipality, address, latitude,
                   longitude, best_months, activities, entrance_fee, fee_notes, opening_hours, contact_phone, website,
                   travel_tips
  ON destinations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX destinations_location_gist ON destinations USING gist (point(longitude, latitude));
CREATE INDEX destinations_name_trgm     ON destinations USING gin (name gin_trgm_ops);
CREATE INDEX destinations_status_idx    ON destinations (status, category);
CREATE INDEX destinations_region_idx    ON destinations (region_code, province);

CREATE TABLE photos (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  destination_id  integer     NOT NULL REFERENCES destinations (id) ON DELETE CASCADE,
  file_key        text        NOT NULL,
  thumb_key       text        NOT NULL,
  width           integer     NOT NULL CHECK (width > 0),
  height          integer     NOT NULL CHECK (height > 0),
  bytes           integer     NOT NULL CHECK (bytes >= 0),
  caption         text,
  credit          text,
  position        integer     NOT NULL DEFAULT 0,
  uploaded_by     integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT photos_file_key_key  UNIQUE (file_key),
  CONSTRAINT photos_thumb_key_key UNIQUE (thumb_key)
);
COMMENT ON TABLE photos IS 'Destination photos (WebP, metadata removed). The one with the lowest position is the cover.';
CREATE INDEX photos_destination_idx ON photos (destination_id, position, id);
