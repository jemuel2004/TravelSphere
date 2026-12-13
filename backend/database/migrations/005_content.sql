-- TravelSphere · 005 · Travel guides, festivals and events, and GIS map layers (imported GeoJSON).
-- All three follow the publishing workflow draft → published → unpublished.

CREATE TABLE articles (
  id                integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug              text        NOT NULL,
  title             text        NOT NULL,
  summary           text        NOT NULL,
  body              text        NOT NULL,
  category          text        NOT NULL,
  destination_id    integer     REFERENCES destinations (id) ON DELETE SET NULL,
  cover_key         text,
  cover_thumb_key   text,
  cover_width       integer,
  cover_height      integer,
  cover_alt         text,
  cover_credit      text,
  cover_source_url  text,
  status            text        NOT NULL DEFAULT 'draft',
  published_at      timestamptz,
  published_by      integer     REFERENCES users (id) ON DELETE SET NULL,
  author_id         integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT articles_slug_key       UNIQUE (slug),
  CONSTRAINT articles_slug_check     CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT articles_category_check CHECK (category IN ('guide', 'advisory', 'culture', 'food', 'news')),
  CONSTRAINT articles_status_check   CHECK (status IN ('draft', 'published', 'unpublished')),
  -- The stored files and their size come together, and the details only describe a picture that exists.
  CONSTRAINT articles_cover_files_check   CHECK (num_nulls(cover_key, cover_thumb_key, cover_width, cover_height) IN (0, 4)),
  CONSTRAINT articles_cover_details_check CHECK (cover_key IS NOT NULL OR num_nulls(cover_alt, cover_credit, cover_source_url) = 3),
  CONSTRAINT articles_cover_size_check    CHECK (cover_width > 0 AND cover_height > 0),
  CONSTRAINT articles_cover_source_check  CHECK (cover_source_url ~ '^https?://')
);
COMMENT ON COLUMN articles.body IS 'Markdown. Rendered with raw HTML disabled.';
CREATE TRIGGER articles_set_updated_at BEFORE UPDATE ON articles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX articles_published_idx ON articles (published_at DESC) WHERE status = 'published';

CREATE TABLE events (
  id              integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug            text        NOT NULL,
  title           text        NOT NULL,
  category        text        NOT NULL,
  summary         text        NOT NULL,
  description     text,
  starts_on       date        NOT NULL,
  ends_on         date        NOT NULL,
  location_name   text        NOT NULL,
  province        text        NOT NULL,
  region_code     text        NOT NULL,
  latitude        double precision NOT NULL,
  longitude       double precision NOT NULL,
  destination_id  integer     REFERENCES destinations (id) ON DELETE SET NULL,
  website         text,
  status          text        NOT NULL DEFAULT 'draft',
  published_at    timestamptz,
  published_by    integer     REFERENCES users (id) ON DELETE SET NULL,
  created_by      integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT events_slug_key       UNIQUE (slug),
  CONSTRAINT events_slug_check     CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  CONSTRAINT events_category_check CHECK (category IN ('festival', 'cultural', 'religious', 'sports', 'food', 'music', 'other')),
  CONSTRAINT events_dates_check    CHECK (ends_on >= starts_on AND ends_on - starts_on <= 120),
  CONSTRAINT events_region_check   CHECK (region_code IN (
    'NCR', 'CAR', 'I', 'II', 'III', 'IV-A', 'MIMAROPA', 'V', 'VI', 'NIR', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'BARMM')),
  CONSTRAINT events_latitude_check  CHECK (latitude BETWEEN 4 AND 21.5),
  CONSTRAINT events_longitude_check CHECK (longitude BETWEEN 114 AND 127),
  CONSTRAINT events_website_check  CHECK (website IS NULL OR website ~ '^https?://'),
  CONSTRAINT events_status_check   CHECK (status IN ('draft', 'published', 'unpublished'))
);
COMMENT ON TABLE events IS 'Festivals and events. Only published events are shown on the public site.';
CREATE TRIGGER events_set_updated_at BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE INDEX events_dates_idx       ON events (ends_on, starts_on) WHERE status = 'published';
CREATE INDEX events_destination_idx ON events (destination_id);

-- ── GIS map layers ───────────────────────────────────────────────────────────
CREATE TABLE map_layers (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             text        NOT NULL,
  description      text,
  category         text        NOT NULL,
  color            text        NOT NULL DEFAULT '#0f766e',
  show_by_default  boolean     NOT NULL DEFAULT false,
  name_property    text,
  source           text,
  feature_count    integer     NOT NULL DEFAULT 0,
  extent           box,
  status           text        NOT NULL DEFAULT 'draft',
  published_at     timestamptz,
  published_by     integer     REFERENCES users (id) ON DELETE SET NULL,
  created_by       integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT map_layers_name_key       UNIQUE (name),
  CONSTRAINT map_layers_category_check CHECK (category IN ('boundary', 'protected_area', 'tourism_zone', 'transport', 'hazard', 'other')),
  CONSTRAINT map_layers_color_check    CHECK (color ~ '^#[0-9a-f]{6}$'),
  CONSTRAINT map_layers_status_check   CHECK (status IN ('draft', 'published', 'unpublished'))
);
CREATE TRIGGER map_layers_set_updated_at BEFORE UPDATE ON map_layers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE layer_features (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  layer_id    integer NOT NULL REFERENCES map_layers (id) ON DELETE CASCADE,
  name        text,
  properties  jsonb   NOT NULL DEFAULT '{}'::jsonb,
  geometry    jsonb   NOT NULL,
  bbox        box     NOT NULL,
  area_m2     double precision
);
COMMENT ON COLUMN layer_features.geometry IS 'GeoJSON geometry (WGS84) as uploaded, used for display.';
COMMENT ON COLUMN layer_features.area_m2 IS 'Geodesic area of polygon features (outer rings minus holes), for densities.';
CREATE INDEX layer_features_layer_idx ON layer_features (layer_id);
CREATE INDEX layer_features_bbox_gist ON layer_features USING gist (bbox);

-- Polygon rings of each feature as native polygons: the spatial index used for point-in-area queries
-- (choropleths, "which province is this in"). Holes are matched to their outer ring by part.
CREATE TABLE layer_feature_rings (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  feature_id  integer NOT NULL REFERENCES layer_features (id) ON DELETE CASCADE,
  part        integer NOT NULL,
  is_hole     boolean NOT NULL,
  ring        polygon NOT NULL,
  bbox        box     NOT NULL
);
CREATE INDEX layer_feature_rings_feature_idx ON layer_feature_rings (feature_id);
CREATE INDEX layer_feature_rings_bbox_gist   ON layer_feature_rings USING gist (bbox);
