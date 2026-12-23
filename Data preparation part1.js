// =============================================================================
// Landsat_seasonal_composites.js
//
// Data preparation, part 1, for winter cover crop classification in the Maumee River
// Watershed: two Landsat composites per cover crop season, masked to the corn
// and soybean fields of the preceding summer.
// Used in: KC, Zhao, Romanko & Khanal (2021), Remote Sensing 13(14), 2689.
//
// For each season (fall of year Y to spring of year Y+1):
//   1. Landsat 5 TM, 7 ETM+ and 8 OLI surface reflectance (Collection 2),
//      clouds, cloud shadows and snow masked, TM/ETM+ harmonized to OLI.
//   2. Two composites:  first  = October-December of Y
//                       second = January-April of Y+1
//      Each has median Blue, Green, Red, NIR, SWIR1, SWIR2, NDVI, NGRDI, DVI
//      and RVI, plus the minimum, maximum and mean NDVI.
//   3. Masked to corn and soybean pixels in the USDA NASS Cropland Data Layer
//      for year Y (the crop grown before the cover crop season).
//   4. The two composites are stacked into one 26-band image and exported.
//
// Output (Earth Engine assets): <ASSET_FOLDER>/Landsat_two_composites_<Y>_<Y+1>,
//   one image per season, 30 m, EPSG:4326
//   Bands of the first composite:  Blue_median ... rvi_median, ndvi_min,
//                                  ndvi_max, ndvi_mean
//   Bands of the second composite: the same names with the suffix _1
//
// How to run:
//   1. Create the asset folder (Assets tab > NEW > Folder) and set
//      ASSET_FOLDER in the SETTINGS block to its path, then click Run.
//   2. Check the Console: the number of Landsat images per composite.
//   3. Open the Tasks tab and click Run on each export.
//
// Changes from the original script:
//   - Landsat Collection 2 (Collection 1 has been retired from Earth Engine).
//     Collection 2 uses different band names, scaling and QA bits; reflectance
//     values differ slightly from Collection 1, so results will not exactly
//     match the paper.
//   - Public watershed boundary (USGS WBD) instead of a private asset.
//   - All seasons generated in a loop, with one export per season. (The
//     original exported the 2009-10 composites under the name "2008".)
// =============================================================================

// ---- SETTINGS ---------------------------------------------------------------

// Cover crop seasons to process, by the year of the fall (2008 = 2008-09)
var SEASON_START_YEARS = [2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019];
var MAX_CLOUD_COVER = 50;          // % cloud cover per Landsat scene
// Earth Engine asset folder for the outputs. It must exist before exporting:
// create it in the Assets tab (NEW > Folder), then paste its path here.
var ASSET_FOLDER = 'projects/your-cloud-project/assets/cover_crop_composites';

// Maumee River Watershed: its seven HUC-8 subbasins (USGS Watershed Boundary Dataset)
var roi = ee.FeatureCollection('USGS/WBD/2017/HUC08')
  .filter(ee.Filter.inList('huc8', [
    '04100003', '04100004', '04100005', '04100006',
    '04100007', '04100008', '04100009'
  ]));

// ---- CROPLAND DATA LAYER ----------------------------------------------------

var cdl = ee.ImageCollection('USDA/NASS/CDL');
var CORN = 1, SOYBEAN = 5;

// Corn and soybean mask for one year
function cornSoyMask(year) {
  var crop = ee.Image(cdl.filter(ee.Filter.eq('system:index', String(year))).first())
    .select('cropland');
  return crop.eq(CORN).or(crop.eq(SOYBEAN)).selfMask().clip(roi);
}

// ---- LANDSAT COLLECTION 2 ---------------------------------------------------

var oliCol = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2');   // Landsat 8 OLI
var etmCol = ee.ImageCollection('LANDSAT/LE07/C02/T1_L2');   // Landsat 7 ETM+
var tmCol  = ee.ImageCollection('LANDSAT/LT05/C02/T1_L2');   // Landsat 5 TM

var BANDS = ['Blue', 'Green', 'Red', 'NIR', 'SWIR1', 'SWIR2'];

