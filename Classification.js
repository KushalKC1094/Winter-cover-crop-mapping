// =============================================================================
// Classification.js
//
// Random forest classification of winter cover crops on corn and soybean
// fields in the Maumee River Watershed, using the seasonal composites made by
// Data_preparation_part1.js (part 1) and Data_preparation_part2.js
// (part 2).
// Used in: KC, Zhao, Romanko & Khanal (2021), Remote Sensing 13(14), 2689.
//
// Classes (property `cover` in the labeled data):
//   1 = winter hardy     (established in fall, alive in spring)
//   2 = winter kill      (established in fall only)
//   3 = spring emergent  (established in spring only)
//   4 = no cover
//
// Steps:
//   1. Load the labeled training and testing points and, for each point, take
//      the predictor values from the composite of its season.
//   2. Train a random forest (500 trees, 2 variables per split) on 8 predictors:
//      minimum and maximum NDVI, and median SWIR1 and SWIR2, of both composites.
//   3. Report accuracy on the testing points (error matrix, overall accuracy,
//      kappa, producer's and user's accuracy) and variable importance.
//   4. Classify every season and export:
//      - the four-class map to Earth Engine assets, and
//      - a cover crop / no cover crop map (1 = classes 1-3, 0 = class 4) to
//        Google Drive as <Y>_reclassified.tif, the input format used by the
//        yield analysis in GEE-data_large_scale_yield_modeling.
//
// Labeled data (Earth Engine table assets, one for training and one for testing):
//   Points with properties
//     cover              class 1-4
//     season_start_year  year of the fall of the season (2015 = 2015-16)
//   With SAMPLE_FROM_COMPOSITES = false, the tables must instead already hold
//   the predictor values (as in the original script). Those values are only
//   valid for the composites they were sampled from.
//
// How to run:
//   1. Run both data preparation scripts first.
//   2. Edit the SETTINGS block, then click Run. Check the Console.
//   3. Open the Tasks tab and click Run on each export.
//
// Changes from the original script:
//   - Composites loaded in a loop, from part 1 or part 2 depending on the season.
//   - Predictor values sampled from the composites at the labeled points
//     (optional), so new composites and new labeled data can be used.
//   - Variable importance chart displayed (the original built it but did not
//     print it); producer's and user's accuracy and out-of-bag error added.
//   - All seasons classified and exported (the original exports were commented
//     out), plus the binary map used by the yield analysis.
// =============================================================================

// ---- SETTINGS ---------------------------------------------------------------

// Which data to use (see "Quick start" in the README):
//   'author_data'  : the author's composites and labeled training and testing
//                    data, shared publicly. Nothing else to prepare: set your
//                    own OUTPUT_FOLDER below and run. The settings marked
//                    [from_scratch] are then replaced automatically.
//   'from_scratch' : your own composites (from the two data preparation
//                    scripts) and your own labeled points.
var WORKFLOW = 'author_data';
var AUTHOR_FOLDER = 'users/kessi9400/Landsat7_8_oct_april_two_composites_with_CDL';

// [from_scratch] Asset folder with the composites from parts 1 and 2
var COMPOSITE_FOLDER = 'projects/your-cloud-project/assets/cover_crop_composites';

// How the composite assets are named:
//   'season': <source>_two_composites_<Y>_<Y+1>  (Data preparation scripts in this repository)
//   'year':   <source>_two_composites_<Y>        (the original composites)
var COMPOSITE_NAMING = 'season';   // [from_scratch]

// Seasons to classify, by the year of the fall (2008 = 2008-09)
var SEASON_START_YEARS = [2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019];

// Seasons that use the HISTARFM composites (part 2) instead of Landsat (part 1)
var HISTARFM_SEASONS = [2009, 2012, 2014, 2017];   // [from_scratch]

