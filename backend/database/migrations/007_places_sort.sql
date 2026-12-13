-- The admin list of places is sorted by name, ignoring leading quotes and symbols ("Primero", not '"Primero"', first).
-- This index matches that sort, so a page of 50 comes straight off the index instead of sorting every place.
CREATE INDEX IF NOT EXISTS places_sort_name ON places (lower(regexp_replace(name, '^[^[:alnum:]]+', '')), id);
