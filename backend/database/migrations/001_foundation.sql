-- TravelSphere · 001 · Foundation: extensions, shared functions, users, sessions, audit trail, notifications,
-- settings and stored files.
-- Applied automatically by `npm run db:migrate`; each file runs inside a single transaction.

-- Trigram similarity powers typo-tolerant search on destination names (ships with PostgreSQL).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Keeps updated_at current on every UPDATE.
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Great-circle distance in metres between two WGS84 coordinates (haversine). Must match haversineM() in shared/geo.ts.
CREATE FUNCTION haversine_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT 2 * 6371008.8 * asin(least(1.0, sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2) +
           cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))));
$$;

-- A box around a point, `radius_m` in every direction – the index-friendly first filter of a distance search.
CREATE FUNCTION search_box(lat double precision, lng double precision, radius_m double precision)
RETURNS box
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT box(
    point(lng - radius_m / (111320.0 * greatest(cos(radians(lat)), 0.01)), lat - radius_m / 110540.0),
    point(lng + radius_m / (111320.0 * greatest(cos(radians(lat)), 0.01)), lat + radius_m / 110540.0));
$$;

-- ── Users & authentication ───────────────────────────────────────────────────
CREATE TABLE users (
  id                    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email                 text        NOT NULL,
  password_hash         text        NOT NULL,
  full_name             text        NOT NULL,
  organization          text,
  role                  text        NOT NULL DEFAULT 'traveler',
  is_active             boolean     NOT NULL DEFAULT true,
  must_change_password  boolean     NOT NULL DEFAULT false,
  privacy_consent_at    timestamptz,
  last_login_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_key       UNIQUE (email),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_email_format    CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  CONSTRAINT users_role_check      CHECK (role IN ('traveler', 'assessor', 'officer', 'admin')),
  CONSTRAINT users_full_name_check CHECK (char_length(full_name) BETWEEN 2 AND 120)
);
COMMENT ON TABLE users IS 'People who sign in to TravelSphere. Passwords are stored as salted scrypt hashes.';
COMMENT ON COLUMN users.must_change_password IS 'Signed in with a temporary password from an administrator: must choose a new password first.';
COMMENT ON COLUMN users.privacy_consent_at IS 'When the person accepted the privacy notice (RA 10173); NULL for an account an administrator added, until its first sign-in.';
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sessions (
  id            text        PRIMARY KEY,
  user_id       integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  ip            inet,
  user_agent    text
);
COMMENT ON TABLE sessions IS 'Server-side sessions. id is the SHA-256 hash of the session token; the raw token only exists in the HttpOnly cookie.';
CREATE INDEX sessions_user_id_idx    ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- ── Audit trail ──────────────────────────────────────────────────────────────
CREATE TABLE audit_logs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id    integer     REFERENCES users (id) ON DELETE SET NULL,
  action      text        NOT NULL,
  entity      text        NOT NULL,
  entity_id   text,
  summary     text        NOT NULL,
  meta        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  ip          inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE audit_logs IS 'Append-only record of who changed what and when.';
CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at DESC);
CREATE INDEX audit_logs_entity_idx     ON audit_logs (entity, entity_id);
CREATE INDEX audit_logs_actor_idx      ON audit_logs (actor_id);

-- ── In-app notifications ─────────────────────────────────────────────────────
CREATE TABLE notifications (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     integer     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind        text        NOT NULL,
  title       text        NOT NULL,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_link_check CHECK (link IS NULL OR link LIKE '/%')
);
CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread_idx       ON notifications (user_id) WHERE read_at IS NULL;

-- ── System settings ──────────────────────────────────────────────────────────
CREATE TABLE app_settings (
  key         text        PRIMARY KEY,
  value       jsonb       NOT NULL,
  updated_by  integer     REFERENCES users (id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE app_settings IS 'System-wide settings changed in Admin Panel → Settings (e.g. the travel advisory banner).';

-- ── Uploaded images in the database ──────────────────────────────────────────
-- With UPLOAD_STORAGE=database the API keeps uploaded photos in this table instead of the uploads folder – for hosts
-- whose disk is wiped on every restart or deploy (for example Render's free plan). With the default
-- UPLOAD_STORAGE=disk the table stays empty. Either way the images are served at /uploads/<key>.
CREATE TABLE stored_files (
  key           text        PRIMARY KEY CHECK (key ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.(webp|jpe?g|png)$'),
  content_type  text        NOT NULL CHECK (content_type IN ('image/webp', 'image/jpeg', 'image/png')),
  bytes         integer     NOT NULL CHECK (bytes >= 0),
  data          bytea       NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- The images are already compressed (WebP), so they are stored as they are instead of being compressed again.
ALTER TABLE stored_files ALTER COLUMN data SET STORAGE EXTERNAL;
COMMENT ON TABLE stored_files IS 'Uploaded images when UPLOAD_STORAGE=database, served at /uploads/<key>. Empty with disk storage.';
