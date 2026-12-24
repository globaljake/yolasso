-- Live Activity push tokens (iOS ActivityKit), one row per token. `device` is the devices.id (the phone's secret, hashed)
-- that registered it. kind 'start': the phone's push-to-start token (computer and terminal ''); kind 'update': one
-- activity's token, for that agent (its computer, as the phone calls it, and its terminal).
CREATE TABLE live_tokens (
  device TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('start', 'update')),
  computer TEXT NOT NULL,
  terminal TEXT NOT NULL,
  token TEXT NOT NULL,          -- hex
  at INTEGER NOT NULL,          -- ms since 1970
  PRIMARY KEY (device, kind, computer, terminal)
);
