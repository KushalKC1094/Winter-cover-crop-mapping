# Winter Cover Crop Mapping

Historical research code for mapping winter cover crops in the Maumee River Watershed (Western Lake Erie Basin) using Google Earth Engine (GEE).

This repository contains Google Earth Engine scripts developed for research on the spatial and temporal patterns of winter cover crops in the Maumee River Watershed, using Landsat imagery, Landsat–MODIS fused imagery, vegetation indices, and random forest classification. It is preserved as a reference resource for students and researchers who wish to understand, reuse, or extend the existing workflows.

> **Repository status: Historical research code.** The scripts are preserved for future reference and are not actively maintained. Compatibility with current software, datasets, and Google Earth Engine assets has not necessarily been verified.

## Related Publication

> KC, K., Zhao, K., Romanko, M., & Khanal, S. (2021). Assessment of the spatial and temporal patterns of cover crops using remote sensing. *Remote Sensing*, 13(14), 2689. https://doi.org/10.3390/rs13142689

The paper mapped winter cover crops across the watershed for the 2008–09 to 2019–20 seasons with a random forest classifier trained on Landsat seasonal composites. It distinguished four categories (winter hardy, winter kill, spring emergent, and no cover), with an overall accuracy of 75%. The repository contains the paper's workflow, in the order the scripts are run:

1. `Data preparation part1.js`: Landsat composites for each season.
2. `Data preparation part2.js`: Landsat–MODIS fused (HISTARFM) composites for seasons where Landsat alone leaves gaps.
3. `Ground_truth_NDVI.js` (optional): NDVI time series of surveyed fields, to help assign their cover crop category when preparing ground truth. It does not feed into the classification code.
4. `Classification.js`: random forest classification into the four categories, trained and tested on labeled points you provide.
5. `Map_area_classified_results.js`: area of each category per season, maps, and GeoTIFFs of the classified results.
6. `Harmonic analysis NDVI.js`: cover crop phenology from a harmonic model of NDVI (independent of steps 1–5).

