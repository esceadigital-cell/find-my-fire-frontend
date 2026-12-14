import type { Metadata } from "next";

// /testing and /testing/[brand]: for trying the fire finder on the live site without being logged.
// Kept out of search engines, so customers don't land here.
export const metadata: Metadata = {
    robots: { index: false, follow: false },
};

export default function TestingLayout(props: { children: React.ReactNode }) {
    return props.children;
}
