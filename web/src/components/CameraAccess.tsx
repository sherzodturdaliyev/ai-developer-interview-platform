import { useState } from "react";
import { Button } from "../ui";
import { cameraSupported, describeMediaError, UNSUPPORTED_MESSAGE } from "../lib/media";

// Camera and microphone are mandatory. There is deliberately no way to skip this step.
export function CameraAccess({ onStream, label = "Kamera va mikrofonga ruxsat berish" }: { onStream: (s: MediaStream) => void; label?: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!cameraSupported()) {
    return <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">{UNSUPPORTED_MESSAGE}</p>;
  }
  async function ask() {
    setBusy(true);
    setError("");
    try {
      onStream(await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 540 } }, audio: true }));
    } catch (e) {
      setError(describeMediaError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      {error && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <Button variant="secondary" onClick={ask} disabled={busy}>{error ? "Qayta urinish" : label}</Button>
    </div>
  );
}
