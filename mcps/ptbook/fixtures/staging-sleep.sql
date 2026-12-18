-- Apply only to ptbook-staging. These rows are synthetic; no production schema or dump is required.
CREATE TABLE IF NOT EXISTS ptbook_staging_sleep_fixture (
  date TEXT PRIMARY KEY,
  totalMinutes INTEGER NOT NULL,
  deepMinutes INTEGER NOT NULL,
  remMinutes INTEGER NOT NULL,
  efficiencyPct REAL NOT NULL
);
INSERT OR IGNORE INTO ptbook_staging_sleep_fixture VALUES
  ('2026-11-06', 470, 90, 105, 94),
  ('2026-11-07', 320, 65, 70, 88);
