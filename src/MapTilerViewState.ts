import {
  MapTilerViewState,
  type MapTilerViewStateInterface,
  type MapTilerViewStateParams,
} from '@mapconductor/js-for-maptiler';

/**
 * Creates the view state for a `<MapTilerMapView>`. The Vue counterpart of
 * react-for-maptiler's `useMapTilerViewState`: call it once in `setup()`.
 *
 * The state is a plain object on purpose. Keep it out of `ref()` /
 * `reactive()` (a deep proxy would wrap the map controller it holds); to
 * follow the camera, use `@camera-move-end` or read `state.cameraPosition`
 * in a handler.
 */
export function useMapTilerViewState(params: MapTilerViewStateParams = {}): MapTilerViewStateInterface {
  return new MapTilerViewState(params);
}
