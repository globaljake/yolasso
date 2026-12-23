-- One row per phone. id is the SHA-256 (hex) of the secret the phone was given; the secret itself is never stored.
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL,          -- the APNs device token, hex
  env TEXT NOT NULL CHECK (env IN ('sandbox', 'production')),
  topic TEXT NOT NULL,          -- the app's bundle id (the TestFlight app, or Yo Lasso Dev)
  created INTEGER NOT NULL,     -- ms since 1970
  seen INTEGER NOT NULL         -- last registered or sent to
);
CREATE INDEX devices_token ON devices (token);
