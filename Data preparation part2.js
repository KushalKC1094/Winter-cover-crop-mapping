// =============================================================================
// HISTARFM_seasonal_composites.js
//
// Data preparation, part 2: the same two seasonal composites as
// Landsat_seasonal_composites.js, built from HISTARFM gap-filled imagery
// (monthly Landsat-MODIS fusion, 30 m) for seasons where Landsat images alone
// leave gaps (clouds, snow, Landsat 7 SLC-off stripes, the 2012-13 gap between
// Landsat 5 and Landsat 8).
// Used in: KC, Zhao, Romanko & Khanal (2021), Remote Sensing 13(14), 2689.
//
// For each season (fall of year Y to spring of year Y+1):
//   1. HISTARFM monthly reflectance (Blue, Green, Red, NIR, SWIR1, SWIR2).
//   2. Two composites:  first  = October-December of Y   (3 monthly images)
//                       second = January-April of Y+1    (4 monthly images)
//      Each has median Blue ... SWIR2, NDVI, NGRDI, DVI and RVI, plus the
//      minimum, maximum and mean NDVI.
//   3. Masked to corn and soybean pixels in the Cropland Data Layer for year Y.
//   4. The two composites are stacked into one 26-band image and exported.
//
// Output (Earth Engine assets): <ASSET_FOLDER>/HISTARFM_two_composites_<Y>_<Y+1>,
//   30 m, EPSG:4326, with the same band names as the Landsat composites, so
//   either can be used in the same classification.
//
// Before running:
//   - Join the "HISTARFM collection" Google group with the account you use for
//     Earth Engine, or the collection will not load. HISTARFM covers the
//     contiguous U.S. from January 2009 to October 2021 (seasons 2009-10 to
//     2020-21) and is licensed CC BY-NC 4.0.
//   - Create the asset folder (Assets tab > NEW > Folder) and set ASSET_FOLDER.
//   - Click Run, then start each export from the Tasks tab.
//
// Changes from the original script:
//   - Public watershed boundary (USGS WBD) instead of a private asset.
//   - All selected seasons exported in a loop. (The original built four
//     seasons but exported only 2017-18, under the name "2008".)
//   - Optional harmonization to Landsat 8 OLI (off by default, as in the
//     original; see HARMONIZE_TO_OLI).
// =============================================================================

// ---- SETTINGS ---------------------------------------------------------------

// Seasons to fill with HISTARFM, by the year of the fall (2009 = 2009-10).
// The original script used these four.
var SEASON_START_YEARS = [2009, 2012, 2014, 2017];

// Earth Engine asset folder for the outputs (must exist; can be the same
// folder as the Landsat composites)
var ASSET_FOLDER = 'projects/your-cloud-project/assets/cover_crop_composites';

// HISTARFM reflectance follows Landsat 5/7 band definitions. The Landsat
// composites are harmonized to Landsat 8 OLI. Set true to apply the same
// ETM+-to-OLI coefficients here, so both sources share one reflectance scale.
// false reproduces the original script.
var HARMONIZE_TO_OLI = false;

// Maumee River Watershed: its seven HUC-8 subbasins (USGS Watershed Boundary Dataset)
var roi = ee.FeatureCollection('USGS/WBD/2017/HUC08')
  .filter(ee.Filter.inList('huc8', [
    '04100003', '04100004', '04100005', '04100006',
    '04100007', '04100008', '04100009'
  ]));

// ---- CROPLAND DATA LAYER ----------------------------------------------------

var cdl = ee.ImageCollection('USDA/NASS/CDL');
var CORN = 1, SOYBEAN = 5;

function cornSoyMask(year) {
  var crop = ee.Image(cdl.filter(ee.Filter.eq('system:index', String(year))).first())
    .select('cropland');
  return crop.eq(CORN).or(crop.eq(SOYBEAN)).selfMask().clip(roi);
}

// ---- HISTARFM ---------------------------------------------------------------

var histarfm = ee.ImageCollection('projects/KalmanGFwork/GFLandsat_V1');
var BANDS = ['Blue', 'Green', 'Red', 'NIR', 'SWIR1', 'SWIR2'];

// ETM+ to OLI coefficients (Roy et al., 2016), reflectance in 0-1 units
var SLOPES = ee.Image.constant([0.8474, 0.8483, 0.9047, 0.8462, 0.8937, 0.9071]);
var ITCPS  = ee.Image.constant([0.0003, 0.0088, 0.0061, 0.0412, 0.0254, 0.0172]);

