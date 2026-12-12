# @mapconductor/vue-for-maptiler

MapTiler provider for the MapConductor Vue SDK. The map logic is
`@mapconductor/js-for-maptiler`; this package adds `<MapTilerMapView>` /
`<MapTilerMapView2D>` and `useMapTilerViewState()`.

```vue
<script setup lang="ts">
import { createGeoPoint, createMapCameraPosition } from '@mapconductor/js-sdk-core';
import { Marker } from '@mapconductor/js-sdk-vue';
import {
  MapTilerDesign,
  MapTilerMapView2D,
  setMapTilerWorkerUrl,
  useMapTilerViewState,
} from '@mapconductor/vue-for-maptiler';
import '@mapconductor/vue-for-maptiler/style.css';
// MapTiler renders through MapLibre GL JS v6, which loads its worker from a URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setMapTilerWorkerUrl(workerUrl);

const tokyo = createGeoPoint({ latitude: 35.681, longitude: 139.767 });
const state = useMapTilerViewState({
  apiKey: import.meta.env.VITE_MAPTILER,
  mapDesignType: MapTilerDesign.Streets,
  cameraPosition: createMapCameraPosition({ position: tokyo, zoom: 12 }),
});
</script>

<template>
  <MapTilerMapView2D :state="state" style="height: 400px">
    <Marker :position="tokyo" />
  </MapTilerMapView2D>
</template>
```

Same props as react-for-maptiler's `MapTilerMapView`, except: `class` / `style`
go on the outer element (no `className` / `containerStyle`), callbacks can be
written as `@map-click`, `@camera-move-end`, ..., and the children are the
default slot. A full example is in `../examples/basic`.