// [from_scratch] Labeled points (see header)
var TRAINING_DATA = 'projects/your-cloud-project/assets/cover_crop_training';
var TESTING_DATA  = 'projects/your-cloud-project/assets/cover_crop_testing';
// true:  sample predictor values from the composites at each point's location
//        (points need a geometry and a season_start_year property)
// false: use the predictor values already stored in the tables (as in the
//        original script; valid only with the composites they came from)
var SAMPLE_FROM_COMPOSITES = true;   // [from_scratch]

// Predictors and random forest settings from the original script
var PREDICTORS = ['ndvi_max', 'ndvi_min', 'ndvi_min_1', 'ndvi_max_1',
                  'SWIR1_median', 'SWIR1_median_1', 'SWIR2_median', 'SWIR2_median_1'];
var NUMBER_OF_TREES = 500;
var VARIABLES_PER_SPLIT = 2;
var RANDOM_SEED = 0;

// Tree size. The original grew every tree to full depth (MIN_LEAF_POPULATION = 1,
// no MAX_NODES). With tens of thousands of training points, 500 full-depth trees
// are too large for Earth Engine ("Computed value is too large"), even in
// exports. Requiring at least MIN_LEAF_POPULATION training points per leaf keeps
// the trees smaller and usually changes accuracy very little. If the model is
// still too large, raise it (e.g. 10 or 20) or set MAX_NODES (e.g. 500).
var MIN_LEAF_POPULATION = 5;       // original: 1
var MAX_NODES = null;              // original: null (no limit)
var SHOW_RESULTS_IN_CONSOLE = false;   // true shows results in the Console if the model is small enough

// Variable importance and the out-of-bag error come from Classifier.explain(),
// which describes every tree and fails ("Computed value is too large") for
// large full-depth models, even in exports. Set false to skip them; the
// accuracy assessment and maps do not need them.
var COMPUTE_IMPORTANCE = false;

// Outputs
// Your own asset folder for the classified maps (needed in both workflows; create it
// in the Assets tab first)
var OUTPUT_FOLDER = 'projects/your-cloud-project/assets/cover_crop_maps';
var DRIVE_FOLDER = 'GEE_cover_crop_mapping';                               // binary maps
var EXPORT_CLASS_MAPS_TO_ASSETS = true;    // read by Map_area_classified_results.js
var EXPORT_BINARY_MAPS_TO_DRIVE = true;    // <Y>_reclassified.tif for the yield analysis

// ---- WORKFLOW PRESET ----------------------------------------------------------
// The author's training and testing tables already hold predictor values
// sampled from the author's composites, so the two are always used together.
if (WORKFLOW === 'author_data') {
  COMPOSITE_FOLDER = AUTHOR_FOLDER;
  COMPOSITE_NAMING = 'year';
  HISTARFM_SEASONS = [];
  TRAINING_DATA = AUTHOR_FOLDER + '/trainGEE_extended';
  TESTING_DATA  = AUTHOR_FOLDER + '/testGEE_extended';
  SAMPLE_FROM_COMPOSITES = false;
}
print('Workflow:', WORKFLOW);

// Maumee River Watershed (USGS Watershed Boundary Dataset)
var roi = ee.FeatureCollection('USGS/WBD/2017/HUC08')
  .filter(ee.Filter.inList('huc8', [
    '04100003', '04100004', '04100005', '04100006',
    '04100007', '04100008', '04100009'
  ]));

var CLASS_VALUES = [1, 2, 3, 4];
var CLASS_NAMES  = ['Winter hardy', 'Winter kill', 'Spring emergent', 'No cover'];
var PALETTE      = ['1FA418', 'F3EF0C', '0C19F3', 'F90B0B'];  // green, yellow, blue, red

// ---- COMPOSITES -------------------------------------------------------------

function compositeName(source, year) {
  return COMPOSITE_FOLDER + '/' + source + '_two_composites_' + year +
         (COMPOSITE_NAMING === 'season' ? '_' + (year + 1) : '');
}

