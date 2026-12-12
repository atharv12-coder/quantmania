import {
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { fetchHealthStatus } from "../../services/healthService";

export interface FissionCoordinate {
  x: number;
  y: number;
  z?: number;
}

export interface FissionPinchGestureUpdate {
  phase: "tracking" | "release" | "cancel";
  hands: [FissionCoordinate, FissionCoordinate];
  dragged: boolean;
  spreadDistanceCm: number;
}

export interface ProcessedFissionCoordinates {
  center: FissionCoordinate;
  spread: number;
}

interface FissionLogicModuleProps {
  pinchGestureRef: MutableRefObject<FissionPinchGestureUpdate | null>;
}

type FissionStage = "idle" | "processing" | "initiation" | "separation" | "complete";
type BackendStatus = "checking" | "connected" | "offline";

const MINIMUM_FISSION_SPREAD_CM = 5;

const STAGE_SUBTITLES: Record<FissionStage, string> = {
  idle: "Pinch with both hands over the nucleus, spread them about 5 cm, then release.",
  processing: "Pinch released — resolving the two fragment positions.",
  initiation: "Neutron absorption destabilizes the heavy nucleus.",
  separation: "The nucleus splits; fragments accelerate apart and release energy.",
  complete: "Two daughter nuclei remain as the reaction products.",
};

type FissionHands = [FissionCoordinate, FissionCoordinate];

function getSeparatedHands(coordinates: FissionCoordinate[]): FissionHands | null {
  const first = coordinates[0];
  const second = coordinates[1];
  if (
    !first ||
    !second ||
    !Number.isFinite(first.x) ||
    !Number.isFinite(first.y) ||
    !Number.isFinite(second.x) ||
    !Number.isFinite(second.y) ||
    Math.hypot(first.x - second.x, first.y - second.y) <= Number.EPSILON
  ) {
    return null;
  }
  return [first, second];
}

function sameHandPositions(first: FissionHands, second: FissionHands): boolean {
  return first[0].x === second[0].x &&
    first[0].y === second[0].y &&
    first[1].x === second[1].x &&
    first[1].y === second[1].y;
}

export async function processFissionCoordinates(
  coordinates: FissionCoordinate[],
): Promise<ProcessedFissionCoordinates> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));

  const validCoordinates = coordinates
    .slice(0, 128)
    .filter(
      (point) =>
        Number.isFinite(point.x) &&
        Number.isFinite(point.y) &&
        (point.z === undefined || Number.isFinite(point.z)),
    );

  if (validCoordinates.length === 0) {
    return { center: { x: 0.5, y: 0.5, z: 0 }, spread: 0 };
  }

  const center = validCoordinates.reduce<{ x: number; y: number; z: number }>(
    (sum, point) => ({
      x: sum.x + point.x / validCoordinates.length,
      y: sum.y + point.y / validCoordinates.length,
      z: sum.z + (point.z ?? 0) / validCoordinates.length,
    }),
    { x: 0, y: 0, z: 0 },
  );
  const spread =
    validCoordinates.reduce((sum, point) => {
      const dx = point.x - center.x;
      const dy = point.y - center.y;
      const dz = (point.z ?? 0) - center.z;
      return sum + Math.sqrt(dx * dx + dy * dy + dz * dz);
    }, 0) / validCoordinates.length;

  return { center, spread };
}

