-- Gold: one row per tracked Earth-orbit object, built from this run's landing tables.
-- Mirrors normalize() in functions/src/catalog.ts so the app sees the same sky.
-- {{project}} is replaced at run time.

CREATE OR REPLACE TABLE `{{project}}.gold.tracked_objects` AS
WITH parsed AS (
  SELECT
    SAFE_CAST(NORAD_CAT_ID AS INT64) AS norad_cat_id,
    TRIM(OBJECT_NAME) AS gp_name,
    SAFE.PARSE_TIMESTAMP('%Y-%m-%dT%H:%M:%E*S', EPOCH, 'UTC') AS epoch,
    SAFE_CAST(MEAN_MOTION AS FLOAT64) AS mean_motion,
    SAFE_CAST(ECCENTRICITY AS FLOAT64) AS eccentricity,
    SAFE_CAST(INCLINATION AS FLOAT64) AS inclination,
    SAFE_CAST(RA_OF_ASC_NODE AS FLOAT64) AS raan,
    SAFE_CAST(ARG_OF_PERICENTER AS FLOAT64) AS arg_of_pericenter,
    SAFE_CAST(MEAN_ANOMALY AS FLOAT64) AS mean_anomaly,
    SAFE_CAST(BSTAR AS FLOAT64) AS bstar,
    SAFE_CAST(MEAN_MOTION_DOT AS FLOAT64) AS mean_motion_dot,
    SAFE_CAST(MEAN_MOTION_DDOT AS FLOAT64) AS mean_motion_ddot
  FROM `{{project}}.source.landing_celestrak_gp`
),
orbits AS (
  -- Latest element set per object, as in normalize().
  SELECT * FROM parsed
  QUALIFY ROW_NUMBER() OVER (PARTITION BY norad_cat_id ORDER BY epoch DESC) = 1
),
satcat AS (
  SELECT
    SAFE_CAST(NORAD_CAT_ID AS INT64) AS norad_cat_id,
    NULLIF(TRIM(OBJECT_NAME), '') AS sat_name,
    NULLIF(TRIM(OBJECT_TYPE), '') AS object_type,
    NULLIF(TRIM(OPS_STATUS_CODE), '') AS ops_status_code,
    NULLIF(TRIM(OWNER), '') AS owner,
    NULLIF(DECAY_DATE, '') AS decay_date,
    NULLIF(ORBIT_CENTER, '') AS orbit_center
  FROM `{{project}}.source.landing_celestrak_satcat`
  QUALIFY ROW_NUMBER() OVER (PARTITION BY NORAD_CAT_ID) = 1
),
joined AS (
  SELECT
    o.*,
    s.norad_cat_id IS NOT NULL AS has_satcat,
    s.sat_name, s.object_type, s.ops_status_code, s.owner, s.decay_date, s.orbit_center
  FROM orbits AS o
  LEFT JOIN satcat AS s ON s.norad_cat_id = o.norad_cat_id
),
typed AS (
  SELECT
    j.*,
    COALESCE(CASE object_type
      WHEN 'PAY' THEN 'Satellite'
      WHEN 'DEB' THEN 'Debris'
      WHEN 'R/B' THEN 'Rocket body'
    END, 'Unknown') AS type,
    COALESCE(sat_name, IF(has_satcat, NULL, gp_name), CAST(norad_cat_id AS STRING)) AS name
  FROM joined AS j
)
SELECT
  norad_cat_id,
  name,
  type,
  IF(type = 'Satellite', CASE
    WHEN ops_status_code IN ('+', 'P', 'B', 'S', 'X') THEN 'Active'
    WHEN ops_status_code = '-' THEN 'Inactive'
    ELSE 'Unknown'
  END, NULL) AS status,
  owner,
  epoch,
  mean_motion,
  eccentricity,
  inclination,
  raan,
  arg_of_pericenter,
  mean_anomaly,
  bstar,
  mean_motion_dot,
  mean_motion_ddot,
  CURRENT_TIMESTAMP() AS built_at
FROM typed
-- Drop decayed, deorbited, and non-Earth-centred objects, as normalize() does.
WHERE NOT COALESCE(
  decay_date IS NOT NULL
  OR ops_status_code = 'D'
  OR (orbit_center IS NOT NULL AND orbit_center != 'EA'),
  FALSE);
