import { useCallback, useEffect, useRef, useState } from "react";
import {
  ScanditCaptureCorePlugin,
  DataCaptureContext,
  DataCaptureView,
  Camera,
  FrameSourceState,
} from "scandit-capacitor-datacapture-core";
import {
  ScanditBarcodePlugin,
  BarcodeCapture,
  BarcodeCaptureSettings,
  BarcodeCaptureOverlay,
  Symbology,
} from "scandit-capacitor-datacapture-barcode";

function ScanditCapacitorScannerTest({ onClose }) {
  const containerRef = useRef(null);
  const contextRef = useRef(null);
  const cameraRef = useRef(null);
  const barcodeCaptureRef = useRef(null);
  const viewRef = useRef(null);
  const hasScannedRef = useRef(false);

  const [status, setStatus] = useState("idle");
  const [scanValue, setScanValue] = useState("");
  const [symbologyValue, setSymbologyValue] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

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
        try { await context.dispose(); } catch { /* best-effort */ }
      }
    } finally {
      contextRef.current = null;
      cameraRef.current = null;
      barcodeCaptureRef.current = null;
      viewRef.current = null;
      hasScannedRef.current = false;
      setStatus("stopped");
    }
  }, []);

  const handleRescan = useCallback(async () => {
    setErrorMessage("");
    setScanValue("");
    setSymbologyValue("");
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
      console.info("NATIVE_SCANDIT_RESCAN");
    } catch (err) {
      console.error("NATIVE_SCANDIT_RESCAN_ERROR", err);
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
        // 1. Initialize native Capacitor plugins
        console.info("NATIVE_SCANDIT_INIT_START");
        await ScanditCaptureCorePlugin.initializePlugins();
        console.info("NATIVE_SCANDIT_PLUGINS_INITIALIZED");

        // 2. Create DataCaptureContext with license key
        const context = DataCaptureContext.forLicenseKey(licenseKey);
        contextRef.current = context;
        console.info("NATIVE_SCANDIT_CONTEXT_CREATED");

        // 3. Configure camera
        const camera = Camera.default;
        if (!camera) {
          throw new Error("No default camera found on this device.");
        }
        cameraRef.current = camera;
        await context.setFrameSource(camera);
        console.info("NATIVE_SCANDIT_CAMERA_ATTACHED");

        // 4. Configure BarcodeCapture settings
        const settings = new BarcodeCaptureSettings();
        settings.enableSymbologies([
          Symbology.EAN13UPCA,
          Symbology.UPCE,
          Symbology.EAN8,
          Symbology.Code128,
        ]);
        console.info("NATIVE_SCANDIT_SYMBOLOGIES_ENABLED", {
          symbologies: ["EAN13UPCA", "UPCE", "EAN8", "Code128"],
        });

        // 5. Create BarcodeCapture and associate it with the context
        const barcodeCapture = new BarcodeCapture(settings);
        barcodeCaptureRef.current = barcodeCapture;
        await context.setMode(barcodeCapture);
        console.info("NATIVE_SCANDIT_MODE_SET");

        // 6. Add scan listener
        barcodeCapture.addListener({
          didScan: async (_mode, session) => {
            if (hasScannedRef.current) return;
            const barcode = session.newlyRecognizedBarcode;
            if (!barcode) return;
            const data = String(barcode.data || "").trim();
            if (!data) return;

            hasScannedRef.current = true;
            // Pause scanning after first result
            _mode.isEnabled = false;

            console.info("NATIVE_SCANDIT_SCAN_RESULT", {
              data,
              symbology: barcode.symbology,
            });

            if (isMounted) {
              setScanValue(data);
              setSymbologyValue(String(barcode.symbology || ""));
              setStatus("scanned");
            }
          },
        });

        // 7. Create native DataCaptureView and connect to the DOM element
        const view = DataCaptureView.forContext(context);
        viewRef.current = view;
        view.connectToElement(containerRef.current);
        console.info("NATIVE_SCANDIT_VIEW_CONNECTED");

        // 8. Add default barcode capture overlay to the view
        const overlay = new BarcodeCaptureOverlay(barcodeCapture);
        await view.addOverlay(overlay);
        console.info("NATIVE_SCANDIT_OVERLAY_ADDED");

        // 9. Start the camera
        await camera.switchToDesiredState(FrameSourceState.On);
        console.info("NATIVE_SCANDIT_CAMERA_ON");

        if (isMounted) {
          setStatus("scanning");
          console.info("NATIVE_SCANDIT_READY");
        }
      } catch (err) {
        console.error("NATIVE_SCANDIT_ERROR", err);
        if (isMounted) {
          setStatus("error");
          setErrorMessage(String(err?.message || "Failed to initialize native Scandit scanner."));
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
    top: "max(86px, calc(env(safe-area-inset-top) + 72px))",
    zIndex: 10,
    borderRadius: "12px",
    padding: "8px 10px",
    background: "rgba(0,0,0,0.55)",
    border: "1px solid rgba(255,255,255,0.18)",
    pointerEvents: "none",
    maxWidth: "min(92vw, 420px)",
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