export function FissionLogicModule({
  pinchGestureRef,
}: FissionLogicModuleProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timersRef = useRef<number[]>([]);
  const startedAtRef = useRef<number | null>(null);
  const lastProcessedGestureRef = useRef<FissionPinchGestureUpdate | null>(null);
  const lastReleaseRef = useRef<FissionHands | null>(null);
  const startFissionRef = useRef<(hands: FissionHands) => void>(() => {});
  const [stage, setStage] = useState<FissionStage>("idle");
  const [fragmentHands, setFragmentHands] = useState<FissionHands | null>(null);
  const fragmentHandsRef = useRef<FissionHands | null>(fragmentHands);
  fragmentHandsRef.current = fragmentHands;
  const [reaction, setReaction] = useState<ProcessedFissionCoordinates>({
    center: { x: 0.5, y: 0.5, z: 0 },
    spread: 0,
  });
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");
  const [backendError, setBackendError] = useState<string | null>(null);
  const [isCheckingBackend, setIsCheckingBackend] = useState(true);
  const [retryRequest, setRetryRequest] = useState(0);

  const startFission = (hands: FissionHands) => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current = [];
    startedAtRef.current = null;
    setFragmentHands(hands);
    setStage("processing");
    void processFissionCoordinates(hands).then((processed) => {
      setReaction(processed);
      startedAtRef.current = performance.now();
      setStage("initiation");
      timersRef.current = [
        window.setTimeout(() => setStage("separation"), 320),
        window.setTimeout(() => setStage("complete"), 2200),
        window.setTimeout(() => setStage("idle"), 5800),
      ];
    });
  };
  startFissionRef.current = startFission;

  const processPinchGesture = (pinchGesture: FissionPinchGestureUpdate) => {
    if (pinchGesture.phase === "tracking") {
      lastReleaseRef.current = null;
      return;
    }

    if (pinchGesture.phase === "cancel") {
      lastReleaseRef.current = null;
      return;
    }

    if (
      !pinchGesture.dragged ||
      !Number.isFinite(pinchGesture.spreadDistanceCm) ||
      pinchGesture.spreadDistanceCm < MINIMUM_FISSION_SPREAD_CM
    ) {
      return;
    }
    const hands = getSeparatedHands(pinchGesture.hands);
    if (!hands) return;
    if (lastReleaseRef.current && sameHandPositions(lastReleaseRef.current, hands)) return;
    lastReleaseRef.current = hands;
    startFissionRef.current(hands);
  };

  useEffect(() => {
    let cancelled = false;
    let retryTimer = 0;

    const checkBackend = async () => {
      if (!cancelled) setIsCheckingBackend(true);
      try {
        await fetchHealthStatus();
        if (!cancelled) {
          setBackendStatus("connected");
          setBackendError(null);
        }
      } catch (error: unknown) {
        if (!cancelled) {
          setBackendStatus("offline");
          setBackendError(
            error instanceof Error ? error.message : "Unable to reach the backend health endpoint.",
          );
        }
      } finally {
        if (!cancelled) {
          setIsCheckingBackend(false);
          retryTimer = window.setTimeout(() => void checkBackend(), 5000);
        }
      }
    };

    void checkBackend();
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
    };
  }, [retryRequest]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let frameId = 0;
    let width = 0;
    let height = 0;
    const particles = Array.from({ length: 42 }, (_, index) => ({
      angle: (index / 42) * Math.PI * 2,
      speed: 0.35 + ((index * 17) % 23) / 30,
      size: 0.7 + ((index * 7) % 10) / 10,
      hue: index % 2 === 0 ? 190 : 326,
      neutron: index < 3,
      neutronHandIndex: index % 2,
    }));

    const resize = () => {
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = bounds.width;
      height = bounds.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const draw = (timestamp: number) => {
      context.clearRect(0, 0, width, height);
      const pinchGesture = pinchGestureRef.current;
      if (pinchGesture && pinchGesture !== lastProcessedGestureRef.current) {
        lastProcessedGestureRef.current = pinchGesture;
        processPinchGesture(pinchGesture);
      }
      const start = startedAtRef.current;
      if (start !== null) {
        const progress = Math.min((timestamp - start) / 2100, 1);
        const originX = width / 2;
        const originY = height / 2;
        particles.forEach((particle) => {
          const distance = progress * (58 + particle.speed * 112);
          const hands = fragmentHandsRef.current;
          const cameraWidth = Math.min(width, 600);
          const cameraLeft = (width - cameraWidth) / 2;
          const hand =
            particle.neutron && hands
              ? hands[particle.neutronHandIndex]
              : null;
          const particleOriginX = hand
            ? cameraLeft + Math.max(0, Math.min(1, hand.x)) * cameraWidth
            : originX;
          const particleOriginY = hand
            ? Math.max(0, Math.min(1, hand.y)) * height
            : originY;
          const x = particleOriginX + Math.cos(particle.angle) * distance;
          const y = particleOriginY + Math.sin(particle.angle) * distance * 0.62;
          const tail = 8 + particle.speed * 12;
          context.beginPath();
          if (particle.neutron) {
            context.arc(x, y, 2.5, 0, Math.PI * 2);
            context.fillStyle = "#b8ffff";
            context.shadowColor = "#65f6ff";
            context.shadowBlur = 12;
            context.fill();
            return;
          }
          context.moveTo(
            x - Math.cos(particle.angle) * tail,
            y - Math.sin(particle.angle) * tail * 0.62,
          );
          context.lineTo(x, y);
          context.strokeStyle = `hsla(${particle.hue}, 100%, 70%, ${1 - progress * 0.72})`;
          context.lineWidth = particle.size;
          context.shadowColor = `hsl(${particle.hue}, 100%, 68%)`;
          context.shadowBlur = 10;
          context.stroke();
        });
        context.shadowBlur = 0;
        if (progress === 1) startedAtRef.current = null;
      }
      if (pinchGesture?.phase === "tracking" && pinchGesture.dragged) {
        context.save();
        context.strokeStyle = "#ff69c9";
        context.lineWidth = 2.5;
        context.shadowColor = "#ff69c9";
        context.shadowBlur = 13;
        context.globalAlpha = 0.9;
        const cameraWidth = Math.min(width, 600);
        const cameraLeft = (width - cameraWidth) / 2;
        pinchGesture.hands.forEach((hand) => {
          const x = cameraLeft + Math.max(0, Math.min(1, hand.x)) * cameraWidth;
          const y = Math.max(0, Math.min(1, hand.y)) * height;
          context.beginPath();
          context.moveTo(width / 2, height / 2);
          context.quadraticCurveTo(
            (width / 2 + x) / 2,
            (height / 2 + y) / 2 - 22,
            x,
            y,
          );
          context.stroke();
        });
        context.restore();
      }
      frameId = window.requestAnimationFrame(draw);
    };

    resize();
    window.addEventListener("resize", resize);
    frameId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  const cameraFocused = stage === "separation" || stage === "complete";
  const fragmentA = fragmentHands?.[0] ?? { x: 0.38, y: 0.5 };
  const fragmentB = fragmentHands?.[1] ?? { x: 0.62, y: 0.5 };
  const reactionStyle = {
    "--hand-x": `${Math.max(0, Math.min(1, reaction.center.x)) * 100}%`,
    "--hand-y": `${Math.max(0, Math.min(1, reaction.center.y)) * 100}%`,
    "--hand-spread": `${Math.min(reaction.spread, 0.4) * 100}%`,
    "--fragment-a-x": `${Math.max(0, Math.min(1, fragmentA.x)) * 100}%`,
    "--fragment-a-y": `${Math.max(0, Math.min(1, fragmentA.y)) * 100}%`,
    "--fragment-b-x": `${Math.max(0, Math.min(1, fragmentB.x)) * 100}%`,
    "--fragment-b-y": `${Math.max(0, Math.min(1, fragmentB.y)) * 100}%`,
  } as React.CSSProperties;

  return (
    <section className="fission-module" aria-label="Nuclear fission hologram">
      <style>{`
        .fission-module {
          --cyan: #66f4ff;
          --pink: #ff6ac1;
          --ink: #eafaff;
          position: relative;
          isolation: isolate;
          overflow: hidden;
          min-height: 490px;
          border: 1px solid rgba(102, 244, 255, .2);
          border-radius: 24px;
          color: var(--ink);
          background:
            radial-gradient(ellipse at 50% 45%, rgba(32, 75, 111, .36), transparent 48%),
            linear-gradient(145deg, #0b1425 0%, #080c18 60%, #100d20 100%);
          box-shadow: inset 0 0 70px rgba(37, 183, 220, .06), 0 24px 70px rgba(0, 0, 0, .28);
          font-family: Inter, ui-sans-serif, system-ui, sans-serif;
        }
        .fission-module * { box-sizing: border-box; }
        .fission-grid {
          position: absolute; inset: 0; z-index: -1; opacity: .18;
          background-image: linear-gradient(rgba(102,244,255,.09) 1px, transparent 1px),
            linear-gradient(90deg, rgba(102,244,255,.09) 1px, transparent 1px);
          background-size: 46px 46px;
          mask-image: radial-gradient(ellipse at center, black 0%, transparent 76%);
        }
        .fission-topbar {
          position: relative; z-index: 3; display: flex; justify-content: space-between;
          gap: 16px; padding: 22px 26px 0;
        }
        .fission-eyebrow { margin: 0 0 5px; color: var(--cyan); font-size: 10px; font-weight: 750; letter-spacing: .2em; text-transform: uppercase; }
        .fission-title { margin: 0; font-size: 19px; font-weight: 620; letter-spacing: -.025em; }
        .fission-status {
          align-self: flex-start; display: flex; align-items: center; gap: 8px; padding: 7px 10px;
          border: 1px solid rgba(102,244,255,.18); border-radius: 999px;
          color: rgba(224,248,255,.76); background: rgba(10,25,40,.58);
          font-size: 10px; letter-spacing: .12em; text-transform: uppercase;
        }
        .fission-status-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--cyan); box-shadow: 0 0 11px var(--cyan); }
        .fission-status-stack { display: grid; justify-items: end; gap: 7px; }
        .fission-status-dot.connected { background: #64f2ab; box-shadow: 0 0 11px #64f2ab; }
        .fission-status-dot.offline { background: #ff7188; box-shadow: 0 0 11px #ff7188; }
        .fission-connection-overlay {
          position: absolute; inset: 0; z-index: 10; display: grid; place-items: center;
          padding: 24px; background: rgba(3, 8, 17, .78); backdrop-filter: blur(9px);
        }
        .fission-connection-card {
          width: min(100%, 430px); padding: 24px; border: 1px solid rgba(255,113,136,.34);
          border-radius: 18px; background: linear-gradient(145deg, rgba(28,20,37,.97), rgba(11,17,31,.97));
          box-shadow: 0 18px 70px rgba(0,0,0,.5), 0 0 40px rgba(255,80,120,.08);
        }
        .fission-connection-title { margin: 0; color: #ff9aab; font-size: 16px; font-weight: 700; }
        .fission-connection-copy { margin: 9px 0 0; color: rgba(229,237,248,.82); font-size: 12px; line-height: 1.65; }
        .fission-connection-error {
          margin: 12px 0 0; padding: 9px 11px; border-radius: 9px;
          color: #ffc0ca; background: rgba(255,113,136,.08); font-size: 11px; line-height: 1.5;
          overflow-wrap: anywhere;
        }
        .fission-retry-button {
          display: inline-flex; align-items: center; justify-content: center; gap: 8px;
          min-height: 38px; margin-top: 17px; padding: 0 14px; border: 1px solid rgba(102,244,255,.38);
          border-radius: 10px; color: #dffbff; background: rgba(46,189,213,.13);
          font: inherit; font-size: 11px; font-weight: 650; cursor: pointer;
          transition: background 160ms ease, border-color 160ms ease, opacity 160ms ease;
        }
        .fission-retry-button:hover:not(:disabled) { border-color: var(--cyan); background: rgba(46,189,213,.22); }
        .fission-retry-button:disabled { cursor: wait; opacity: .65; }
        .fission-stage {
          position: relative; display: grid; place-items: center; height: 340px; margin-top: 5px;
          perspective: 900px;
        }
        .fission-camera {
          position: relative; width: min(100%, 600px); height: 100%; transform-style: preserve-3d;
          transform: translate3d(0, 0, 0) scale(1);
          transition: transform 1100ms cubic-bezier(.2,.72,.2,1);
        }
        .fission-camera.focused { transform: translate3d(0, -5px, 42px) scale(1.09); }
        .fission-orbit {
          position: absolute; left: 50%; top: 50%; width: 205px; height: 205px; border-radius: 50%;
          border: 1px solid rgba(102,244,255,.16); transform: translate(-50%,-50%) rotateX(68deg);
          box-shadow: 0 0 40px rgba(58,205,238,.04);
        }
        .fission-orbit::after {
          content: ""; position: absolute; inset: 18px; border: 1px dashed rgba(102,244,255,.12); border-radius: 50%;
        }
        .fission-core {
          position: absolute; left: 50%; top: 50%; z-index: 2; width: 84px; height: 84px;
          display: grid; place-items: center; border-radius: 50%;
          background: radial-gradient(circle at 35% 30%, #fff8, transparent 18%), radial-gradient(circle at 40% 35%, #ffb3da, #fa4aab 42%, #8d247b 76%, #352050);
          box-shadow: 0 0 20px #ff5bb6, 0 0 58px rgba(255,66,170,.62), inset -9px -10px 20px #341347;
          transform: translate(-50%,-50%) scale(1); opacity: 1;
          transition: transform 500ms ease, opacity 380ms ease, filter 450ms ease;
          animation: fission-pulse 2.8s ease-in-out infinite;
        }
        .fission-core::after {
          content: ""; width: 14px; height: 14px; border-radius: 50%; background: #fff;
          box-shadow: 17px -9px 0 -3px #ffd5ea, -15px 7px 0 -4px #ff8ac6, 4px 19px 0 -4px #ffe2f2;
        }
        .fission-camera.exploding .fission-core { transform: translate(-50%,-50%) scale(2.4); opacity: 0; filter: hue-rotate(70deg); }
        .fission-mass {
          position: absolute; z-index: 2; width: 75px; height: 75px;
          border: 1px solid rgba(255,255,255,.6); border-radius: 42% 58% 54% 46%;
          opacity: 0; transform: translate(-50%,-50%) scale(.2);
          transition: transform 1150ms cubic-bezier(.12,.78,.2,1), opacity 380ms ease, background 800ms ease, box-shadow 800ms ease;
        }
        .fission-mass-a {
          left: var(--fragment-a-x); top: var(--fragment-a-y);
          background: radial-gradient(circle at 34% 30%, #fff, #ffd09b 8%, #ff9a54 33%, #bf3d62 68%, #501f5d);
          box-shadow: 0 0 22px #ff9d67, 0 0 56px rgba(255,112,81,.6), inset -8px -8px 18px #3d194e;
        }
        .fission-mass-b {
          left: var(--fragment-b-x); top: var(--fragment-b-y);
          width: 64px; height: 64px;
          background: radial-gradient(circle at 35% 28%, #fff, #c0ffff 8%, #4ee9ff 34%, #3182db 68%, #252d70);
          box-shadow: 0 0 22px #64f6ff, 0 0 58px rgba(55,207,255,.62), inset -8px -8px 18px #17285a;
        }
        .fission-camera.exploding .fission-mass { opacity: 1; }
        .fission-camera.exploding .fission-mass-a { transform: translate(-50%,-50%) rotate(-18deg) scale(1); }
        .fission-camera.exploding .fission-mass-b { transform: translate(-50%,-50%) rotate(18deg) scale(1); }
        .fission-camera.exploding .fission-mass-a { animation: fission-color-a 1800ms ease-out both; }
        .fission-camera.exploding .fission-mass-b { animation: fission-color-b 1800ms ease-out both; }
        .fission-label {
          position: absolute; z-index: 3;
          color: rgba(225,248,255,.72); font-size: 9px; letter-spacing: .15em; white-space: nowrap;
          opacity: 0; transform: translate(-50%, 0); transition: opacity 450ms ease 550ms;
        }
        .fission-camera.exploding .fission-label { opacity: 1; }
        .fission-label-a { left: var(--fragment-a-x); top: calc(var(--fragment-a-y) + 40px); }
        .fission-label-b { left: var(--fragment-b-x); top: calc(var(--fragment-b-y) + 40px); }
        .fission-particles { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
        .fission-coordinate {
          position: absolute; z-index: 1; left: var(--hand-x); top: var(--hand-y);
          width: 5px; height: 5px; border-radius: 50%; background: var(--cyan);
          opacity: 0; box-shadow: 0 0 12px var(--cyan);
          transition: left 500ms ease, top 500ms ease, opacity 350ms ease;
        }
        .fission-module[data-stage="processing"] .fission-coordinate { opacity: .9; }
        .fission-caption {
          position: absolute; left: 50%; bottom: 11px; z-index: 3; width: min(88%, 500px);
          padding: 13px 18px; border: 1px solid rgba(102,244,255,.17); border-radius: 12px;
          color: #e7faff; background: rgba(6,14,27,.82); text-align: center;
          font-size: 12px; line-height: 1.5; letter-spacing: .015em;
          transform: translateX(-50%); box-shadow: 0 8px 30px rgba(0,0,0,.2);
        }
        .fission-caption::before { content: "REACTION LOG"; display: block; margin-bottom: 4px; color: var(--cyan); font-size: 8px; font-weight: 750; letter-spacing: .2em; }
        .fission-telemetry {
          display: flex; justify-content: center; gap: 25px; padding: 0 20px 19px;
          color: rgba(195,225,238,.55); font-size: 9px; letter-spacing: .1em; text-transform: uppercase;
        }
        .fission-telemetry strong { color: rgba(211,244,255,.85); font-weight: 600; }
        @keyframes fission-pulse { 50% { filter: brightness(1.2); box-shadow: 0 0 28px #ff5bb6, 0 0 74px rgba(255,66,170,.75), inset -9px -10px 20px #341347; } }
        @keyframes fission-color-a { 0% { filter: hue-rotate(-35deg) brightness(1.65); } 100% { filter: hue-rotate(0) brightness(1); } }
        @keyframes fission-color-b { 0% { filter: hue-rotate(60deg) brightness(1.7); } 100% { filter: hue-rotate(0) brightness(1); } }
        @media (max-width: 560px) {
          .fission-module { min-height: 440px; border-radius: 18px; }
          .fission-topbar { padding: 18px 17px 0; }
          .fission-title { font-size: 16px; }
          .fission-stage { height: 300px; }
          .fission-camera.exploding .fission-mass-a { transform: translate(-50%,-50%) scale(.88); }
          .fission-camera.exploding .fission-mass-b { transform: translate(-50%,-50%) scale(.88); }
          .fission-telemetry { gap: 12px; font-size: 8px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .fission-module *, .fission-module *::before, .fission-module *::after {
            animation-duration: .01ms !important; transition-duration: .01ms !important;
          }
        }
      `}</style>
      <div className="fission-grid" aria-hidden="true" />
      <header className="fission-topbar">
        <div>
          <p className="fission-eyebrow">Quantum reaction lab · 01</p>
          <h2 className="fission-title">Nuclear fission sequence</h2>
        </div>
        <div className="fission-status-stack">
          <div className="fission-status" aria-live="polite">
            <span className={`fission-status-dot ${backendStatus}`} />
            {backendStatus === "connected"
              ? "Backend connected"
              : backendStatus === "offline"
                ? "Backend offline"
                : "Connecting"}
          </div>
          <div className="fission-status">
            <span className="fission-status-dot" />
            {stage === "idle" ? "Awaiting gesture" : stage}
          </div>
        </div>
      </header>
      <div className="fission-stage" role="img" aria-label="Holographic visualization of a nucleus splitting into two fragments">
        <div className={`fission-camera${cameraFocused ? " focused" : ""}${stage === "initiation" || stage === "separation" || stage === "complete" ? " exploding" : ""}`} style={reactionStyle}>
          <div className="fission-orbit" />
          <div className="fission-coordinate" />
          <div className="fission-core" />
          <div className="fission-mass fission-mass-a" />
          <div className="fission-mass fission-mass-b" />
          <span className="fission-label fission-label-a">FRAGMENT A · Ba-141</span>
          <span className="fission-label fission-label-b">FRAGMENT B · Kr-92</span>
        </div>
        <canvas ref={canvasRef} className="fission-particles" aria-hidden="true" />
        <div className="fission-caption" aria-live="polite" aria-atomic="true">
          {STAGE_SUBTITLES[stage]}
        </div>
      </div>
      <footer className="fission-telemetry" aria-label="Reaction telemetry">
        <span>Coordinate center <strong>{reaction.center.x.toFixed(2)}, {reaction.center.y.toFixed(2)}</strong></span>
        <span>Input spread <strong>{reaction.spread.toFixed(3)}</strong></span>
        <span>Products <strong>2 daughter nuclei</strong></span>
      </footer>
      {backendStatus === "offline" && (
        <div className="fission-connection-overlay" role="alert" aria-live="assertive">
          <div className="fission-connection-card">
            <p className="fission-eyebrow">Connection interrupted</p>
            <h3 className="fission-connection-title">Backend unavailable</h3>
            <p className="fission-connection-copy">
              Fission telemetry can’t reach the local service at{" "}
              <strong>http://127.0.0.1:8000</strong>. The module will retry automatically every
              five seconds.
            </p>
            {backendError && <p className="fission-connection-error">{backendError}</p>}
            <button
              className="fission-retry-button"
              type="button"
              disabled={isCheckingBackend}
              onClick={() => {
                setIsCheckingBackend(true);
                setRetryRequest((attempt) => attempt + 1);
              }}
            >
              {isCheckingBackend ? "Reconnecting…" : "Retry connection"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