The resulting cover crop maps were later used to assess the yield and water quality effects of cover crops; see [GEE-data_large_scale_yield_modeling](https://github.com/KushalKC1094/GEE-data_large_scale_yield_modeling).

## Quick Start

There are two ways to run the workflow. Both run entirely in the [Google Earth Engine Code Editor](https://code.earthengine.google.com/) and need only a free Earth Engine account (registered with a Google Cloud project, free for noncommercial research). Nothing needs to be installed.

| | **Path A: use the author's data** | **Path B: run from scratch** |
|---|---|---|
| **Use when** | You want the classification, maps, and area statistics without preparing any data, and have been given access to the author's data. | You want to build everything yourself, for example with new seasons, a new study area, or updated imagery. |
| **You need** | An Earth Engine account and **access to the author's data, granted on request** (see below). | An Earth Engine account, **your own ground-truth points**, and access to HISTARFM for part 2. All other data are public. |
| **Scripts to run** | `Classification.js`, then `Map_area_classified_results.js` | `Data preparation part1.js`, `Data preparation part2.js`, then `Classification.js` and `Map_area_classified_results.js` |
| **Setting** | `WORKFLOW = 'author_data'` (the default) | `WORKFLOW = 'from_scratch'` |

**The author's data are not public.** They are available on request from the authors of the [paper](#related-publication). Include the Google account you use for Earth Engine, so the following assets in `users/kessi9400/Landsat7_8_oct_april_two_composites_with_CDL` can be shared with it:

| Asset | Contents |
|---|---|
| `Landsat_two_composites_2008` … `Landsat_two_composites_2019` | Seasonal composites used in the paper, one per season (2008 = 2008–09). |
| `trainGEE_extended` | Training points (38,632), with their class (`cover`) and predictor values sampled from the composites above. |
| `testGEE_extended` | Testing points (30,124), in the same format. |

### Path A: use the author's data

1. **Request access** to the author's data (see above). Until access is granted, the scripts stop with an "asset not found" or permission error.
2. **Create an asset folder for your results.** In the Code Editor's **Assets** tab, click **NEW → Folder** (e.g. `cover_crop_maps`). Its path looks like `projects/your-cloud-project/assets/cover_crop_maps`.
3. **Classify.** Open `Classification.js` in a new script. Leave `WORKFLOW = 'author_data'`, set `OUTPUT_FOLDER` to your folder, and click **Run**. In the **Tasks** tab, run:
   - `cover_crop_accuracy` and `cover_crop_validation_points`: the accuracy assessment (CSV files in Google Drive).
   - the 12 `cover_crop_classes_<Y>_<Y+1>` tasks: the four-class maps, saved to your asset folder.
   - optionally, the 12 `<Y>_reclassified` tasks: cover crop / no cover maps for the yield analysis.
4. **Wait for the map tasks to finish**, then open `Map_area_classified_results.js`. Leave `WORKFLOW = 'author_data'`, set `CLASS_FOLDER` to the same folder as `OUTPUT_FOLDER`, and click **Run**. The Console shows the area of each category per season and the maps; the **Tasks** tab exports the area table and GeoTIFFs.

The author's training and testing tables already contain predictor values sampled from the author's composites, so they only work with those composites. `WORKFLOW = 'author_data'` sets this up automatically; do not combine the author's tables with composites you make yourself.

### Path B: run from scratch

1. **Prepare the composites.** Run `Data preparation part1.js` (Landsat) and `Data preparation part2.js` (HISTARFM) and their export tasks. See [Running the data preparation](#running-the-data-preparation).
2. **Prepare your ground truth.** Upload your labeled points as two Earth Engine table assets, one for training and one for testing, each point with a location, its class in `cover` (1–4), and its season in `season_start_year`. `Ground_truth_NDVI.js` can help assign classes to surveyed fields ([optional](#labeling-the-ground-truth-optional)).
3. **Classify.** In `Classification.js`, set `WORKFLOW = 'from_scratch'`, then set `COMPOSITE_FOLDER`, `TRAINING_DATA`, `TESTING_DATA`, and `OUTPUT_FOLDER`. Run it and its export tasks. See [Running the classification](#running-the-classification).
4. **Summarize.** In `Map_area_classified_results.js`, set `WORKFLOW = 'from_scratch'` and the folders. See [Area and maps](#area-and-maps).

### What to expect

- **Results differ slightly from the paper.** Earth Engine can no longer run the paper's random forest with full-depth trees on this many points, so the trees are now limited (see [Model size](#running-the-classification)). Path B also uses newer Landsat data (Collection 2). The paper's own maps remain the reference for its reported figures.
- **Exports take time.** Each map covers the whole watershed at 30 m; expect minutes to hours per task. Results appear in the Tasks tab when done.

## Overview

The repository includes scripts and workflows related to:

- Building cloud-masked fall and late winter/spring Landsat composites for each cover crop season.
- Harmonizing Landsat 5 (TM) and Landsat 7 (ETM+) surface reflectance to Landsat 8 (OLI).
- Filling data gaps with HISTARFM gap-free Landsat–MODIS fused imagery.
- Calculating vegetation indices (NDVI, NGRDI, DVI, RVI) and seasonal NDVI statistics.
- Restricting the analysis to corn and soybean fields using the USDA NASS Cropland Data Layer (CDL).
- Random forest classification into four cover crop categories, with accuracy assessment and variable importance.
- Area and share of each cover crop category per season.
- Harmonic regression of NDVI to describe cover crop phenology per field.

## Repository Contents

All scripts are Google Earth Engine JavaScript and are run in the [GEE Code Editor](https://code.earthengine.google.com/).

| File | Description |
|---|---|
| `Data preparation part1.js` | **Data preparation for the paper, part 1.** Two Landsat composites per season (October–December and January–April) for 2008–09 to 2019–20, masked to the preceding summer's corn and soybean fields and saved as one 26-band Earth Engine asset per season. Updated to run as is; see [Running the data preparation](#running-the-data-preparation). |
| `Data preparation part2.js` | **Data preparation for the paper, part 2.** The same composites built from HISTARFM gap-filled imagery, for the seasons where Landsat alone leaves gaps (2009–10, 2012–13, 2014–15, and 2017–18 in the original script). Same band names and output format as part 1. |
| `Ground_truth_NDVI.js` | **Optional: help with labeling ground truth.** NDVI time series over each season for surveyed fields, charted and exported per field and date, to help decide each field's cover crop category. Not used by the classification code. See [Labeling the ground truth (optional)](#labeling-the-ground-truth-optional). |
| `Classification.js` | **Classification for the paper.** Trains a random forest on labeled points, reports accuracy and variable importance, and maps the four cover crop categories for every season. See [Running the classification](#running-the-classification). |
| `Map_area_classified_results.js` | **Area and maps for the paper.** Area (km²) and share of each cover crop category per season, a chart of the shares over time, maps of the classified results with a legend, and GeoTIFF exports of the four-class maps. See [Area and maps](#area-and-maps). |
| `Harmonic analysis NDVI.js` | **Phenology analysis for the paper.** Fits a harmonic model to Landsat 8 NDVI over each season (October–April) and charts and exports the observed and fitted NDVI per field. See [Running the harmonic analysis](#running-the-harmonic-analysis). |

Please inspect each script to understand its specific inputs, assumptions, dependencies, and expected outputs before using it.

## Running the Data Preparation

Both data preparation scripts are run the same way and produce assets with the same band names, so a classification can use either. `Data preparation part1.js` uses public datasets only. `Data preparation part2.js` also needs access to HISTARFM (step 1).

1. Register for [Google Earth Engine](https://code.earthengine.google.com/) with a Google Cloud project (free for noncommercial research). For part 2, also join the **"HISTARFM collection"** Google group with the same account; without it, the collection does not load. HISTARFM covers the contiguous U.S. from January 2009 to October 2021 (seasons 2009–10 to 2020–21) and is licensed CC BY-NC 4.0.
2. Create an asset folder for the outputs: in the Code Editor's **Assets** tab, click **NEW → Folder** (e.g. `cover_crop_composites`).
3. Create a new script, paste in the file, and set `ASSET_FOLDER` in the **SETTINGS** block to the folder's path (e.g. `projects/your-cloud-project/assets/cover_crop_composites`). Edit the seasons or cloud cover limit if needed.
4. Click **Run**. The **Console** lists the number of Landsat images in each composite, and the map previews the most recent season.
5. Open the **Tasks** tab and click **Run** on each export. Earth Engine does not start exports automatically. An export fails if an asset with the same name already exists; delete it first to re-export.

**Output:** one Earth Engine image asset per season (30 m, EPSG:4326), with corn and soybean pixels only:

- Part 1: `<ASSET_FOLDER>/Landsat_two_composites_<Y>_<Y+1>`
- Part 2: `<ASSET_FOLDER>/HISTARFM_two_composites_<Y>_<Y+1>`

Each asset carries the properties `season` (e.g. `2018-2019`), `season_start_year`, `cdl_year`, and `source` (`Landsat` or `HISTARFM`). Load one in another script with `ee.Image('<ASSET_FOLDER>/Landsat_two_composites_2018_2019')`. To share the composites, set the folder's permissions in the **Assets** tab.

| Bands | Contents |
|---|---|
| `Blue_median` … `SWIR2_median`, `ndvi_median`, `ngrdi_median`, `dvi_median`, `rvi_median`, `ndvi_min`, `ndvi_max`, `ndvi_mean` | October–December composite of year *Y* |
| Same names with the suffix `_1` | January–April composite of year *Y+1* |

**Method details**

- Part 1: Landsat 5 TM, 7 ETM+ and 8 OLI surface reflectance (Collection 2, Tier 1), scenes with less than 50% cloud cover.
- Clouds, cloud shadows, and snow masked with the `QA_PIXEL` band.
- TM and ETM+ harmonized to OLI with the coefficients of Roy et al. (2016).
- Part 2: HISTARFM monthly gap-free reflectance, so each composite combines 3 (October–December) or 4 (January–April) monthly images. HISTARFM follows Landsat 5/7 band definitions and is not harmonized to OLI by default, as in the original script; set `HARMONIZE_TO_OLI = true` to apply the same coefficients as part 1.
- Each season is masked with the CDL of the year of its fall (e.g. the 2018 CDL for 2018–19), the crop grown before the cover crop season.

**Differences from the original script used for the paper**

- The original used Landsat Collection 1, which has been retired from Earth Engine. Collection 2 has different band names, scaling, and processing, so reflectance values differ slightly and **results will not exactly match the paper**.
- The watershed boundary now comes from the public USGS Watershed Boundary Dataset (HUC-8 subbasins `04100003`–`04100009`) instead of a private asset.
- All seasons are generated in a loop with one export each. (The originals exported one season at a time, under the name `Landsat_two_composites_2008` whichever season it was.)
- Outputs are saved as Earth Engine assets instead of Google Drive files.
- Not included: the paper's ground-truth data.

## Labeling the Ground Truth (Optional)

This step is optional. `Classification.js` reads its training and testing points directly (see [Running the classification](#running-the-classification)), so if you already have labeled points, skip this step.

`Ground_truth_NDVI.js` helps when you have surveyed fields (roadside tillage transect surveys in the paper) but still need to decide which of the four categories each one belongs to. It charts and exports each field's Landsat 8 NDVI from October to April, and the shape of the curve guides the label:

| Category | NDVI pattern over the season |
|---|---|
| 1 Winter hardy | Rises in fall and stays up into spring |
| 2 Winter kill | Rises in fall, then drops over winter |
| 3 Spring emergent | Low in fall, rises in spring |
| 4 No cover | Stays low through fall and spring |

**Input:** field polygons as an Earth Engine table asset with a `Field_id` property and a `Year` property giving the field's season as the year of the fall (e.g. `2016` for October 2016–April 2017). The field data from the paper are not included.

**Steps:** set `FIELDS` and the seasons in the **SETTINGS** block, click **Run**, check the field and image counts and the chart in the **Console**, then start the export from the **Tasks** tab.

**Output:** `ground_truth_ndvi_timeseries.csv` in Google Drive, one row per field and Landsat image date: `date`, `day_of_season` (days since October 1), mean `NDVI` over the field, and `clear_fraction` (the share of the field's pixels that were cloud-free). Dates when less than half of a field was cloud-free are left out (`MIN_CLEAR_FRACTION`).

The script produces NDVI data only, not labels or classifier inputs. Once you have assigned categories, prepare the training and testing points for `Classification.js` as described below, with the category in `cover` and the season in `season_start_year`.

**Data:** Landsat 8 surface reflectance (Collection 2), with clouds, cloud shadows, and snow masked. The original script used Collection 1 without cloud masking, so its NDVI series include cloud-affected dates that this version removes.

## Running the Classification

This section describes **Path B (from scratch)**. For Path A, see [Quick start](#quick-start): with `WORKFLOW = 'author_data'`, the composite folder, naming, HISTARFM seasons, and labeled data are set automatically, and only `OUTPUT_FOLDER` needs to be set.

For Path B, set `WORKFLOW = 'from_scratch'` and run both data preparation scripts first. The settings marked `[from_scratch]` in the script then apply.

**1. Prepare labeled data.** The ground-truth data from the paper (roadside tillage transect surveys) are not included. Upload your own labeled points as two Earth Engine table assets, one for training and one for testing. The labels can come from any source, such as field surveys or the [optional NDVI step](#labeling-the-ground-truth-optional). The points need these properties:

| Property | Contents |
|---|---|
| `cover` | Class: `1` winter hardy, `2` winter kill, `3` spring emergent, `4` no cover. |
| `season_start_year` | Year of the fall of the season the label belongs to (e.g. `2015` for 2015–16). |

The script takes the predictor values for each point from the composite of its season. Points on pixels that are not corn or soybean in the Cropland Data Layer are dropped, and the Console reports how many remain. (With `SAMPLE_FROM_COMPOSITES = false`, tables that already hold the predictor values can be used instead, as in the original script; those values are valid only for the composites they were sampled from.)

**2. Edit the SETTINGS block:** the composite folder, the seasons, which seasons use the HISTARFM composites (`HISTARFM_SEASONS`; 2009–10, 2012–13, 2014–15, and 2017–18 by default), the labeled data assets, and the output locations.

`COMPOSITE_NAMING` tells the script how the composite assets are named: `'season'` (the default) for composites made by the data preparation scripts (`Landsat_two_composites_2019_2020`), or `'year'` for composites named by the fall year only (`Landsat_two_composites_2019`), as in the original workflow.

**3. Click Run and start the exports from the Tasks tab.** The Console shows the point counts. With `SHOW_RESULTS_IN_CONSOLE = true`, it also shows the error matrix, overall accuracy, kappa, and producer's and user's accuracy; with `COMPUTE_IMPORTANCE = true`, the out-of-bag error and a variable importance chart. Both are off by default because large models can exceed the Console's limits (see Model size); the accuracy is always exported to `cover_crop_accuracy.csv`.

**Model:** random forest (`ee.Classifier.smileRandomForest`, 500 trees, 2 variables per split) with 8 predictors: minimum and maximum NDVI and median SWIR1 and SWIR2, from both the October–December and January–April composites.

**Model size.** The original model grew every tree to full depth. With tens of thousands of training points, 500 full-depth trees are now too large for Earth Engine ("Computed value is too large"), even in exports. The script therefore requires at least 5 training points per leaf (`MIN_LEAF_POPULATION = 5`), which keeps the trees smaller and usually changes accuracy very little; results will differ slightly from the paper. If the error still appears, raise `MIN_LEAF_POPULATION` or set `MAX_NODES`.
- `SHOW_RESULTS_IN_CONSOLE = false` sends results only to the exports, which have higher limits than the Console.
- `COMPUTE_IMPORTANCE = false` skips variable importance and the out-of-bag error. Both come from `Classifier.explain()`, which describes every tree and fails first for large models; the accuracy assessment and maps do not need them.

**Outputs**

| Output | Location | Contents |
|---|---|---|
| `cover_crop_classes_<Y>_<Y+1>` | Earth Engine assets (`OUTPUT_FOLDER`) | Four-class map (values 1–4), 30 m, EPSG:4326. Read by `Map_area_classified_results.js`. Set `EXPORT_CLASS_MAPS_TO_ASSETS = false` to skip. |
| `<Y>_reclassified.tif` | Google Drive | Cover crop (1, classes 1–3) vs. no cover (0, class 4), labeled by the fall year. This is the input format used by the yield analysis in [GEE-data_large_scale_yield_modeling](https://github.com/KushalKC1094/GEE-data_large_scale_yield_modeling). Set `EXPORT_BINARY_MAPS_TO_DRIVE = false` to skip. |
| `cover_crop_validation_points.csv` | Google Drive | Testing points with reference and predicted classes. |
| `cover_crop_accuracy.csv` | Google Drive | Error matrix, overall accuracy, kappa, producer's and user's accuracy, and the numbers of training and testing points. |
| `cover_crop_variable_importance.csv` | Google Drive | Variable importance and out-of-bag error (only with `COMPUTE_IMPORTANCE = true`). |

Maps cover corn and soybean pixels only (from the Cropland Data Layer of the year of the fall).

## Area and Maps

`Map_area_classified_results.js` summarizes the four-class maps that `Classification.js` saves as Earth Engine assets. Run the classification's `cover_crop_classes_…` asset exports first and wait for them to finish.

Use the same `WORKFLOW` as in `Classification.js`. With `'author_data'`, set only `CLASS_FOLDER` (to the classification's `OUTPUT_FOLDER`). With `'from_scratch'`, set these to match `Classification.js`:

| Setting in `Map_area_classified_results.js` | Must match in `Classification.js` |
|---|---|
| `CLASS_FOLDER` | `OUTPUT_FOLDER` |
| `COMPOSITE_FOLDER` | `COMPOSITE_FOLDER` |
| `HISTARFM_SEASONS` | `HISTARFM_SEASONS` |
| `COMPOSITE_NAMING` | `COMPOSITE_NAMING` |

Then click **Run**, and start the exports from the **Tasks** tab.

| Output | Contents |
|---|---|
| Console | Table and stacked chart of the share of each category per season; maps of the classified results for every season (with a legend) and the composites of one season (`MAP_SEASON`). |
| `cover_crop_area_by_season.csv` (Google Drive) | One row per season: total classified area, area (km²) and share (%) of each category, and of all cover crops together (classes 1–3). Shares are of the classified corn and soybean area. |
| `cover_crop_classes_<Y>_<Y+1>.tif` (Google Drive) | Four-class map per season, 30 m, EPSG:4326 by default (`EXPORT_CRS`). |

Areas are computed at 30 m (`AREA_SCALE`). The original script used 500 m, which approximates the area of small fields, and UTM zone 17N (EPSG:32617) for the GeoTIFFs. EPSG:4326 is now the default to match the yield analysis.

## Running the Harmonic Analysis

`Harmonic analysis NDVI.js` models each pixel's NDVI over a cover crop season (October to April) as

NDVI(*t*) = *b*₀ + *b*₁*t* + Σₖ [*a*ₖ cos(2π*kt*) + *c*ₖ sin(2π*kt*)]

with *t* in years and *k* = 1, 2 cycles per year, and summarizes the observed and fitted NDVI per field. Comparing the fitted curves of fields with known cover crop status shows how NDVI develops through the season for each cover crop category.

**Input:** field polygons as an Earth Engine table asset with a `Field_id` property and a `Year` property giving the field's season as the year of the fall (e.g. `2016` for October 2016–April 2017). The field data from the paper are not included.

**Steps:** set `FIELDS` and the seasons in the **SETTINGS** block, click **Run**, check the field and image counts and the NDVI charts in the **Console**, then start the exports from the **Tasks** tab.

**Outputs**

| Output | Contents |
|---|---|
| Console charts | Observed and fitted NDVI against days since October 1, for up to 20 fields of one season (`CHART_SEASON`), and a map of the mean fitted NDVI. |
| `harmonic_ndvi_timeseries.csv` (Google Drive) | One row per field and Landsat image date, for all seasons: `date`, `day_of_season` (days since October 1), and mean observed `NDVI` and `fitted` NDVI over the field. |
| `harmonic_phase_amplitude.csv` (Google Drive, optional) | With `EXPORT_PHASE_AMPLITUDE = true`: mean amplitude and phase of each harmonic, the regression coefficients, and the number of clear observations per field. Not part of the original analysis. |

**Data:** Landsat 8 surface reflectance (Collection 2), with clouds, cloud shadows, and snow masked. The original script used Collection 1 surface reflectance, now retired, so NDVI values and results differ slightly.

## Notes for Reuse

- **Author's assets:** the composites and training and testing tables used in Path A are not public; they are shared on request (see [Quick start](#quick-start)). The original field data and ground-truth surveys are not shared. The updated scripts load the watershed boundary from the public USGS Watershed Boundary Dataset.
- **Asset paths:** set the `projects/your-cloud-project/...` placeholders in each script's **SETTINGS** block to your own Earth Engine project and folders.
- **Running a script:** copy its contents into a new script in the GEE Code Editor and click **Run**. Exports appear in the **Tasks** tab; click **Run** on each to start it.

## Technologies

- **Google Earth Engine** — satellite imagery processing and geospatial analysis.
- **Landsat 5/7/8** — optical satellite imagery.
- **USDA NASS Cropland Data Layer** — corn and soybean masks.
- **HISTARFM** — gap-free Landsat–MODIS fused imagery.
- **Harmonic regression** — NDVI phenology.
- **USGS Watershed Boundary Dataset** — study area boundary.
- **Random forest classification** — cover crop mapping.

## Citation

If you use or adapt this code, please cite:

```bibtex
@article{KC2021covercrops,
  author  = {KC, Kushal and Zhao, Kaiguang and Romanko, Matthew and Khanal, Sami},
  title   = {Assessment of the Spatial and Temporal Patterns of Cover Crops Using Remote Sensing},
  journal = {Remote Sensing},
  volume  = {13},
  number  = {14},
  pages   = {2689},
  year    = {2021},
  doi     = {10.3390/rs13142689}
}
```