function compositeFor(year) {
  var source = HISTARFM_SEASONS.indexOf(year) !== -1 ? 'HISTARFM' : 'Landsat';
  return ee.Image(compositeName(source, year)).select(PREDICTORS);
}

// ---- LABELED DATA -----------------------------------------------------------

// Predictor values at the labeled points. Points without a value for every
// predictor (masked pixels, or tables missing a predictor column) are dropped.
function samplePoints(points) {
  if (!SAMPLE_FROM_COMPOSITES) {
    return points.filter(ee.Filter.notNull(PREDICTORS.concat(['cover'])));
  }
  // Each point is sampled from the composite of its own season only
  return ee.FeatureCollection(SEASON_START_YEARS.map(function(year) {
    return compositeFor(year).sampleRegions({
      collection: points.filter(ee.Filter.eq('season_start_year', year)),
      properties: ['cover', 'season_start_year'],
      scale: 30,
      tileScale: 4
    });
  })).flatten().filter(ee.Filter.notNull(PREDICTORS));
}

// What the labeled tables contain, to check they fit the chosen mode
function describe(label, points) {
  var first = ee.Feature(points.first());
  print(label + ': properties of the first point', first.propertyNames());
  print(label + ': first point has a location', ee.Algorithms.IsEqual(first.geometry(), null).not());
  print(label + ': points with season_start_year',
        points.filter(ee.Filter.notNull(['season_start_year'])).size());
}

var trainingPoints = ee.FeatureCollection(TRAINING_DATA);
var testingPoints  = ee.FeatureCollection(TESTING_DATA);
var training = samplePoints(trainingPoints);
var testing  = samplePoints(testingPoints);

if (SAMPLE_FROM_COMPOSITES) {
  // Sampling needs point locations and a season for every point
  describe('Training data', trainingPoints);
  describe('Testing data', testingPoints);
}
if (TRAINING_DATA === TESTING_DATA) {
  print('WARNING: TRAINING_DATA and TESTING_DATA are the same table, so the accuracy is not an independent test.');
}

print('Training points:', trainingPoints.size(), 'with predictor values:', training.size());
print('Testing points:',  testingPoints.size(),  'with predictor values:', testing.size());
print('Training points per class:', training.aggregate_histogram('cover'));
print('(Points on pixels that are not corn or soybean, or outside the seasons listed, are dropped.)');

// ---- TRAIN ------------------------------------------------------------------

var rfParams = {
  numberOfTrees: NUMBER_OF_TREES,
  variablesPerSplit: VARIABLES_PER_SPLIT,
  minLeafPopulation: MIN_LEAF_POPULATION,
  seed: RANDOM_SEED
};
if (MAX_NODES) rfParams.maxNodes = MAX_NODES;

var classifier = ee.Classifier.smileRandomForest(rfParams)
  .train({features: training, classProperty: 'cover', inputProperties: PREDICTORS});

// ---- ACCURACY ---------------------------------------------------------------

var validated = testing.classify(classifier);
var errorMatrix = validated.errorMatrix('cover', 'classification', CLASS_VALUES);

if (SHOW_RESULTS_IN_CONSOLE) {
  print('Classes (rows = reference, columns = predicted):', CLASS_NAMES);
  print('Validation error matrix:', errorMatrix);
  print('Validation overall accuracy:', errorMatrix.accuracy());
  print('Kappa:', errorMatrix.kappa());
  print("Producer's accuracy (per class):", errorMatrix.producersAccuracy());
  print("User's accuracy (per class):", errorMatrix.consumersAccuracy());
} else {
  print('Console results are off (SHOW_RESULTS_IN_CONSOLE = false). Run the exports in the',
        'Tasks tab: cover_crop_accuracy holds the accuracy assessment.');
}

