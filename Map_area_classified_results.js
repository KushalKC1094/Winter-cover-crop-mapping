// =============================================================================
// Map_area_classified_results.js
//
// Area of each winter cover crop category per season, maps of the classified
// results, and GeoTIFF exports of the classified maps, from the outputs of
// Classification.js.
// Used in: KC, Zhao, Romanko & Khanal (2021), Remote Sensing 13(14), 2689.
//
// Classes: 1 = winter hardy, 2 = winter kill, 3 = spring emergent, 4 = no cover
// (corn and soybean fields only, from the Cropland Data Layer).
//
// Outputs:
//   Console: a table and a chart of the share of each category per season,
//            and the classified maps (with the composites of one season).
//   Google Drive:
//     cover_crop_area_by_season.csv   one row per season: area (km2) and share
//                                     (% of classified corn and soybean area)
//                                     of each category, and of all cover crops
//                                     together (classes 1-3)
//     cover_crop_classes_<Y>_<Y+1>.tif  four-class map per season, 30 m
//
// How to run: run Classification.js first (its asset exports), edit
// SETTINGS, click Run, then start the exports from the Tasks tab.
//
// Changes from the original script:
//   - All seasons in a loop. The original computed one season at a time (its
//     loop passed image names as text and was commented out), returned only
//     the no-cover share, and printed it under the label "2008" for 2019.
//   - The area, share and total of every category are reported and exported.
//   - Areas computed at 30 m (the original used 500 m, which approximates
//     the area of small fields); see AREA_SCALE.
//   - GeoTIFFs exported in EPSG:4326 by default, the same projection as the
//     yield analysis in GEE-data_large_scale_yield_modeling (the original
//     used UTM zone 17N, EPSG:32617; see EXPORT_CRS).
//   - Public watershed boundary (USGS WBD) instead of a private asset.
// =============================================================================

// ---- SETTINGS ---------------------------------------------------------------

// Which data to use (see "Quick start" in the README):
//   'author_data'  : the author's composites and labeled training and testing
//                    data, shared publicly. Set CLASS_FOLDER to the
//                    OUTPUT_FOLDER used in Classification.js and run. The settings marked
//                    [from_scratch] are then replaced automatically.
//   'from_scratch' : your own composites (from the two data preparation
//                    scripts) and your own labeled points.
var WORKFLOW = 'author_data';
var AUTHOR_FOLDER = 'users/kessi9400/Landsat7_8_oct_april_two_composites_with_CDL';

// Asset folders: four-class maps from Classification.js (its OUTPUT_FOLDER), and composites from
// Data_preparation_part1.js and Data_preparation_part2.js (for the map only)
var CLASS_FOLDER = 'projects/your-cloud-project/assets/cover_crop_maps';
var COMPOSITE_FOLDER = 'projects/your-cloud-project/assets/cover_crop_composites';   // [from_scratch]

// Seasons, by the year of the fall (2008 = 2008-09)
var SEASON_START_YEARS = [2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019];
var HISTARFM_SEASONS = [2009, 2012, 2014, 2017];   // [from_scratch] as in Classification.js
// How the composite assets are named:
//   'season': <source>_two_composites_<Y>_<Y+1>  (Data preparation scripts in this repository)
//   'year':   <source>_two_composites_<Y>        (the original composites)
var COMPOSITE_NAMING = 'season';   // [from_scratch]
var MAP_SEASON = 2019;             // season whose composites are shown on the map

// Optional field polygons to show on the map (e.g. fields with known cover
// crop status); leave empty to skip
var FIELDS = '';

var AREA_SCALE = 30;               // m; the original used 500
var EXPORT_GEOTIFFS = true;
var EXPORT_CRS = 'EPSG:4326';      // the original used 'EPSG:32617'
var DRIVE_FOLDER = 'GEE_cover_crop_mapping';

// ---- WORKFLOW PRESET ----------------------------------------------------------
if (WORKFLOW === 'author_data') {
  COMPOSITE_FOLDER = AUTHOR_FOLDER;
  COMPOSITE_NAMING = 'year';
  HISTARFM_SEASONS = [];
}
print('Workflow:', WORKFLOW);

// Maumee River Watershed (USGS Watershed Boundary Dataset)
var roi = ee.FeatureCollection('USGS/WBD/2017/HUC08')
  .filter(ee.Filter.inList('huc8', [
    '04100003', '04100004', '04100005', '04100006',
    '04100007', '04100008', '04100009'
  ]));

var CLASS_VALUES = [1, 2, 3, 4];
var CLASS_KEYS   = ['winter_hardy', 'winter_kill', 'spring_emergent', 'no_cover'];
var CLASS_NAMES  = ['Winter hardy', 'Winter kill', 'Spring emergent', 'No cover'];
var PALETTE      = ['1FA418', 'F3EF0C', '0C19F3', 'F90B0B'];  // green, yellow, blue, red

// ---- AREA PER CATEGORY ------------------------------------------------------

function classified(year) {
  return ee.Image(CLASS_FOLDER + '/cover_crop_classes_' + year + '_' + (year + 1))
    .select(0).clip(roi);
}

