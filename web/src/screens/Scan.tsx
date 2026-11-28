import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { startScanning } from "../scan/camera";
import { NewCodes } from "../scan/codes";
import { SecondaryButton } from "../ui/Buttons";
import { useDialogFocus } from "../ui/dialogFocus";
import { NavBar } from "../ui/NavBar";

/**
 * The camera looks for EAN-13, EAN-8 and UPC barcodes. Where scanning is not possible (no camera, no permission), the
 * barcode can be typed in (ScanSheet.swift). A misread does nothing: the camera keeps looking.
 */
export function Scan({
  isBarcode,
  isLookingUp,
  onCode,
  onCancel,
}: {
  /** Whether a typed code is a barcode at all (FitlingCore Barcode); a wrong one is told, not looked up (UNFORGET A3). */
  isBarcode: (code: string) => boolean;
  /** A code is being looked up: said here, so the camera does not seem dead (A3). */
  isLookingUp: boolean;
  onCode: (code: string) => void;
  onCancel: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [canScan, setCanScan] = useState(true);
  const [typed, setTyped] = useState("");
  const [typedIsInvalid, setTypedIsInvalid] = useState(false);
  const latest = useRef(onCode);
  latest.current = onCode;
  useDialogFocus(sheet, onCancel);

  useEffect(() => {
    if (!video.current) return;
    let stop: (() => void) | undefined;
    let closed = false;
    const codes = new NewCodes();
    startScanning(video.current, (code) => codes.accept(code) && latest.current(code)).then(
      (stopper) => (closed ? stopper() : (stop = stopper)),
      () => setCanScan(false),
    );
    return () => {
      closed = true;
      stop?.();
    };
  }, []);

  return (
    <div ref={sheet} className="sheet" role="dialog" aria-modal="true" aria-label={t("scan.title")} tabIndex={-1} data-screen="scan">
      <NavBar
        title={t("scan.title")}
        leading={
          <button type="button" className="nav-back nav-action" onClick={onCancel}>
            {t("common.cancel")}
          </button>
        }
      />
      <div className="scan stack-l">
        {canScan ? (
          <video ref={video} className="scan-camera" muted playsInline aria-label={t("scan.title")} />
        ) : (
          <p>{t("scan.unavailable")}</p>
        )}
        <form
          className="scan-manual"
          onSubmit={(event) => {
            event.preventDefault();
            if (typed === "") return;
            const valid = isBarcode(typed);
            setTypedIsInvalid(!valid);
            if (valid) onCode(typed);
          }}
        >
          <input
            className="text-field scan-field"
            inputMode="numeric"
            placeholder={t("scan.manual.field")}
            aria-label={t("scan.manual.field")}
            data-testid="scan.manual"
            aria-invalid={typedIsInvalid}
            aria-describedby={typedIsInvalid ? "scan-invalid" : undefined}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              setTypedIsInvalid(false);
            }}
          />
          <SecondaryButton type="submit" disabled={typed === ""} data-testid="scan.manual.submit">
            {t("scan.manual.submit")}
          </SecondaryButton>
        </form>
        {typedIsInvalid && (
          <p className="footnote" id="scan-invalid" role="alert">
            {t("scan.manual.invalid")}
          </p>
        )}
        {/* Always there, so a screen reader hears the text that comes into it (review of Fable 5.2 on PR #71). */}
        <p className="footnote" role="status">
          {isLookingUp && (
            <>
              <span className="spinner" aria-hidden="true" /> {t("scan.lookingUp")}
            </>
          )}
        </p>
      </div>
    </div>
  );
}
