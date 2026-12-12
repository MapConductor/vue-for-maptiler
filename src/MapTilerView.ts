import {
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  toRaw,
  watch,
  type PropType,
} from 'vue';
import {
  MapViewScope,
  MarkerAnimationLayer,
  MapAttributionOverlay,
  InfoBubbleOverlay,
  createMapContextValue,
  mapViewBaseProps,
  provideMapContext,
  provideMapServiceRegistry,
  provideMapViewScope,
  type DefaultSlot,
  type InfoBubbleEntry,
  type MapViewBaseProps,
  type SdkComponent,
} from '@mapconductor/js-sdk-vue';
import {
  useMapViewStyle,
  useCameraRestriction,
  useMapUISettings,
  usePolylineTilingOptions,
  useCircleTilingOptions,
  useMarkerRenderingSupport,
  useVectorStyleMutationSupport,
} from '@mapconductor/js-sdk-vue/internal';
import {
  OverlayCollector,
  MarkerTilingOptions,
  PolylineTilingOptions,
  CircleTilingOptions,
  MapProjection,
  type GeoRectBounds,
  type MapCameraPosition,
  type GeoPoint,
  type MarkerAnimationOverlayEntry,
  type MapViewControllerInterface,
  mapViewStateInternal,
  markerIconExtentPx,
  VectorStyleAsDesign,
  VectorStyleSupportKey,
} from '@mapconductor/js-sdk-core';
import {
  MapTilerDesign,
  MapTilerProvider,
  type MapTilerConfig,
  type MapTilerViewController,
  type MapTilerViewStateInterface,
} from '@mapconductor/js-for-maptiler';

/**
 * Props of `<MapTilerMapView>` / `<MapTilerMapView2D>`. Same names and meaning
 * as react-for-maptiler's `MapTilerMapViewProps`, except that `class` and
 * `style` (attributes) go on the outer element instead of `className` /
 * `containerStyle`, and the children are the default slot.
 */
export interface MapTilerMapViewProps extends MapViewBaseProps<MapTilerViewStateInterface> {
  maxZoom?: number;
  minZoom?: number;
  /** Restricts panning/zooming so the viewport cannot leave this rectangle. */
  restrictBounds?: GeoRectBounds;
  onError?: (error: Error) => void;
  markerTilingOptions?: MarkerTilingOptions;
  /**
   * When to draw polylines as raster tiles ({@link PolylineTilingOptions.Default} if omitted).
   * Read when the map is created; a later value applies from the next time the polylines are
   * handed to the map.
   */
  polylineTilingOptions?: PolylineTilingOptions;
  /**
   * When to draw circles as raster tiles ({@link CircleTilingOptions.Default} if omitted).
   * Read when the map is created; a later value applies from the next time the circles are
   * handed to the map.
   */
  circleTilingOptions?: CircleTilingOptions;
  /**
   * 投影法。省略時は 3D 版が Globe、2D 版が Mercator。変更すると実行時に切り替わる。
   */
  projection?: MapProjection;
}

const fill = { width: '100%', height: '100%' } as const;
const overlayLayer = {
  position: 'absolute',
  inset: 0,
  pointerEvents: 'none',
  overflow: 'hidden',
} as const;

/**
 * Port of react-for-maptiler's `InternalMapTilerMapView`. The map and its
 * controller come from js-for-maptiler; this file only wires them to Vue:
 * the same steps in the same order as the React view, with effects as
 * watchers and the context as provide/inject.
 */