// Mask clouds (bit 3), cloud shadows (bit 4) and snow (bit 5), and dilated
// clouds (bit 1), then scale surface reflectance to 0-1
function maskAndScale(img, srBands) {
  var qa = img.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(1 << 1).eq(0)
    .and(qa.bitwiseAnd(1 << 3).eq(0))
    .and(qa.bitwiseAnd(1 << 4).eq(0))
    .and(qa.bitwiseAnd(1 << 5).eq(0));
  return img.select(srBands, BANDS)
    .multiply(0.0000275).add(-0.2)
    .updateMask(clear)
    .copyProperties(img, ['system:time_start']);
}

// ETM+ (and TM) to OLI harmonization coefficients (Roy et al., 2016),
// for reflectance in 0-1 units
var SLOPES = ee.Image.constant([0.8474, 0.8483, 0.9047, 0.8462, 0.8937, 0.9071]);
var ITCPS  = ee.Image.constant([0.0003, 0.0088, 0.0061, 0.0412, 0.0254, 0.0172]);

function prepOli(img) {
  return ee.Image(maskAndScale(img, ['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7']));
}

function prepEtmTm(img) {
  var sr = ee.Image(maskAndScale(img, ['SR_B1', 'SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B7']));
  return ee.Image(sr.multiply(SLOPES).add(ITCPS).rename(BANDS)
    .copyProperties(img, ['system:time_start']));
}

// Vegetation indices
function addIndices(img) {
  var ndvi  = img.normalizedDifference(['NIR', 'Red']).rename('ndvi');
  var ngrdi = img.normalizedDifference(['Green', 'Red']).rename('ngrdi');
  var dvi   = img.select('NIR').subtract(img.select('Red')).rename('dvi');
  var rvi   = img.select('NIR').divide(img.select('Red')).rename('rvi');
  return img.addBands([ndvi, ngrdi, dvi, rvi]);
}

// Landsat images for a date range
function landsatImages(start, end) {
  var filter = ee.Filter.and(
    ee.Filter.bounds(roi),
    ee.Filter.date(start, end),
    ee.Filter.lt('CLOUD_COVER', MAX_CLOUD_COVER));
  return oliCol.filter(filter).map(prepOli)
    .merge(etmCol.filter(filter).map(prepEtmTm))
    .merge(tmCol.filter(filter).map(prepEtmTm))
    .map(addIndices);
}

// Composite: medians of all bands, plus minimum, maximum and mean NDVI
function composite(start, end) {
  var images = landsatImages(start, end);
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
  print(year + '-' + (year + 1) + ' Landsat images (Oct-Dec, Jan-Apr):',
        landsatImages(year + '-10-01', year + '-12-31').size(),
        landsatImages((year + 1) + '-01-01', (year + 1) + '-04-30').size());
});

var previewYear = SEASON_START_YEARS[SEASON_START_YEARS.length - 1];
var preview = seasonStack(previewYear);
Map.centerObject(roi, 8);
Map.addLayer(preview, {bands: ['Red_median', 'Green_median', 'Blue_median'],
                       min: 0.03, max: 0.18, gamma: [1.2, 2, 1.2]},
             previewYear + ' Oct-Dec composite');
Map.addLayer(preview, {bands: ['Red_median_1', 'Green_median_1', 'Blue_median_1'],
                       min: 0.03, max: 0.18, gamma: [1.2, 2, 1.2]},
             (previewYear + 1) + ' Jan-Apr composite');
Map.addLayer(ee.Image().byte().paint(roi, 1, 2), {palette: '000000'}, 'Maumee River Watershed');

// ---- EXPORTS ----------------------------------------------------------------
// These create tasks in the Tasks tab. Click Run on each one to start it.
// An export fails if an asset with the same name already exists in the folder:
// delete it first to re-export.

if (ASSET_FOLDER.indexOf('your-cloud-project') !== -1) {
  print('Set ASSET_FOLDER in the SETTINGS block before exporting.');
}

SEASON_START_YEARS.forEach(function(year) {
  var name = 'Landsat_two_composites_' + year + '_' + (year + 1);
  Export.image.toAsset({
    image: seasonStack(year).set({
      season: year + '-' + (year + 1),
      season_start_year: year,
      cdl_year: year,
      source: 'Landsat'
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
