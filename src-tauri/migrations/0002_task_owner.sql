-- Task owner (free text in v1; becomes a user reference with multi-user).
ALTER TABLE tasks ADD COLUMN owner TEXT;