function defineMapTilerMapView(name: string, defaultProjection: MapProjection) {
  return defineComponent({
    name,
    props: {
      ...mapViewBaseProps<MapTilerViewStateInterface>(),
      maxZoom: Number,
      minZoom: Number,
      restrictBounds: Object as PropType<GeoRectBounds>,
      onError: Function as PropType<(error: Error) => void>,
      markerTilingOptions: Object as PropType<MarkerTilingOptions>,
      polylineTilingOptions: Object as PropType<PolylineTilingOptions>,
      circleTilingOptions: Object as PropType<CircleTilingOptions>,
      projection: String as PropType<MapProjection>,
    },
    setup(props, { slots }) {
      // The view owns its state for its lifetime, as the React view's mount
      // effect does. Unwrapped: the controller and listeners need the object.
      const state = toRaw(props.state);
      const projection = () => props.projection ?? defaultProjection;

      const container = ref<HTMLDivElement | null>(null);
      const provider = new MapTilerProvider();
      const scope = new MapViewScope();
      const controller = shallowRef<MapViewControllerInterface | null>(null);
      const typedController = shallowRef<MapTilerViewController | null>(null);
      const bubbleEntries = shallowRef<InfoBubbleEntry[]>([]);
      const animationEntries = shallowRef<MarkerAnimationOverlayEntry[]>([]);
      const cameraTick = shallowRef(0);
      const bridgeUnsubs: (() => void)[] = [];
      let destroyed = false;

      const context = createMapContextValue({ controller: null, isReady: false, isLoaded: false, state });
      provideMapContext(context);
      provideMapViewScope(scope);
      provideMapServiceRegistry(state.serviceRegistry);

      // 地図の見た目。何が起きるかはこのバックエンドが宣言した能力で決まる。
      useMapViewStyle(state, controller, () => props.mapStyle, () => props.onStyleDiagnostics);

      // MapTiler (MapLibre) draws vector styles natively: a layer with a style to show hands
      // it over instead of rasterising it. Registered before the map is ready, so
      // a layer reading the registry on the ready update finds it.
      state.serviceRegistry.put(
        VectorStyleSupportKey,
        new VectorStyleAsDesign(state, (style, key, rules) => new MapTilerDesign(key, key, rules, style)),
      );

      onMounted(() => {
        if (!container.value) return;

        const config: MapTilerConfig = {
          container: container.value,
          apiKey: state.apiKey,
          styleId: state.mapDesignType.styleId,
          style: state.mapDesignType.style as MapTilerConfig['style'],
          maxZoom: props.maxZoom,
          minZoom: props.minZoom,
          restrictBounds: props.restrictBounds,
          projection: projection(),
          initCameraPosition: state.cameraPosition,
          markerTilingOptions: props.markerTilingOptions,
          polylineTilingOptions: props.polylineTilingOptions,
          circleTilingOptions: props.circleTilingOptions,
        };

        provider
          .initialize(config)
          .then((ctrl) => {
            if (destroyed) return;
            const typed = ctrl as MapTilerViewController;
            mapViewStateInternal(state).setController(ctrl);
            // A design change redraws what the camera overlays read from the design
            // (its attribution), as a camera change does.
            mapViewStateInternal(state).setMapDesignTypeChangeListener(() => { cameraTick.value++; });
            mapViewStateInternal(state).setCameraPositionChangeListener(() => {
              cameraTick.value++;
            });
            typedController.value = typed;
            controller.value = ctrl;
            context.controller = ctrl;

            ctrl.setCameraMoveStartListener((camera: MapCameraPosition) => {
              mapViewStateInternal(state).updateCameraPosition(camera);
              props.onCameraMoveStart?.(camera);
            });
            ctrl.setCameraMoveListener((camera: MapCameraPosition) => {
              mapViewStateInternal(state).updateCameraPosition(camera);
              props.onCameraMove?.(camera);
              cameraTick.value++;
            });
            ctrl.setCameraMoveEndListener((camera: MapCameraPosition) => {
              mapViewStateInternal(state).updateCameraPosition(camera);
              props.onCameraMoveEnd?.(camera);
              cameraTick.value++;
            });
            ctrl.setMapClickListener((point: GeoPoint) => props.onMapClick?.(point));
            ctrl.setMapLongClickListener((point: GeoPoint) => props.onMapLongClick?.(point));
            ctrl.setMapInitializedListener(() => {
              // 地図が出来た時点の実カメラ（visibleRegion 込み）を state へ流し込む。
              const initial = typedController.value?.getCameraPosition() ?? null;
              if (initial) mapViewStateInternal(state).updateCameraPosition(initial);
              context.isLoaded = true;
              props.onMapLoaded?.(state);
            });

            const registry = scope.buildRegistry();
            for (const overlay of registry.getAll()) {
              bridgeUnsubs.push(overlay.subscribe((data) => {
                overlay.render(data, ctrl).catch(console.error);
              }));
            }

            // InfoBubble entries. Mirrors the bubbles.forEach block in Android's MapViewBase.kt.
            bridgeUnsubs.push(scope.bubbleCollector.subscribe((map) => {
              bubbleEntries.value = Array.from(map.values());
            }));

            // Drop/Bounce animations go to the screen-space overlay.
            typed.setMarkerAnimationOverlayHost(scope.markerAnimationStore.start);
            bridgeUnsubs.push(() => typedController.value?.setMarkerAnimationOverlayHost(null));
            bridgeUnsubs.push(scope.markerAnimationStore.subscribe((entries) => {
              animationEntries.value = entries;
            }));

            // Per-state updates go to the targeted update*() instead of a full
            // re-render. Mirrors Android's MapViewBase.kt DisposableEffect(controller).
            const c = ctrl as unknown as Record<string, (s: never) => unknown>;
            const setupUpdateHandler = <S extends { id: string }>(
              collector: OverlayCollector<S>,
              hasMethod: string,
              updateMethod: string,
              onUpdated?: () => void,
            ) => {
              collector.setUpdateHandler((overlayState) => {
                if ((c[hasMethod] as (s: S) => boolean)?.(overlayState)) {
                  void (c[updateMethod] as (s: S) => Promise<void>)?.(overlayState);
                  onUpdated?.();
                }
              });
              bridgeUnsubs.push(() => collector.setUpdateHandler(null));
            };

            // A marker dragged also moves any InfoBubble anchored to it.
            setupUpdateHandler(scope.markerCollector, 'hasMarker', 'updateMarker', () => { cameraTick.value++; });
            setupUpdateHandler(scope.circleCollector, 'hasCircle', 'updateCircle');
            setupUpdateHandler(scope.polylineCollector, 'hasPolyline', 'updatePolyline');
            setupUpdateHandler(scope.polygonCollector, 'hasPolygon', 'updatePolygon');
            setupUpdateHandler(scope.groundImageCollector, 'hasGroundImage', 'updateGroundImage');
            setupUpdateHandler(scope.rasterLayerCollector, 'hasRasterLayer', 'updateRasterLayer');

            context.isReady = true;
          })
          .catch((error) => {
            // destroy() before load (the view went away while the map was loading).
            if (MapTilerProvider.isDestroyedBeforeLoad(error)) return;
            console.error('Failed to initialize MapTiler:', error);
            props.onError?.(error);
          });
      });

      onBeforeUnmount(() => {
        destroyed = true;
        mapViewStateInternal(state).setMapDesignTypeChangeListener(null);
        mapViewStateInternal(state).setCameraPositionChangeListener(null);
        mapViewStateInternal(state).setController(null);
        typedController.value = null;
        bridgeUnsubs.forEach((unsub) => unsub());
        bridgeUnsubs.length = 0;
        provider.destroy();
        state.serviceRegistry.remove(VectorStyleSupportKey);
        // Design changes are applied live via the controller (the state's
        // mapDesignType setter -> controller.setMapDesignType), so the map is
        // never torn down for a design change.
      });

      useMapUISettings(state, controller);
      usePolylineTilingOptions(controller, () => props.polylineTilingOptions);
      useCircleTilingOptions(controller, () => props.circleTilingOptions);
      // マップ生成時 config だけでなく、prop の変化にも追随させる（android-sdk 相当）。
      useCameraRestriction(controller, () => ({
        cameraRestriction: props.cameraRestriction,
        restrictBounds: props.restrictBounds,
        minZoom: props.minZoom,
        maxZoom: props.maxZoom,
      }));
      // 投影法も prop の変化へ追随させる。コントローラ側が同値なら何もしない。
      watch([controller, projection], ([, value]) => {
        typedController.value?.setProjection(value);
      });

      useMarkerRenderingSupport(state, scope, controller);

      // This renderer can change a loaded style in place; `VectorStyle` looks
      // this up and takes the cheap road when it is here.
      useVectorStyleMutationSupport(
        state,
        () => typedController.value?.getMap() ?? null,
        typedController,
      );

      // Everything that moves with the camera, in a component of its own: the
      // React view re-renders as a whole on every camera tick, children
      // included. Here only this part does, and the app's slot is left alone.
      const CameraOverlays = defineComponent({
        name: 'MapTilerCameraOverlays',
        setup() {
          return () => {
            void cameraTick.value;
            const typed = typedController.value;
            return [
              h(MapAttributionOverlay, {
                scope,
                camera: state.cameraPosition,
                designAttributionRules: state.mapDesignType.attributionRules,
              }),
              animationEntries.value.length > 0 && typed
                ? h(MarkerAnimationLayer, {
                    entries: animationEntries.value,
                    resolveScreenOffset: (entry) => typed.holder.toScreenOffset(entry.state.position),
                  })
                : null,
              bubbleEntries.value.length > 0 && typed
                ? h('div', { style: overlayLayer }, bubbleEntries.value.map((entry) => {
                    const icon = entry.icon;
                    return h(
                      InfoBubbleOverlay,
                      {
                        key: entry.id,
                        positionOffset: typed.holder.toScreenOffset(entry.positionProvider()),
                        iconSize: markerIconExtentPx(icon),
                        iconOffset: icon ? icon.anchor : { x: 0.5, y: 0.5 },
                        infoAnchorOffset: icon ? icon.infoAnchor : { x: 0.5, y: 0.5 },
                        tailOffset: entry.tailOffset,
                        bubbleStyle: { pointerEvents: 'auto' },
                      },
                      { default: () => [entry.content()] },
                    );
                  }))
                : null,
            ];
          };
        },
      });

      return () =>
        h('div', { style: { position: 'relative', ...fill } }, [
          h('div', { ref: container, style: fill }),
          h(CameraOverlays),
          slots.default?.(),
        ]);
    },
  }) as unknown as SdkComponent<MapTilerMapViewProps, DefaultSlot>;
}

/**
 * MapTiler map view (globe by default).
 *
 * Import MapLibre's CSS (MapTiler renders through it) once in the app:
 * `import '@mapconductor/vue-for-maptiler/style.css'`.
 */
export const MapTilerMapView = defineMapTilerMapView('MapTilerMapView', MapProjection.Globe);

/** MapTiler map view, Mercator by default. */
export const MapTilerMapView2D = defineMapTilerMapView('MapTilerMapView2D', MapProjection.Mercator);
