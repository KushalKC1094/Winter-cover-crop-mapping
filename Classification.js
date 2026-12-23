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

// Asset folder with the composites from parts 1 and 2
var COMPOSITE_FOLDER = 'users/kessi9400/Landsat7_8_oct_april_two_composites_with_CDL';

// Seasons to classify, by the year of the fall (2008 = 2008-09)
var SEASON_START_YEARS = [2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019];

// Seasons that use the HISTARFM composites (part 2) instead of Landsat (part 1)
var HISTARFM_SEASONS = [];

// Labeled points (see header)
var TRAINING_DATA = 'users/kessi9400/Landsat7_8_oct_april_two_composites_with_CDL/testGEE_extended';
var TESTING_DATA  = 'users/kessi9400/Landsat7_8_oct_april_two_composites_with_CDL/testGEE_extended';
var SAMPLE_FROM_COMPOSITES = true;

// Predictors and random forest settings from the original script
var PREDICTORS = ['ndvi_max', 'ndvi_min', 'ndvi_min_1', 'ndvi_max_1',
                  'SWIR1_median', 'SWIR1_median_1', 'SWIR2_median', 'SWIR2_median_1'];
var NUMBER_OF_TREES = 500;
var VARIABLES_PER_SPLIT = 2;
var RANDOM_SEED = 0;

// Outputs
var OUTPUT_FOLDER = 'projects/your-cloud-project/assets/cover_crop_maps';  // assets
var DRIVE_FOLDER = 'GEE_cover_crop_mapping';                               // binary maps
var EXPORT_CLASS_MAPS_TO_ASSETS = true;
var EXPORT_BINARY_MAPS_TO_DRIVE = true;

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

function compositeFor(year) {
  var source = HISTARFM_SEASONS.indexOf(year) !== -1 ? 'HISTARFM' : 'Landsat';
  return ee.Image(COMPOSITE_FOLDER + '/' + source + '_two_composites_' + year)
    .select(PREDICTORS);
}

// ---- LABELED DATA -----------------------------------------------------------

// Predictor values at the labeled points, from the composite of each point's season
function samplePoints(points) {
  if (!SAMPLE_FROM_COMPOSITES) return points;
  
  // Check if the property 'season_start_year' exists in the points
  var hasSeasonProperty = ee.Feature(points.first()).propertyNames().contains('season_start_year');

  return ee.FeatureCollection(SEASON_START_YEARS.map(function(year) {
    // If property exists, filter by year. Otherwise, use all points for every year.
    var pointsToSample = ee.Algorithms.If(
      hasSeasonProperty,
      points.filter(ee.Filter.eq('season_start_year', year)),
      points
    );
    
    return compositeFor(year).sampleRegions({
      collection: ee.FeatureCollection(pointsToSample),
      properties: ['cover', 'season_start_year'],
      scale: 30,
      tileScale: 4
    });
  })).flatten().filter(ee.Filter.notNull(PREDICTORS)); // Remove masked pixels
}

var trainingPoints = ee.FeatureCollection(TRAINING_DATA);
var testingPoints  = ee.FeatureCollection(TESTING_DATA);
var training = samplePoints(trainingPoints);
var testing  = samplePoints(testingPoints);

print('Training points:', trainingPoints.size(), 'with predictor values:', training.size());
print('Testing points:',  testingPoints.size(),  'with predictor values:', testing.size());
print('Training points per class:', training.aggregate_histogram('cover'));
print('(Points on pixels that are not corn or soybean, or outside the seasons listed, are dropped.)');

// ---- TRAIN ------------------------------------------------------------------

var classifier = ee.Classifier.smileRandomForest({
    numberOfTrees: NUMBER_OF_TREES,
    variablesPerSplit: VARIABLES_PER_SPLIT,
    seed: RANDOM_SEED
  })
  .train({features: training, classProperty: 'cover', inputProperties: PREDICTORS});

// ---- ACCURACY ---------------------------------------------------------------

var explain = ee.Dictionary(classifier.explain());
print('Out-of-bag error estimate:', explain.get('outOfBagErrorEstimate'));
print('Training (resubstitution) accuracy, not an independent test:',
      classifier.confusionMatrix().accuracy());

var validated = testing.classify(classifier);
var errorMatrix = validated.errorMatrix('cover', 'classification', CLASS_VALUES);
print('Classes (rows = reference, columns = predicted):', CLASS_NAMES);
print('Validation error matrix:', errorMatrix);
print('Validation overall accuracy:', errorMatrix.accuracy());
print('Kappa:', errorMatrix.kappa());
print("Producer's accuracy (per class):", errorMatrix.producersAccuracy());
print("User's accuracy (per class):", errorMatrix.consumersAccuracy());

// Variable importance
var importance = ee.Feature(null, ee.Dictionary(explain.get('importance')));
print(ui.Chart.feature.byProperty(importance)
  .setChartType('ColumnChart')
  .setOptions({title: 'Random forest variable importance', legend: {position: 'none'},
               hAxis: {title: 'Predictor'}, vAxis: {title: 'Importance'}}));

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
    oob_error: explain.get('outOfBagErrorEstimate')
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
Map.addLayer(classify(previewYear), {min: 1, max: 4, palette: PALETTE},
             'Cover crop classes ' + previewYear + '-' + (previewYear + 1));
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
