"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup, Marker } from "leaflet";
import styles from "./LocationMap.module.scss";
import type { Geometry } from "@/types";

// The map background. OpenStreetMap is fine while developing; use LINZ Basemaps in production.
const TILES_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILES_CREDIT = "© OpenStreetMap contributors";

interface LocationMapProps {
    lat: number;
    lng: number;
    /** air sheds to draw as dashed outlines */
    zones: { name: string; geometry: Geometry }[];
    caption: string;
    /** called with the pin's new position when the user drags it. Leave out for a map you can't drag the pin on */
    onMove?: (lat: number, lng: number) => void | Promise<void>;
}

/** A map with the address as a pin you can drag, and nearby air sheds as dashed outlines. */
export default function LocationMap(props: LocationMapProps) {
    const container = useRef<HTMLDivElement>(null);
    const map = useRef<LeafletMap | null>(null);
    const marker = useRef<Marker | null>(null);
    const outlines = useRef<LayerGroup | null>(null);

    // The latest onMove, so the drag handler (set up once) always calls the current one
    const onMove = useRef(props.onMove);
    onMove.current = props.onMove;

    // ---------- Loading a new place: the big shimmer ----------
    // A shimmering placeholder until the map's tiles have loaded, when the map shows a new place (a new postcode or address).
    // It always shows for at least 1 second, so a fast load doesn't look like a flicker.
    // If the tiles never report back (a slow or blocked tile server), it gives up after 8 seconds.
    const [loading, setLoading] = useState(true);
    const giveUp = useRef(0);
    const finish = useRef(0);
    const startedAt = useRef(0);

    function startLoading() {
        if (quiet.current) return; // the pin was dragged: no big shimmer for that
        setLoading(true);
        startedAt.current = performance.now();
        window.clearTimeout(finish.current);
        window.clearTimeout(giveUp.current);
        giveUp.current = window.setTimeout(() => setLoading(false), 8000);
    }
    function doneLoading() {
        if (quiet.current) return;
        window.clearTimeout(giveUp.current);
        // Wait for the rest of the 1 second, if the tiles were faster than that
        const left = Math.max(
            0,
            1000 - (performance.now() - startedAt.current),
        );
        window.clearTimeout(finish.current);
        finish.current = window.setTimeout(() => setLoading(false), left);
    }

    // ---------- Dragging the pin: a small "Checking the new spot…" label ----------
    // While the dragged spot is checked, a small label shimmers in the corner, and the map stays usable.
    // The map moving to the pin afterwards doesn't count as a new place, so it gets no big shimmer.
    const [checking, setChecking] = useState(false);
    const quiet = useRef(false); // true from a drag until the map shows a new place again
    const pinAt = useRef<{ lat: number; lng: number } | null>(null);

    async function onDragEnd() {
        const position = marker.current!.getLatLng();
        quiet.current = true;
        pinAt.current = { lat: position.lat, lng: position.lng };
        setChecking(true);
        const started = performance.now();
        try {
            await onMove.current?.(position.lat, position.lng); // the lookup of the new spot
        } finally {
            // At least 0.8 seconds, so it doesn't flicker
            const left = Math.max(0, 800 - (performance.now() - started));
            window.setTimeout(() => setChecking(false), left);
        }
    }

    // Create the map once. Leaflet needs the browser, so it's loaded here and not at the top.
    useEffect(() => {
        let cancelled = false;

        import("leaflet").then((L) => {
            if (cancelled || !container.current || map.current) return;

            map.current = L.map(container.current, {
                zoomControl: false,
                attributionControl: false,
                scrollWheelZoom: false,
            }).setView([props.lat, props.lng], 13);
            startLoading();
            L.tileLayer(TILES_URL, { maxZoom: 19 })
                .on("loading", startLoading) // new tiles are needed, e.g. a new postcode
                .on("load", doneLoading) // every tile on screen has loaded
                .addTo(map.current);
            outlines.current = L.layerGroup().addTo(map.current);

            const pin = L.divIcon({
                className: styles.pin,
                iconSize: [22, 22],
            });
            marker.current = L.marker([props.lat, props.lng], {
                icon: pin,
                draggable: !!onMove.current,
            }).addTo(map.current);
            marker.current.on("dragend", onDragEnd);

            drawZones(L);
        });

        return () => {
            cancelled = true;
            window.clearTimeout(giveUp.current);
            map.current?.remove();
            map.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // When the position or the zones change: move the pin and redraw the zones
    useEffect(() => {
        if (!map.current || !marker.current) return;
        const fromPin =
            pinAt.current &&
            Math.abs(pinAt.current.lat - props.lat) < 1e-9 &&
            Math.abs(pinAt.current.lng - props.lng) < 1e-9;
        if (!fromPin) quiet.current = false; // a new postcode or address: a new place
        marker.current.setLatLng([props.lat, props.lng]);
        map.current.setView([props.lat, props.lng], map.current.getZoom());
        import("leaflet").then(drawZones);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [props.lat, props.lng, props.zones]);

    function drawZones(L: typeof import("leaflet")) {
        if (!outlines.current) return;
        outlines.current.clearLayers();
        for (const zone of props.zones) {
            L.geoJSON(zone.geometry as GeoJSON.Geometry, {
                style: {
                    color: "#F0541E",
                    weight: 2,
                    dashArray: "6 5",
                    fillColor: "#F0541E",
                    fillOpacity: 0.06,
                },
            })
                .bindTooltip(zone.name)
                .addTo(outlines.current);
        }
    }

    return (
        <figure
            className={[
                styles.map,
                loading && styles.loading,
                checking && styles.checking,
            ]
                .filter(Boolean)
                .join(" ")}
            aria-busy={loading || checking}
        >
            <span className={styles.check} role="status" aria-live="polite">
                {checking ? "Checking the new spot…" : ""}
            </span>
            <div
                ref={container}
                className={styles.canvas}
                role="img"
                aria-label={props.caption}
            />
            <figcaption className={styles.caption}>
                <span>{props.caption}</span>
                <span className={styles.credit}>{TILES_CREDIT}</span>
            </figcaption>
        </figure>
    );
}
