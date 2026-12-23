// =============================================================================
// Ground_truth_NDVI.js
//
// Landsat 8 NDVI time series over each cover crop season (October-April) for
// the ground-truth fields, used as the basis for labeling each field into a
// cover crop category: a fall rise in NDVI that persists into spring
// (winter hardy), a fall rise that disappears over winter (winter kill), a
// rise in spring only (spring emergent), or no rise (no cover).
// Used in: KC, Zhao, Romanko & Khanal (2021), Remote Sensing 13(14), 2689.
//
// Inputs:
//   Field polygons (an Earth Engine table asset) with properties
//     Field_id  field identifier
//     Year      the season the field belongs to, as the year of the fall
//               (2016 = October 2016 - April 2017)
//
// Outputs:
//   Console: NDVI over the season for the fields of one season (CHART_SEASON),
//            against days since October 1.
//   Google Drive: ground_truth_ndvi_timeseries.csv, one row per field and
//     Landsat image date, for all seasons: date, days since October 1, mean
//     NDVI over the field, and the share of the field's pixels that were
//     cloud-free on that date.
//
// How to run: edit SETTINGS, click Run, check the Console, then start the
// export from the Tasks tab.
//
// Changes from the original script:
//   - Landsat 8 Collection 2 surface reflectance (Collection 1 has been retired).
//   - Clouds, cloud shadows and snow masked. The original defined a mask but
//     did not apply it, and its bits (3 and 4) marked cloud shadow and snow,
//     not clouds (bit 5 in Collection 1).
//   - Statistics at Landsat's 30 m resolution (the original used 10 m).
//   - All seasons in one run, with the data exported as a table. (The original
//     charted 2016-17 under the title "2017/18 season".)
//   - Chart x-axis in days since October 1, so seasons can be compared.
// =============================================================================

// ---- SETTINGS ---------------------------------------------------------------

// Ground-truth field polygons with Field_id and Year
// (the original used users/kessi9400/CCA_Merge_WGS84)
var FIELDS = 'projects/your-cloud-project/assets/cover_crop_fields';
var FIELD_ID = 'Field_id';
var FIELD_YEAR = 'Year';           // year of the fall of the field's season

// Seasons, by the year of the fall (Landsat 8 starts in 2013)
var SEASON_START_YEARS = [2015, 2016, 2017, 2018];
var SEASON_START = '-10-01';       // October 1 of the fall year
var SEASON_END = '-04-30';         // April 30 of the following year

var MIN_CLEAR_FRACTION = 0.5;      // skip a field on a date if less than this share is cloud-free
var CHART_SEASON = 2016;           // season shown in the Console chart
var CHART_FIELDS = 20;             // maximum number of fields in the chart
var DRIVE_FOLDER = 'GEE_cover_crop_mapping';

// ---- NDVI -------------------------------------------------------------------

// Landsat 8 Collection 2: NDVI from scaled surface reflectance, with dilated
// clouds (bit 1), clouds (bit 3), cloud shadows (bit 4) and snow (bit 5) masked.
// Band 'clear' is 1 for every pixel, masked like NDVI, to count clear pixels.
function prepare(img) {
  var qa = img.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(1 << 1).eq(0)
    .and(qa.bitwiseAnd(1 << 3).eq(0))
    .and(qa.bitwiseAnd(1 << 4).eq(0))
    .and(qa.bitwiseAnd(1 << 5).eq(0));
  var sr = img.select(['SR_B4', 'SR_B5'], ['Red', 'NIR']).multiply(0.0000275).add(-0.2);
  var ndvi = sr.normalizedDifference(['NIR', 'Red']).rename('NDVI');
  return ee.Image(ndvi.updateMask(clear)
    .addBands(ee.Image(1).rename('all'))
    .addBands(clear.selfMask().rename('clear'))
    .copyProperties(img, ['system:time_start']));
}

function seasonImages(year, region) {
  return ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
    .filterBounds(region)
    .filterDate(year + SEASON_START, (year + 1) + SEASON_END)
    .map(prepare);
}

var fields = ee.FeatureCollection(FIELDS);
function fieldsFor(year) {
  return fields.filter(ee.Filter.eq(FIELD_YEAR, year));
}

// One row per field and image date: mean NDVI and the cloud-free share of the field
function fieldSeries(year, f) {
  f = f.select([FIELD_ID, FIELD_YEAR]);
  var seasonStart = ee.Date(year + SEASON_START);
  return seasonImages(year, f).map(function(img) {
    var date = ee.Date(img.get('system:time_start'));
    var stats = img.select('NDVI').reduceRegions({
      collection: f, reducer: ee.Reducer.mean().setOutputs(['NDVI']), scale: 30, tileScale: 4
    });
    var counts = img.select(['all', 'clear']).reduceRegions({
      collection: stats, reducer: ee.Reducer.count(), scale: 30, tileScale: 4
    });
    return counts.map(function(feat) {
      var all = ee.Number(feat.get('all'));
      return feat.set({
        season: year + '-' + (year + 1),
        date: date.format('YYYY-MM-dd'),
        day_of_season: date.difference(seasonStart, 'day').round(),
        clear_fraction: ee.Algorithms.If(all.gt(0), ee.Number(feat.get('clear')).divide(all), 0)
      }).setGeometry(null);
    }).filter(ee.Filter.gte('clear_fraction', MIN_CLEAR_FRACTION))
      .filter(ee.Filter.notNull(['NDVI']));
  }).flatten();
}

// ---- CHECK AND CHART --------------------------------------------------------

SEASON_START_YEARS.forEach(function(year) {
  var f = fieldsFor(year);
  print(year + '-' + (year + 1) + ': fields', f.size(),
        '| Landsat 8 images', seasonImages(year, f).size());
});

var chartFields = fieldsFor(CHART_SEASON).limit(CHART_FIELDS);
print(ui.Chart.feature.groups(fieldSeries(CHART_SEASON, chartFields), 'day_of_season', 'NDVI', FIELD_ID)
  .setChartType('ScatterChart')
  .setOptions({title: 'NDVI on ground-truth fields, ' + CHART_SEASON + '-' + (CHART_SEASON + 1) + ' season',
               hAxis: {title: 'Days since October 1, ' + CHART_SEASON},
               vAxis: {title: 'NDVI'}, lineWidth: 2, pointSize: 4}));

Map.centerObject(chartFields, 10);
Map.addLayer(chartFields, {color: 'red'}, 'Fields ' + CHART_SEASON + '-' + (CHART_SEASON + 1));

// ---- EXPORT -----------------------------------------------------------------
// This creates a task in the Tasks tab. Click Run to start it.

Export.table.toDrive({
  collection: ee.FeatureCollection(SEASON_START_YEARS.map(function(year) {
    return fieldSeries(year, fieldsFor(year));
  })).flatten(),
  description: 'ground_truth_ndvi_timeseries',
  folder: DRIVE_FOLDER,
  fileFormat: 'CSV',
  selectors: [FIELD_ID, FIELD_YEAR, 'season', 'date', 'day_of_season', 'NDVI', 'clear_fraction']
});
