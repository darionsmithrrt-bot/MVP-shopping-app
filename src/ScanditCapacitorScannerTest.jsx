import { useCallback, useEffect, useRef, useState } from "react";
import {
  ScanditCaptureCorePlugin,
  DataCaptureContext,
  DataCaptureView,
  Camera,
  FrameSourceState,
} from "scandit-capacitor-datacapture-core";
import {
  BarcodeCapture,
  BarcodeCaptureSettings,
  BarcodeCaptureOverlay,
  Symbology,
} from "scandit-capacitor-datacapture-barcode";

// Prioritize common grocery/retail symbologies to reduce false positives.
const RETAIL_SYMBOLOGY_CANDIDATES = [
  { name: "EAN13UPCA", value: Symbology.EAN13UPCA },
  { name: "UPCE", value: Symbology.UPCE },
  { name: "EAN8", value: Symbology.EAN8 },
  { name: "Code128", value: Symbology.Code128 },
  { name: "GS1Databar", value: Symbology.GS1Databar },
  { name: "GS1DatabarExpanded", value: Symbology.GS1DatabarExpanded },
  { name: "GS1DatabarLimited", value: Symbology.GS1DatabarLimited },
];

function ScanditCapacitorScannerTest({ onClose }) {
  const containerRef = useRef(null);
  const contextRef = useRef(null);
  const cameraRef = useRef(null);
  const barcodeCaptureRef = useRef(null);
  const viewRef = useRef(null);
  const contextListenerRef = useRef(null);
  const hasScannedRef = useRef(false);

  const [status, setStatus] = useState("idle");
  const [scanValue, setScanValue] = useState("");
  const [symbologyValue, setSymbologyValue] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [didScanFired, setDidScanFired] = useState(false);

  const licenseKey = String(import.meta.env.VITE_SCANDIT_LICENSE_KEY || "").trim();

  const teardown = useCallback(async () => {
    setStatus("stopping");
    try {
      const camera = cameraRef.current;
      if (camera) {
        try { await camera.switchToDesiredState(FrameSourceState.Off); } catch { /* best-effort */ }
      }
      const view = viewRef.current;
      if (view) {
        try { view.detachFromElement(); } catch { /* best-effort */ }
      }
      const context = contextRef.current;
      if (context) {
        const contextListener = contextListenerRef.current;
        if (contextListener) {
          try {
            if (typeof context.removeListener === "function") {
              context.removeListener(contextListener);
            }
          } catch {
            // best-effort
          }
        }
        try { await context.dispose(); } catch { /* best-effort */ }
      }
    } finally {
      contextRef.current = null;
      cameraRef.current = null;
      barcodeCaptureRef.current = null;
      viewRef.current = null;
      contextListenerRef.current = null;
      hasScannedRef.current = false;
      setStatus("stopped");
    }
  }, []);

  const handleRescan = useCallback(async () => {
    setErrorMessage("");
    setScanValue("");
    setSymbologyValue("");
    setDidScanFired(false);
    hasScannedRef.current = false;

    const barcodeCapture = barcodeCaptureRef.current;
    const camera = cameraRef.current;
    if (!barcodeCapture || !camera) {
      setErrorMessage("Scanner not ready. Close and reopen to retry.");
      return;
    }

    try {
      barcodeCapture.isEnabled = true;
      await camera.switchToDesiredState(FrameSourceState.On);
      setStatus("scanning");
      console.info("SCANDIT_BARCODE_CAPTURE_READY", { source: "rescan" });
    } catch (err) {
      console.error("SCANDIT_BARCODE_CAPTURE_ERROR", err);
      setErrorMessage(String(err?.message || "Unable to restart scanner."));
      setStatus("error");
    }
  }, []);

  const handleClose = useCallback(async () => {
    await teardown();
    if (typeof onClose === "function") {
      onClose();
    }
  }, [onClose, teardown]);

  useEffect(() => {
    let isMounted = true;

    const init = async () => {
      if (!licenseKey) {
        setStatus("error");
        setErrorMessage(
          "Scandit license key is missing. Add VITE_SCANDIT_LICENSE_KEY to the .env file and rebuild."
        );
        return;
      }

      if (!containerRef.current) {
        setStatus("error");
        setErrorMessage("Scanner container element is unavailable.");
        return;
      }

      setStatus("initializing");
      setErrorMessage("");

      try {
        console.info("SCANDIT_BARCODE_CAPTURE_INIT_START");
        await ScanditCaptureCorePlugin.initializePlugins();

        // Simple-sample style setup: context, camera, settings, mode, listener, view.
        const context = DataCaptureContext.forLicenseKey(licenseKey);
        contextRef.current = context;
        console.info("SCANDIT_BARCODE_CAPTURE_CONTEXT_READY");

        const contextListener = {
          didChangeStatus: (_ctx, contextStatus) => {
            const code = String(contextStatus?.code || "");
            const isValid = Boolean(contextStatus?.isValid);
            const message = String(contextStatus?.message || "");

            console.info("SCANDIT_CONTEXT_STATUS", { code, isValid, message });

            if (!isValid && isMounted) {
              setErrorMessage(`Scandit status ${code}: ${message}`);
            }
          },
        };
        contextListenerRef.current = contextListener;
        if (typeof context.addListener === "function") {
          context.addListener(contextListener);
        }

        // 3. Configure camera
        const camera = Camera.default;
        if (!camera) {
          throw new Error("No default camera found on this device.");
        }
        cameraRef.current = camera;

        const cameraSettings = BarcodeCapture.createRecommendedCameraSettings();
        await camera.applySettings(cameraSettings);
        console.info("SCANDIT_RECOMMENDED_CAMERA_SETTINGS_APPLIED");

        await context.setFrameSource(camera);
        console.info("SCANDIT_BARCODE_CAPTURE_CAMERA_ATTACHED");

        const settings = new BarcodeCaptureSettings();

        const enabledSymbologyEntries = RETAIL_SYMBOLOGY_CANDIDATES.filter(
          (entry) => entry.value !== undefined && entry.value !== null
        );
        const enabledSymbologies = enabledSymbologyEntries.map((entry) => entry.value);
        const enabledSymbologyNames = enabledSymbologyEntries.map((entry) => entry.name);
        settings.enableSymbologies(enabledSymbologies);
        console.info("SCANDIT_ENABLED_SYMBOLOGIES", { enabledSymbologyNames });
        console.info("SCANDIT_BARCODE_CAPTURE_SETTINGS_APPLIED", {
          enabledSymbologyNames,
        });

        try {
          const coreModule = await import("scandit-capacitor-datacapture-core");
          const maybeScanIntention = coreModule?.ScanIntention;
          if (maybeScanIntention?.Manual !== undefined) {
            settings.scanIntention = maybeScanIntention.Manual;
            console.info("SCANDIT_SCAN_INTENTION_MANUAL_APPLIED");
          } else {
            console.info("SCANDIT_SCAN_INTENTION_MANUAL_SKIPPED", {
              reason: "ScanIntention unavailable",
            });
          }
        } catch {
          console.info("SCANDIT_SCAN_INTENTION_MANUAL_SKIPPED", {
            reason: "ScanIntention import failed",
          });
        }

        const barcodeCapture = new BarcodeCapture(settings);
        barcodeCaptureRef.current = barcodeCapture;
        await context.setMode(barcodeCapture);
        console.info("SCANDIT_BARCODE_CAPTURE_MODE_SET");

        barcodeCapture.addListener({
          didScan: async (_mode, session) => {
            let sessionKeys = [];
            try {
              sessionKeys = Object.keys(session || {}).filter(
                (k) => !k.toLowerCase().includes("image") && !k.toLowerCase().includes("frame")
              );
            } catch { /* ignore */ }
            console.info("SCANDIT_BARCODE_CAPTURE_DID_SCAN", {
              sessionKeys,
              newlyRecognizedBarcode: session?.newlyRecognizedBarcode || null,
              newlyRecognizedBarcodes: Array.isArray(session?.newlyRecognizedBarcodes)
                ? session.newlyRecognizedBarcodes
                : null,
            });

            if (isMounted) {
              setDidScanFired(true);
            }

            if (hasScannedRef.current) return;

            // Defensive extraction: handle singular or array form
            const recognized =
              session?.newlyRecognizedBarcode ||
              (Array.isArray(session?.newlyRecognizedBarcodes) && session.newlyRecognizedBarcodes.length > 0
                ? session.newlyRecognizedBarcodes[0]
                : null);

            if (!recognized) return;

            const data = String(recognized.data || "").trim();
            if (!data) return;

            hasScannedRef.current = true;
            // Pause scanning after first result
            _mode.isEnabled = false;

            const symbology = String(recognized.symbology || "");
            console.info("SCANDIT_BARCODE_CAPTURE_RESULT", { data, symbology });

            if (isMounted) {
              setScanValue(data);
              setSymbologyValue(symbology);
              setStatus("scanned");
            }
          },
        });

        const view = DataCaptureView.forContext(context);
        viewRef.current = view;
        view.connectToElement(containerRef.current);
        console.info("SCANDIT_BARCODE_CAPTURE_VIEW_READY");

        const overlay = new BarcodeCaptureOverlay(barcodeCapture);
        await view.addOverlay(overlay);
        console.info("SCANDIT_BARCODE_CAPTURE_OVERLAY_ADDED");

        await camera.switchToDesiredState(FrameSourceState.On);

        if (isMounted) {
          setStatus("scanning");
          console.info("SCANDIT_BARCODE_CAPTURE_READY", { source: "init" });
        }
      } catch (err) {
        const msg = String(err?.message || "Failed to initialize native barcode capture scanner.");
        console.error("SCANDIT_BARCODE_CAPTURE_ERROR", err);

        if (isMounted) {
          setStatus("error");
          setErrorMessage(msg);
        }
      }
    };

    init();

    return () => {
      isMounted = false;
      teardown();
    };
  }, [licenseKey, teardown]);

  return (
    <section style={styles.sheet} aria-label="Native Scandit Capacitor scanner test">
      {/* The native camera view is rendered on top of this element by the Capacitor SDK */}
      <div ref={containerRef} style={styles.cameraContainer} />

      <div style={styles.overlayTop}>
        <h2 style={styles.title}>Native Scandit Test</h2>
        <div style={styles.badge}>CAPACITOR SDK 8.3.1</div>
        {errorMessage ? (
          <div style={styles.errorBox} role="alert">
            {errorMessage}
          </div>
        ) : null}
      </div>

      <div style={styles.resultBox}>
        <div style={styles.label}>Last scanned barcode</div>
        <div style={styles.value}>{scanValue || "No scan yet"}</div>
        {symbologyValue ? (
          <div style={styles.symbology}>Symbology: {symbologyValue}</div>
        ) : null}
        <div style={styles.statusText}>Status: {status}</div>
        <div style={styles.statusText}>didScan fired: {didScanFired ? "YES" : "no"}</div>
        <div style={styles.statusText}>Last error/message: {errorMessage || "none"}</div>
      </div>

      <div style={styles.actions}>
        <button type="button" style={styles.primaryButton} onClick={handleRescan}>
          Rescan
        </button>
        <button type="button" style={styles.secondaryButton} onClick={handleClose}>
          Close Scanner
        </button>
      </div>
    </section>
  );
}