// Select and rename bands; reflectance is stored x10000
function prepHistarfm(img) {
  var sr = img.select(
      ['B1_mean_post', 'B2_mean_post', 'B3_mean_post', 'B4_mean_post', 'B5_mean_post', 'B7_mean_post'],
      BANDS)
    .multiply(0.0001);
  if (HARMONIZE_TO_OLI) sr = sr.multiply(SLOPES).add(ITCPS).rename(BANDS);
  return ee.Image(sr.copyProperties(img, ['system:time_start']));
}

// Vegetation indices
function addIndices(img) {
  var ndvi  = img.normalizedDifference(['NIR', 'Red']).rename('ndvi');
  var ngrdi = img.normalizedDifference(['Green', 'Red']).rename('ngrdi');
  var dvi   = img.select('NIR').subtract(img.select('Red')).rename('dvi');
  var rvi   = img.select('NIR').divide(img.select('Red')).rename('rvi');
  return img.addBands([ndvi, ngrdi, dvi, rvi]);
}

function histarfmImages(start, end) {
  return histarfm.filterBounds(roi).filterDate(start, end)
    .map(prepHistarfm).map(addIndices);
}

// Composite: medians of all bands, plus minimum, maximum and mean NDVI
function composite(start, end) {
  var images = histarfmImages(start, end);
  var ndvi = images.select('ndvi');
  return images.reduce(ee.Reducer.median())
    .addBands(ndvi.reduce(ee.Reducer.min()))
    .addBands(ndvi.reduce(ee.Reducer.max()))
    .addBands(ndvi.reduce(ee.Reducer.mean()))
    .toFloat();
}

// Two composites for one season, masked to the preceding summer's corn and
// soybean, stacked into one image (second composite's bands get suffix _1)
function seasonStack(year) {
  var mask = cornSoyMask(year);
  var first  = composite(year + '-10-01', year + '-12-31').updateMask(mask);
  var second = composite((year + 1) + '-01-01', (year + 1) + '-04-30').updateMask(mask);
  var secondNames = second.bandNames().map(function(b) { return ee.String(b).cat('_1'); });
  return first.addBands(second.rename(secondNames)).clip(roi);
}

// ---- CHECK ------------------------------------------------------------------

SEASON_START_YEARS.forEach(function(year) {
  if (year < 2009 || year > 2020) {
    print('WARNING: HISTARFM does not cover the ' + year + '-' + (year + 1) + ' season.');
  }
  print(year + '-' + (year + 1) + ' HISTARFM images (expect 3 Oct-Dec, 4 Jan-Apr):',
        histarfmImages(year + '-10-01', year + '-12-31').size(),
        histarfmImages((year + 1) + '-01-01', (year + 1) + '-04-30').size());
});

var previewYear = SEASON_START_YEARS[SEASON_START_YEARS.length - 1];
var preview = seasonStack(previewYear);
Map.centerObject(roi, 8);
Map.addLayer(preview, {bands: ['Red_median', 'Green_median', 'Blue_median'],
                       min: 0.03, max: 0.18, gamma: [1.2, 2, 1.2]},
             previewYear + ' Oct-Dec composite (HISTARFM)');
Map.addLayer(preview, {bands: ['Red_median_1', 'Green_median_1', 'Blue_median_1'],
                       min: 0.03, max: 0.18, gamma: [1.2, 2, 1.2]},
             (previewYear + 1) + ' Jan-Apr composite (HISTARFM)');
Map.addLayer(ee.Image().byte().paint(roi, 1, 2), {palette: '000000'}, 'Maumee River Watershed');

// ---- EXPORTS ----------------------------------------------------------------
// These create tasks in the Tasks tab. Click Run on each one to start it.
// An export fails if an asset with the same name already exists in the folder:
// delete it first to re-export.

if (ASSET_FOLDER.indexOf('your-cloud-project') !== -1) {
  print('Set ASSET_FOLDER in the SETTINGS block before exporting.');
}

SEASON_START_YEARS.forEach(function(year) {
  var name = 'HISTARFM_two_composites_' + year + '_' + (year + 1);
  Export.image.toAsset({
    image: seasonStack(year).set({
      season: year + '-' + (year + 1),
      season_start_year: year,
      cdl_year: year,
      source: 'HISTARFM',
      harmonized_to_oli: HARMONIZE_TO_OLI ? 1 : 0
    }),
    description: name,
    assetId: ASSET_FOLDER + '/' + name,
    region: roi.geometry().bounds(),
    scale: 30,
    crs: 'EPSG:4326',
    pyramidingPolicy: {'.default': 'mean'},
    maxPixels: 1e13
  });
});