// Area (km2) and share (%) of each category, and of all cover crops, in one season
function seasonAreas(year) {
  var sums = ee.Image.pixelArea().divide(1e6).addBands(classified(year)).reduceRegion({
    reducer: ee.Reducer.sum().group({groupField: 1, groupName: 'class'}),
    geometry: roi.geometry(),
    scale: AREA_SCALE,
    maxPixels: 1e13,
    tileScale: 4
  });
  // {"1": area, "2": area, ...}; a category absent from the map gets 0
  var byClass = ee.Dictionary(ee.List(sums.get('groups')).iterate(function(group, acc) {
    group = ee.Dictionary(group);
    return ee.Dictionary(acc).set(ee.Number(group.get('class')).format('%d'), group.get('sum'));
  }, ee.Dictionary({})));

  var areas = CLASS_VALUES.map(function(c) { return ee.Number(byClass.get(String(c), 0)); });
  var total = areas[0].add(areas[1]).add(areas[2]).add(areas[3]);
  var cover = areas[0].add(areas[1]).add(areas[2]);

  var props = {
    season: year + '-' + (year + 1),
    season_start_year: year,
    total_area_km2: total,
    cover_crop_area_km2: cover,
    pct_cover_crop: cover.divide(total).multiply(100)
  };
  CLASS_KEYS.forEach(function(key, i) {
    props['area_km2_' + key] = areas[i];
    props['pct_' + key] = areas[i].divide(total).multiply(100);
  });
  return ee.Feature(null, props);
}

var areaTable = ee.FeatureCollection(SEASON_START_YEARS.map(seasonAreas));

var columns = ['season', 'total_area_km2', 'cover_crop_area_km2', 'pct_cover_crop'];
CLASS_KEYS.forEach(function(key) { columns.push('area_km2_' + key); });
CLASS_KEYS.forEach(function(key) { columns.push('pct_' + key); });

print('Area of each category per season (km2 and % of classified corn and soybean area):',
      areaTable.select(columns));

print(ui.Chart.feature.byFeature(areaTable, 'season',
        CLASS_KEYS.map(function(key) { return 'pct_' + key; }))
  .setChartType('ColumnChart')
  .setSeriesNames(CLASS_NAMES)
  .setOptions({title: 'Winter cover on corn and soybean fields, Maumee River Watershed',
               isStacked: 'percent', colors: PALETTE.map(function(c) { return '#' + c; }),
               hAxis: {title: 'Season'}, vAxis: {title: 'Share of area'}}));

// ---- MAPS -------------------------------------------------------------------

var compositeSource = HISTARFM_SEASONS.indexOf(MAP_SEASON) !== -1 ? 'HISTARFM' : 'Landsat';
var composite = ee.Image(COMPOSITE_FOLDER + '/' + compositeSource + '_two_composites_' + MAP_SEASON +
                         (COMPOSITE_NAMING === 'season' ? '_' + (MAP_SEASON + 1) : ''));
Map.centerObject(roi, 8);
Map.addLayer(composite, {bands: ['Red_median', 'Green_median', 'Blue_median'],
                         min: 0.03, max: 0.18, gamma: [1.2, 2, 1.2]},
             MAP_SEASON + ' Oct-Dec composite', false);
Map.addLayer(composite, {bands: ['Red_median_1', 'Green_median_1', 'Blue_median_1'],
                         min: 0.03, max: 0.18, gamma: [1.2, 2, 1.2]},
             (MAP_SEASON + 1) + ' Jan-Apr composite', false);

SEASON_START_YEARS.forEach(function(year) {
  Map.addLayer(classified(year), {min: 1, max: 4, palette: PALETTE},
               'Classified ' + year + '-' + (year + 1), year === MAP_SEASON);
});
Map.addLayer(ee.Image().byte().paint(roi, 1, 2), {palette: '000000'}, 'Maumee River Watershed');
if (FIELDS) Map.addLayer(ee.FeatureCollection(FIELDS), {color: 'white'}, 'Fields', false);

// Legend
var legend = ui.Panel({style: {position: 'bottom-left', padding: '8px'}});
legend.add(ui.Label('Winter cover', {fontWeight: 'bold'}));
CLASS_NAMES.forEach(function(name, i) {
  legend.add(ui.Panel([
    ui.Label('', {backgroundColor: '#' + PALETTE[i], padding: '8px', margin: '2px 6px 2px 0'}),
    ui.Label(name, {margin: '2px 0'})
  ], ui.Panel.Layout.flow('horizontal')));
});
Map.add(legend);

// ---- EXPORTS ----------------------------------------------------------------
// These create tasks in the Tasks tab. Click Run on each one to start it.

Export.table.toDrive({
  collection: areaTable,
  description: 'cover_crop_area_by_season',
  folder: DRIVE_FOLDER,
  fileFormat: 'CSV',
  selectors: ['season_start_year'].concat(columns)
});

if (EXPORT_GEOTIFFS) {
  SEASON_START_YEARS.forEach(function(year) {
    Export.image.toDrive({
      image: classified(year).toByte(),
      description: 'cover_crop_classes_' + year + '_' + (year + 1),
      folder: DRIVE_FOLDER,
      region: roi.geometry().bounds(),
      scale: 30,
      crs: EXPORT_CRS,
      fileFormat: 'GeoTIFF',
      maxPixels: 1e13
    });
  });
}
