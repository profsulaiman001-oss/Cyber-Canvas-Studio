import { createRoot } from "react-dom/client";
import StartupSplash from "@/components/StartupSplash";
import { applySurface } from "@/lib/appearance";
import { loadAppSettings } from "@/lib/appSettings";
import "./index.css";

// Apply the saved Studio Surface before the first paint of the app.
applySurface(loadAppSettings().surface);

// ---------------------------------------------------------------------------
// Animated "S" startup splash
// ---------------------------------------------------------------------------
// The splash is mounted in its own root *before* the heavy editor bundle
// (fabric, paper, ...) is loaded, so it paints immediately on PWA, Android and
// Electron. App is loaded via dynamic import; once it has rendered and painted
// the splash fades out and its host element is removed from the DOM.
// ---------------------------------------------------------------------------
let splashHost = document.getElementById("splash-root");
if (!splashHost) {
  splashHost = document.createElement("div");
  splashHost.id = "splash-root";
  document.body.appendChild(splashHost);
}
const host = splashHost;
const splashRoot = createRoot(host);

function renderSplash(ready: boolean) {
  splashRoot.render(
    <StartupSplash
      ready={ready}
      onDone={() => {
        splashRoot.unmount();
        host.remove();
      }}
    />,
  );
}
renderSplash(false);

// ---------------------------------------------------------------------------
// Capgo Over-The-Air live update — app-ready signal
// ---------------------------------------------------------------------------
// With autoUpdate: true in capacitor.config.ts, Capgo automatically downloads
// and applies the latest bundle in the background on every app start.
// The only call the app must make is notifyAppReady(), which tells Capgo that
// the current bundle loaded successfully.  Without it, Capgo treats the launch
// as a failed boot and rolls back to the previous bundle after its timeout.
//
// Runs only inside a native Capacitor container (Android APK).  In a plain
// browser the dynamic import resolves to a no-op shim, so this is safe on web.
// ---------------------------------------------------------------------------
async function signalAppReady() {
  try {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Browser / offline / shim — nothing to do.
  }
}

// Fire-and-forget — must not delay the initial render.
signalAppReady();

async function boot() {
  await import('@/lib/filterGallery'); // registers the filter before any project loads
  await import('@/lib/duotoneFilter'); // registers the Duotone filter before any project loads
  const { default: App } = await import("./App");
  createRoot(document.getElementById("root")!).render(<App />);
  // Two frames: let the first App commit paint before revealing it.
  requestAnimationFrame(() => requestAnimationFrame(() => renderSplash(true)));
}

boot().catch((err) => {
  console.error("Spiexel failed to start", err);
  renderSplash(true);
});
