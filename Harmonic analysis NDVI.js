// =============================================================================
// Harmonic_analysis_NDVI.js
//
// Harmonic regression of Landsat 8 NDVI over each cover crop season
// (October-April), to describe cover crop phenology on fields with known
// cover crop status. For every pixel, NDVI is modeled as
//   NDVI(t) = b0 + b1*t + sum_k [ a_k*cos(2*pi*k*t) + c_k*sin(2*pi*k*t) ]
// with t in years and k = 1..HARMONICS cycles per year, and the observed and
// fitted NDVI are summarized per field over the season.
// Used in: KC, Zhao, Romanko & Khanal (2021), Remote Sensing 13(14), 2689.
//
// Inputs:
//   Field polygons (an Earth Engine table asset) with properties
//     Field_id  field identifier
//     Year      the season the field belongs to, as the year of the fall
//               (2016 = October 2016 - April 2017)
//
// Outputs:
//   Console: observed and fitted NDVI over the season for each field
//            (CHART_SEASON), and a map of the fitted NDVI.
//   Google Drive:
//     harmonic_ndvi_timeseries.csv  one row per field and Landsat image date:
//                                   date, days since October 1, and mean
//                                   observed and fitted NDVI
//     harmonic_phase_amplitude.csv  optional (EXPORT_PHASE_AMPLITUDE): mean
//                                   amplitude and phase of each harmonic and
//                                   the regression coefficients per field
//
// How to run: edit SETTINGS, click Run, check the Console, then start the
// exports from the Tasks tab.
//
// Changes from the original script:
//   - Landsat 8 Collection 2 surface reflectance (Collection 1 has been
//     retired) with QA_PIXEL cloud, shadow and snow masking; reflectance is
//     scaled before NDVI, as Collection 2 has an offset. NDVI values differ
//     slightly from Collection 1, so results will not exactly match.
//   - All seasons in one run, each field matched to its own season; the
//     original ran one season at a time.
//   - The chart data are exported as a table, and the amplitude and phase
//     export is new (optional).
//   - Unused assets removed.
// =============================================================================

// ---- SETTINGS ---------------------------------------------------------------

// Field polygons with Field_id and Year (the original used users/kessi9400/CCA_Merge_WGS84)
var FIELDS = 'users/kessi9400/CCA_Merge_WGS84';
var FIELD_ID = 'Field_id';
var FIELD_YEAR = 'Year';           // year of the fall of the field's season

// Seasons to analyse, by the year of the fall (Landsat 8 starts in 2013)
var SEASON_START_YEARS = [2015, 2016, 2017, 2018];

var HARMONICS = 2;                 // cycles per year
var SEASON_START = '-10-01';       // October 1 of the fall year
var SEASON_END = '-04-30';         // April 30 of the following year
var CHART_SEASON = 2016;           // season shown in the Console charts and map
var CHART_FIELDS = 20;             // maximum number of fields in the charts
var EXPORT_PHASE_AMPLITUDE = false;
var DRIVE_FOLDER = 'GEE_cover_crop_mapping';

// ---- HARMONIC MODEL ---------------------------------------------------------

var frequencies = ee.List.sequence(1, HARMONICS);
var names = function(base) {
  return frequencies.map(function(k) { return ee.String(base).cat(ee.Number(k).int().format()); });
};
var cosNames = names('cos_');
var sinNames = names('sin_');
var independents = ee.List(['constant', 't']).cat(cosNames).cat(sinNames);

// Landsat 8 Collection 2 surface reflectance: mask clouds (bits 1 and 3),
// cloud shadows (bit 4) and snow (bit 5); NDVI from scaled reflectance; add
// the constant, time (radians, one cycle per year) and harmonic bands
function prepare(img) {
  var qa = img.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(1 << 1).eq(0)
    .and(qa.bitwiseAnd(1 << 3).eq(0))
    .and(qa.bitwiseAnd(1 << 4).eq(0))
    .and(qa.bitwiseAnd(1 << 5).eq(0));
  var sr = img.select(['SR_B4', 'SR_B5'], ['Red', 'NIR']).multiply(0.0000275).add(-0.2);
  var ndvi = sr.normalizedDifference(['NIR', 'Red']).rename('NDVI');

  var years = ee.Date(img.get('system:time_start')).difference(ee.Date('1970-01-01'), 'year');
  var t = ee.Image(years.multiply(2 * Math.PI)).rename('t').float();
  var k = ee.Image.constant(frequencies);
  var cosines = t.multiply(k).cos().rename(cosNames);
  var sines = t.multiply(k).sin().rename(sinNames);

  return ee.Image(ndvi.addBands(ee.Image(1).rename('constant')).addBands(t)
    .addBands(cosines).addBands(sines)
    .updateMask(clear).float()
    .copyProperties(img, ['system:time_start']));
}

function seasonImages(year, region) {
  return ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
    .filterBounds(region)
    .filterDate(year + SEASON_START, (year + 1) + SEASON_END)
    .map(prepare);
}

// Per-pixel regression coefficients
function coefficients(images) {
  return images.select(independents.add('NDVI'))
    .reduce(ee.Reducer.linearRegression(independents.length(), 1))
    .select('coefficients').arrayProject([0]).arrayFlatten([independents]);
}

