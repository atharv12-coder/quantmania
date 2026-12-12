import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { useEffect, useRef, useState } from "react";
import type { HandPosition } from "./molecularTypes";

interface CameraHandTrackerProps {
  enabled: boolean;
  onHandUpdate: (hand: HandPosition | null, pinching: boolean) => void;
}

const VISION_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

export function CameraHandTracker({
  enabled,
  onHandUpdate,
}: CameraHandTrackerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const frameRef = useRef(0);
  const [status, setStatus] = useState<"idle" | "loading" | "active" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (!enabled) {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
      setStatus("idle");
      onHandUpdate(null, false);
      return;
    }

    const start = async () => {
      setStatus("loading");
      setError(null);
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera access is not supported by this browser.");
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) throw new Error("The camera preview could not be initialized.");
        video.srcObject = stream;
        await video.play();

        const fileset = await FilesetResolver.forVisionTasks(VISION_WASM_URL);
        let landmarker: HandLandmarker;
        try {
          landmarker = await HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: "GPU" },
            runningMode: "VIDEO",
            numHands: 1,
          });
        } catch {
          landmarker = await HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: "CPU" },
            runningMode: "VIDEO",
            numHands: 1,
          });
        }
        if (cancelled) {
          landmarker.close();
          return;
        }
        landmarkerRef.current = landmarker;
        setStatus("active");

        const detect = () => {
          if (cancelled || video.readyState < 2) {
            frameRef.current = requestAnimationFrame(detect);
            return;
          }
          const result = landmarker.detectForVideo(video, performance.now());
          const landmarks = result.landmarks[0];
          if (!landmarks) {
            onHandUpdate(null, false);
          } else {
            const wrist = landmarks[0];
            const thumb = landmarks[4];
            const index = landmarks[8];
            const pinchDistance = Math.hypot(
              thumb.x - index.x,
              thumb.y - index.y,
              (thumb.z ?? 0) - (index.z ?? 0),
            );
            onHandUpdate(
              { x: 1 - index.x, y: index.y, z: index.z ?? 0 },
              pinchDistance < 0.06,
            );
            void wrist;
          }
          frameRef.current = requestAnimationFrame(detect);
        };
        detect();
      } catch (caught) {
        if (cancelled) return;
        setStatus("error");
        setError(
          caught instanceof Error
            ? caught.message
            : "Unable to start camera hand tracking.",
        );
        onHandUpdate(null, false);
      }
    };

    void start();
    return () => {
      cancelled = true;
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      landmarkerRef.current?.close();
      landmarkerRef.current = null;
    };
  }, [enabled, onHandUpdate]);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-outline bg-app/60">
      <video
        ref={videoRef}
        muted
        playsInline
        aria-label="Live camera hand tracking preview"
        className={`h-52 w-full object-cover ${status === "active" ? "opacity-100" : "opacity-30"}`}
      />
      {status !== "active" && (
        <div className="absolute inset-0 flex items-center justify-center p-5 text-center">
          <p className="max-w-xs text-xs leading-relaxed text-muted">
            {status === "loading"
              ? "Requesting camera and loading local hand tracking…"
              : status === "error"
                ? error
                : "Camera hand tracking is stopped."}
          </p>
        </div>
      )}
    </div>
  );
}
