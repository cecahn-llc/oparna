import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Hosts the dev server will serve its own `/_next/*` assets to.
   *
   * **Without this the app renders but never hydrates when reached on anything other than
   * localhost** — which is every real use of it here, since the dev box is reached over Tailscale
   * from a browser on another machine. Next 16 treats a request for a dev asset from an unlisted
   * origin as cross-origin and refuses it. The HTML still server-renders, so the page looks entirely
   * normal and is entirely inert: every `'use client'` handler silently does nothing, so no sheet
   * closes, no picker responds, and no refresh runs.
   *
   * That failure mode is a nasty one because nothing errors. There is no red console message and no
   * broken layout — the only symptom is that buttons stop working, which reads as an application bug
   * and sends you looking in the wrong place entirely.
   *
   * `DEV_BASE_URL` is the same value used to hand out a paste-able link, so the host that has to be
   * trusted is the one already recorded in `.env` rather than a second copy that can drift. It falls
   * back to nothing when unset, which is right for CI and for plain local work. Production builds
   * (`npm start`, the launchd agent) don't need it.
   */
  allowedDevOrigins: process.env.DEV_BASE_URL
    ? [process.env.DEV_BASE_URL.replace(/^https?:\/\//, "").replace(/[:/].*$/, "")]
    : [],
};

export default nextConfig;