// Observed and fitted NDVI for every image of the season
function fittedSeries(images) {
  var coef = coefficients(images);
  return images.map(function(img) {
    return img.select('NDVI').addBands(
      img.select(independents).multiply(coef).reduce('sum').rename('fitted'));
  });
}

// ---- FIELDS -----------------------------------------------------------------

var fields = ee.FeatureCollection(FIELDS);

function fieldsFor(year) {
  return fields.filter(ee.Filter.eq(FIELD_YEAR, year));
}

SEASON_START_YEARS.forEach(function(year) {
  var f = fieldsFor(year);
  print(year + '-' + (year + 1) + ': fields', f.size(),
        '| Landsat 8 images', seasonImages(year, f).size());
});

// ---- FIELD TIME SERIES ------------------------------------------------------

// One row per field and image date: mean observed and fitted NDVI over the
// field, with the date and the number of days since October 1 of the season
function fieldSeries(year, f) {
  f = f.select([FIELD_ID, FIELD_YEAR]);
  var seasonStart = ee.Date(year + SEASON_START);
  return fittedSeries(seasonImages(year, f)).map(function(img) {
    var date = ee.Date(img.get('system:time_start'));
    return img.reduceRegions({collection: f, reducer: ee.Reducer.mean(), scale: 30, tileScale: 4})
      .filter(ee.Filter.notNull(['NDVI']))          // drop fields fully clouded on that date
      .map(function(feat) {
        return feat.set({
          season: year + '-' + (year + 1),
          date: date.format('YYYY-MM-dd'),
          day_of_season: date.difference(seasonStart, 'day').round()
        }).setGeometry(null);
      });
  }).flatten();
}

// ---- CHARTS AND MAP (one season) --------------------------------------------

var chartFields = fieldsFor(CHART_SEASON).limit(CHART_FIELDS);
var chartRows = fieldSeries(CHART_SEASON, chartFields);
var seasonLabel = CHART_SEASON + '-' + (CHART_SEASON + 1);
var xAxis = {title: 'Days since October 1, ' + CHART_SEASON};

print(ui.Chart.feature.groups(chartRows, 'day_of_season', 'fitted', FIELD_ID)
  .setChartType('ScatterChart')
  .setOptions({title: 'Harmonic model: fitted NDVI, ' + seasonLabel,
               hAxis: xAxis, vAxis: {title: 'NDVI'}, lineWidth: 1, pointSize: 3}));

print(ui.Chart.feature.groups(chartRows, 'day_of_season', 'NDVI', FIELD_ID)
  .setChartType('ScatterChart')
  .setOptions({title: 'Observed NDVI, ' + seasonLabel,
               hAxis: xAxis, vAxis: {title: 'NDVI'}, pointSize: 3}));

var chartSeries = fittedSeries(seasonImages(CHART_SEASON, chartFields));
Map.centerObject(chartFields, 10);
Map.addLayer(chartSeries.select('fitted').mean(), {min: 0, max: 0.8,
             palette: ['ffffff', 'ce7e45', 'fcd163', '99b718', '207401']},
             'Mean fitted NDVI ' + seasonLabel);
Map.addLayer(chartFields, {color: 'red'}, 'Fields ' + seasonLabel);

// ---- EXPORTS ----------------------------------------------------------------
// These create tasks in the Tasks tab. Click Run on each one to start it.

// Observed and fitted NDVI per field and image date (the chart data, all seasons)
var timeseries = ee.FeatureCollection(SEASON_START_YEARS.map(function(year) {
  return fieldSeries(year, fieldsFor(year));
})).flatten();

Export.table.toDrive({
  collection: timeseries,
  description: 'harmonic_ndvi_timeseries',
  folder: DRIVE_FOLDER,
  fileFormat: 'CSV',
  selectors: [FIELD_ID, FIELD_YEAR, 'season', 'date', 'day_of_season', 'NDVI', 'fitted']
});

// Optional: amplitude and phase of each harmonic, and the coefficients, per field
if (EXPORT_PHASE_AMPLITUDE) {
  var phaseAmplitude = ee.FeatureCollection(SEASON_START_YEARS.map(function(year) {
    var f = fieldsFor(year).select([FIELD_ID, FIELD_YEAR]);
    var images = seasonImages(year, f);
    var coef = coefficients(images);
    var result = coef.addBands(images.select('NDVI').count().rename('n_obs'));
    for (var k = 1; k <= HARMONICS; k++) {
      var c = coef.select('cos_' + k), s = coef.select('sin_' + k);
      result = result.addBands(s.hypot(c).rename('amplitude_' + k))
                     .addBands(s.atan2(c).rename('phase_' + k));
    }
    return result.reduceRegions({collection: f, reducer: ee.Reducer.mean(), scale: 30, tileScale: 4})
      .map(function(feat) { return feat.set('season', year + '-' + (year + 1)).setGeometry(null); });
  })).flatten();

  var columns = [FIELD_ID, FIELD_YEAR, 'season', 'n_obs'];
  for (var k = 1; k <= HARMONICS; k++) columns.push('amplitude_' + k, 'phase_' + k);
  columns = columns.concat(['constant', 't']);
  for (var j = 1; j <= HARMONICS; j++) columns.push('cos_' + j, 'sin_' + j);

  Export.table.toDrive({
    collection: phaseAmplitude,
    description: 'harmonic_phase_amplitude',
    folder: DRIVE_FOLDER,
    fileFormat: 'CSV',
    selectors: columns
  });
}
