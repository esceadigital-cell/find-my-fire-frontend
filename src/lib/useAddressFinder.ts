"use client";

import { useEffect, useRef } from "react";

// Addressfinder's widget script adds window.AddressFinder
declare global {
    interface Window {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        AddressFinder?: any;
    }
}

const SCRIPT = "https://api.addressfinder.io/assets/v3/widget.js";
let loading: Promise<void> | null = null;

/** Loads Addressfinder's script once for the whole page */
function loadScript() {
    if (window.AddressFinder) return Promise.resolve();
    loading ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = SCRIPT;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = reject;
        document.body.appendChild(script);
    });
    return loading;
}

export type ChosenAddress = {
    fullAddress: string;
    postcode: string;
    lat: number;
    lng: number;
};

/**
 * Attaches Addressfinder's suggestions to an address field, for the chosen country.
 * It's given the field itself (not a ref), so it's attached again whenever the field is replaced,
 * e.g. after going to step 2 and back, and again when the country changes.
 */
export function useAddressfinder(
    input: HTMLInputElement | null,
    country: "NZ" | "AU" | null,
    onSelect: (address: ChosenAddress) => void,
) {
    const callback = useRef(onSelect);
    callback.current = onSelect;

    useEffect(() => {
        const key = process.env.NEXT_PUBLIC_ADDRESSFINDER_KEY;
        if (!key || !country || !input) return;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let widget: any = null;
        let cancelled = false;

        loadScript().then(() => {
            if (cancelled || !window.AddressFinder) return;
            widget = new window.AddressFinder.Widget(
                input,
                key,
                country,
                // Australia: coordinates are only included when asked for
                country === "AU"
                    ? { address_metadata_params: { gps: "1" } }
                    : {},
            );

            // A suggestion was chosen: pass on its address, postcode and coordinates
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            widget.on("address:select", (fullAddress: string, meta: any) => {
                // New Zealand names the coordinates x and y; Australia latitude and longitude
                const lat = Number(country === "NZ" ? meta.y : meta.latitude);
                const lng = Number(country === "NZ" ? meta.x : meta.longitude);
                callback.current({
                    fullAddress,
                    postcode: meta.postcode,
                    lat,
                    lng,
                });
            });
        });

        return () => {
            cancelled = true;
            widget?.destroy?.();
        };
    }, [country, input]);
}
