import { useObservedMapViewState } from '@mapconductor/js-sdk-vue/internal';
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
 * `reactive()` (a deep proxy would wrap the map controller it holds).
 * `state.cameraPosition`, `state.mapDesignType` and `state.uiSettings` are
 * reactive reads all the same: a template that reads one follows the map.
 */
export function useMapTilerViewState(params: MapTilerViewStateParams = {}): MapTilerViewStateInterface {
  return useObservedMapViewState(new MapTilerViewState(params));
}