// Variable importance and out-of-bag error (optional; see COMPUTE_IMPORTANCE)
if (COMPUTE_IMPORTANCE) {
  var explain = ee.Dictionary(classifier.explain());
  var importance = ee.Feature(null, ee.Dictionary(explain.get('importance')))
    .set('oob_error', explain.get('outOfBagErrorEstimate'));
  if (SHOW_RESULTS_IN_CONSOLE) {
    print('Out-of-bag error estimate:', explain.get('outOfBagErrorEstimate'));
    print(ui.Chart.feature.byProperty(ee.Feature(null, ee.Dictionary(explain.get('importance'))))
      .setChartType('ColumnChart')
      .setOptions({title: 'Random forest variable importance', legend: {position: 'none'},
                   hAxis: {title: 'Predictor'}, vAxis: {title: 'Importance'}}));
  }
  Export.table.toDrive({
    collection: ee.FeatureCollection([importance]),
    description: 'cover_crop_variable_importance',
    folder: DRIVE_FOLDER,
    fileFormat: 'CSV'
  });
}

// Validation table and accuracy summary
Export.table.toDrive({
  collection: validated,
  description: 'cover_crop_validation_points',
  folder: DRIVE_FOLDER,
  fileFormat: 'CSV'
});
Export.table.toDrive({
  collection: ee.FeatureCollection([ee.Feature(null, {
    error_matrix: errorMatrix.array().toList(),
    overall_accuracy: errorMatrix.accuracy(),
    kappa: errorMatrix.kappa(),
    producers_accuracy: errorMatrix.producersAccuracy().toList(),
    users_accuracy: errorMatrix.consumersAccuracy().toList(),
    n_training: training.size(),
    n_testing: testing.size()
  })]),
  description: 'cover_crop_accuracy',
  folder: DRIVE_FOLDER,
  fileFormat: 'CSV'
});

// ---- CLASSIFY AND EXPORT ----------------------------------------------------

function classify(year) {
  return compositeFor(year).classify(classifier).rename('cover_class').toByte()
    .set({season: year + '-' + (year + 1), season_start_year: year,
          source: HISTARFM_SEASONS.indexOf(year) !== -1 ? 'HISTARFM' : 'Landsat'});
}

var previewYear = SEASON_START_YEARS[SEASON_START_YEARS.length - 1];
Map.centerObject(roi, 8);
if (SHOW_RESULTS_IN_CONSOLE) {
  Map.addLayer(classify(previewYear), {min: 1, max: 4, palette: PALETTE},
               'Cover crop classes ' + previewYear + '-' + (previewYear + 1));
}
Map.addLayer(ee.Image().byte().paint(roi, 1, 2), {palette: '000000'}, 'Maumee River Watershed');

if (COMPOSITE_FOLDER.indexOf('your-cloud-project') !== -1 ||
    OUTPUT_FOLDER.indexOf('your-cloud-project') !== -1) {
  print('Set the asset paths in the SETTINGS block before running.');
}

SEASON_START_YEARS.forEach(function(year) {
  var classes = classify(year);

  if (EXPORT_CLASS_MAPS_TO_ASSETS) {
    var name = 'cover_crop_classes_' + year + '_' + (year + 1);
    Export.image.toAsset({
      image: classes,
      description: name,
      assetId: OUTPUT_FOLDER + '/' + name,
      region: roi.geometry().bounds(),
      scale: 30,
      crs: 'EPSG:4326',
      pyramidingPolicy: {'.default': 'mode'},
      maxPixels: 1e13
    });
  }

  if (EXPORT_BINARY_MAPS_TO_DRIVE) {
    // 1 = cover crop (classes 1-3), 0 = no cover (class 4); labeled by the fall year
    Export.image.toDrive({
      image: classes.lt(4).rename('cover').toByte(),
      description: year + '_reclassified',
      folder: DRIVE_FOLDER,
      region: roi.geometry().bounds(),
      scale: 30,
      crs: 'EPSG:4326',
      maxPixels: 1e13
    });
  }
});