const styles = {
  sheet: {
    position: "fixed",
    inset: 0,
    width: "100%",
    height: "100%",
    background: "black",
    zIndex: 999999,
    overflow: "hidden",
    touchAction: "none",
    color: "#f8fbff",
    display: "block",
  },
  cameraContainer: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    background: "transparent",
    zIndex: 1,
  },
  overlayTop: {
    position: "absolute",
    top: "max(8px, env(safe-area-inset-top))",
    left: "12px",
    right: "12px",
    zIndex: 10,
    pointerEvents: "none",
  },
  title: {
    margin: 0,
    fontSize: "1rem",
    fontWeight: 700,
    lineHeight: 1.2,
    textShadow: "0 1px 2px rgba(0,0,0,0.9)",
  },
  badge: {
    marginTop: "8px",
    display: "inline-block",
    padding: "4px 8px",
    borderRadius: "8px",
    background: "rgba(0,150,255,0.28)",
    border: "1px solid rgba(0,150,255,0.6)",
    fontSize: "0.75rem",
    fontWeight: 700,
    letterSpacing: "0.02em",
    textShadow: "none",
    pointerEvents: "none",
    color: "#cce8ff",
  },
  errorBox: {
    marginTop: "8px",
    borderRadius: "12px",
    padding: "10px 12px",
    background: "#592525",
    border: "1px solid #f06a6a",
    fontSize: "0.92rem",
    lineHeight: 1.35,
    pointerEvents: "auto",
  },
  resultBox: {
    position: "absolute",
    left: "12px",
    right: "12px",
    bottom: "max(128px, calc(env(safe-area-inset-bottom) + 122px))",
    top: "auto",
    zIndex: 10,
    borderRadius: "12px",
    padding: "7px 9px",
    background: "rgba(0,0,0,0.55)",
    border: "1px solid rgba(255,255,255,0.18)",
    pointerEvents: "none",
    maxWidth: "min(92vw, 360px)",
  },
  label: {
    fontSize: "0.78rem",
    textTransform: "uppercase",
    letterSpacing: "0.03em",
    opacity: 0.8,
    marginBottom: "4px",
  },
  value: {
    fontSize: "1.05rem",
    lineHeight: 1.35,
    fontWeight: 700,
    wordBreak: "break-all",
  },
  symbology: {
    marginTop: "4px",
    fontSize: "0.82rem",
    opacity: 0.75,
  },
  statusText: {
    marginTop: "6px",
    fontSize: "0.85rem",
    opacity: 0.88,
  },
  actions: {
    position: "absolute",
    left: "12px",
    right: "12px",
    bottom: "max(8px, env(safe-area-inset-bottom))",
    zIndex: 10,
    display: "grid",
    gridTemplateColumns: "1fr",
    gap: "10px",
    pointerEvents: "auto",
  },
  primaryButton: {
    width: "100%",
    minHeight: "52px",
    borderRadius: "12px",
    border: "none",
    background: "#2ecc71",
    color: "#07210f",
    fontSize: "1rem",
    fontWeight: 800,
  },
  secondaryButton: {
    width: "100%",
    minHeight: "52px",
    borderRadius: "12px",
    border: "1px solid rgba(255,255,255,0.28)",
    background: "rgba(255,255,255,0.08)",
    color: "#f8fbff",
    fontSize: "1rem",
    fontWeight: 700,
  },
};

export default ScanditCapacitorScannerTest;
