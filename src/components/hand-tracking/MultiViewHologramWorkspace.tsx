import * as THREE from "three";
import { useEffect, useRef, useState } from "react";
import type {
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from "react";
import type { MultiViewReconstruction } from "./objectScannerService";

interface HandPosition {
  x: number;
  y: number;
}

interface MultiViewHologramWorkspaceProps {
  reconstruction: MultiViewReconstruction;
  handPinching: boolean;
  handPosition: HandPosition | null;
  handPose: "open" | "fist" | "unknown";
  onClose: () => void;
}

interface PointerPosition {
  x: number;
  y: number;
}

export function MultiViewHologramWorkspace({
  reconstruction,
  handPinching,
  handPosition,
  handPose,
  onClose,
}: MultiViewHologramWorkspaceProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const activePointersRef = useRef(new Map<number, PointerPosition>());
  const pointerStartDistanceRef = useRef<number | null>(null);
  const pointerStartZoomRef = useRef(4.5);
  const pointerMoveModeRef = useRef(false);
  const handPreviousRef = useRef<HandPosition | null>(null);
  const handPinchStartedAtRef = useRef<number | null>(null);
  const handPinchFramesRef = useRef(0);
  const handPoseCandidateRef = useRef<"open" | "fist" | "unknown">("unknown");
  const handPoseCandidateAtRef = useRef(0);
  const stableHandPoseRef = useRef<"open" | "fist" | "unknown">("unknown");
  const [autoRotate, setAutoRotate] = useState(true);
  const [gestureControls, setGestureControls] = useState(true);
  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;
  const handPinchingRef = useRef(handPinching);
  handPinchingRef.current = handPinching;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0, 4.5);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "low-power",
      });
    } catch (error) {
      console.error("Could not initialize the reconstructed-object viewer.", error);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x020617, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-label", "Reconstructed sparse point cloud");
    host.appendChild(renderer.domElement);

    const group = new THREE.Group();
    groupRef.current = group;
    const positions = new Float32Array(reconstruction.pointCloud.length * 3);
    const colors = new Float32Array(reconstruction.pointCloud.length * 3);
    const hologramTint = [0.26, 0.78, 1.0] as const;
    reconstruction.pointCloud.forEach((point, index) => {
      positions.set(point.position, index * 3);
      colors.set(
        point.color.map(
          (channel, channelIndex) =>
            channel * 0.45 / 255 + hologramTint[channelIndex] * 0.55,
        ),
        index * 3,
      );
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (bounds) {
      const center = bounds.getCenter(new THREE.Vector3());
      geometry.translate(-center.x, -center.y, -center.z);
      const size = bounds.getSize(new THREE.Vector3());
      const maximumDimension = Math.max(size.x, size.y, size.z, 0.001);
      group.scale.setScalar(2.2 / maximumDimension);
    }

    const glow = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0x18b9ff,
        size: 0.075,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 0.035,
        sizeAttenuation: true,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
    );
    glow.renderOrder = 0;
    points.renderOrder = 1;
    group.add(glow, points);
    scene.add(group);

    const resize = () => {
      const { width, height } = host.getBoundingClientRect();
      if (width < 1 || height < 1) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    let frameId = 0;
    let previousFrameAt = 0;
    const animate = (now: number) => {
      if (previousFrameAt && autoRotateRef.current && !handPinchingRef.current) {
        group.rotation.y += Math.min((now - previousFrameAt) / 1000, 0.1) * 0.24;
      }
      previousFrameAt = now;
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      groupRef.current = null;
      cameraRef.current = null;
      geometry.dispose();
      [glow, points].forEach((cloud) => {
        const material = cloud.material;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [reconstruction]);

  useEffect(() => {
    if (!gestureControls) {
      handPreviousRef.current = null;
      handPinchStartedAtRef.current = null;
      handPinchFramesRef.current = 0;
      handPoseCandidateRef.current = "unknown";
      handPoseCandidateAtRef.current = performance.now();
      stableHandPoseRef.current = "unknown";
      return;
    }
    if (handPose !== "unknown") {
      if (handPoseCandidateRef.current !== handPose) {
        handPoseCandidateRef.current = handPose;
        handPoseCandidateAtRef.current = performance.now();
      } else if (
        performance.now() - handPoseCandidateAtRef.current >= 250 &&
        stableHandPoseRef.current !== handPose
      ) {
        stableHandPoseRef.current = handPose;
        setAutoRotate(handPose === "fist");
      }
    } else {
      handPoseCandidateRef.current = "unknown";
      handPoseCandidateAtRef.current = performance.now();
    }

    if (!handPinching || !handPosition) {
      handPreviousRef.current = null;
      handPinchStartedAtRef.current = null;
      handPinchFramesRef.current = 0;
      return;
    }
    if (handPinchStartedAtRef.current === null) {
      handPinchStartedAtRef.current = performance.now();
      handPinchFramesRef.current = 1;
      handPreviousRef.current = handPosition;
      return;
    }
    handPinchFramesRef.current += 1;
    const previous = handPreviousRef.current;
    const stablePinch =
      handPinchFramesRef.current >= 3 &&
      performance.now() - handPinchStartedAtRef.current >= 350;
    if (previous && groupRef.current && stablePinch) {
      groupRef.current.rotation.y +=
        (handPosition.x - previous.x) * Math.PI * 2;
      groupRef.current.position.y = Math.max(
        -1.5,
        Math.min(
          1.5,
          groupRef.current.position.y -
            (handPosition.y - previous.y) * 1.8,
        ),
      );
    }
    handPreviousRef.current = handPosition;
  }, [gestureControls, handPinching, handPosition, handPose]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    pointerMoveModeRef.current = event.shiftKey;
    if (activePointersRef.current.size === 2) {
      const [first, second] = [...activePointersRef.current.values()];
      pointerStartDistanceRef.current = Math.hypot(
        first.x - second.x,
        first.y - second.y,
      );
      pointerStartZoomRef.current = cameraRef.current?.position.z ?? 4.5;
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const previous = activePointersRef.current.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    activePointersRef.current.set(event.pointerId, next);
    if (activePointersRef.current.size >= 2) {
      const [first, second] = [...activePointersRef.current.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const startDistance = pointerStartDistanceRef.current;
      if (startDistance && cameraRef.current) {
        cameraRef.current.position.z = Math.max(
          2,
          Math.min(10, pointerStartZoomRef.current * (startDistance / distance)),
        );
      }
    } else if (groupRef.current) {
      if (pointerMoveModeRef.current) {
        groupRef.current.position.x = Math.max(
          -1.5,
          Math.min(1.5, groupRef.current.position.x + (next.x - previous.x) * 0.005),
        );
        groupRef.current.position.y = Math.max(
          -1.5,
          Math.min(1.5, groupRef.current.position.y - (next.y - previous.y) * 0.005),
        );
      } else {
        groupRef.current.rotation.y += (next.x - previous.x) * 0.008;
        groupRef.current.rotation.x += (next.y - previous.y) * 0.008;
      }
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(event.pointerId);
    pointerStartDistanceRef.current = null;
    if (activePointersRef.current.size === 0) pointerMoveModeRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!cameraRef.current) return;
    cameraRef.current.position.z = Math.max(
      2,
      Math.min(10, cameraRef.current.position.z + Math.sign(event.deltaY) * 0.35),
    );
  };

  const resetView = () => {
    if (groupRef.current) groupRef.current.rotation.set(0, 0, 0);
    if (groupRef.current) groupRef.current.position.set(0, 0, 0);
    if (cameraRef.current) cameraRef.current.position.set(0, 0, 4.5);
    setAutoRotate(true);
  };

  const moveModel = (x: number, y: number) => {
    if (!groupRef.current) return;
    groupRef.current.position.x = Math.max(
      -1.5,
      Math.min(1.5, groupRef.current.position.x + x),
    );
    groupRef.current.position.y = Math.max(
      -1.5,
      Math.min(1.5, groupRef.current.position.y + y),
    );
  };

  const exportPointCloud = () => {
    const url = URL.createObjectURL(
      new Blob([reconstruction.ply], { type: "application/vnd.ply" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${reconstruction.objectName.replace(/[^a-z0-9-_]/gi, "-")}-sparse-point-cloud.ply`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section
      className="fixed inset-0 z-[10000] bg-slate-950 text-white"
      aria-label="Independent reconstructed object workspace"
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
      onPointerCancel={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
    >
      <div
        ref={hostRef}
        className="absolute inset-0 touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(8,145,178,0.12),transparent_58%)]" />
      <header className="absolute left-4 right-4 top-4 flex items-start justify-between gap-4">
        <div className="max-w-xl rounded-xl border border-cyan-300/20 bg-slate-950/85 p-4 backdrop-blur">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-200">
            Reconstructed hologram · sparse point cloud
          </p>
          <h2 className="mt-1 text-lg font-semibold">{reconstruction.objectName}</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            {reconstruction.message}
          </p>
          <p className="mt-2 font-mono text-[10px] text-cyan-100">
            {reconstruction.viewsUsed} views · {reconstruction.pointCount} triangulated points · identity consistency screened
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto rounded-lg border border-white/15 bg-slate-950/85 px-3 py-2 text-sm text-slate-100 hover:bg-white/10"
          aria-label="Close reconstructed hologram workspace"
        >
          Close
        </button>
      </header>
      <div className="pointer-events-auto absolute bottom-5 left-1/2 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-cyan-200/20 bg-slate-950/85 p-2 backdrop-blur">
        <button
          type="button"
          onClick={() => setAutoRotate((value) => !value)}
          className="rounded-lg border border-cyan-200/20 px-3 py-2 text-xs text-cyan-100"
          aria-pressed={autoRotate}
        >
          Auto-rotate {autoRotate ? "on" : "off"}
        </button>
        <button
          type="button"
          onClick={() => setGestureControls((value) => !value)}
          className="rounded-lg border border-cyan-200/20 px-3 py-2 text-xs text-cyan-100"
          aria-pressed={gestureControls}
        >
          Gestures {gestureControls ? "on" : "off"}
        </button>
        <button
          type="button"
          onClick={() => moveModel(-0.15, 0)}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-100"
          aria-label="Move hologram left"
        >
          ←
        </button>
        <button
          type="button"
          onClick={() => moveModel(0, 0.15)}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-100"
          aria-label="Move hologram up"
        >
          ↑
        </button>
        <button
          type="button"
          onClick={() => moveModel(0, -0.15)}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-100"
          aria-label="Move hologram down"
        >
          ↓
        </button>
        <button
          type="button"
          onClick={() => moveModel(0.15, 0)}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-100"
          aria-label="Move hologram right"
        >
          →
        </button>
        <button
          type="button"
          onClick={resetView}
          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-100"
        >
          Reset view
        </button>
        <button
          type="button"
          onClick={exportPointCloud}
          className="rounded-lg border border-cyan-200/20 px-3 py-2 text-xs text-cyan-100"
        >
          Export PLY
        </button>
      </div>
      <p className="pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 text-center text-[10px] text-slate-400">
        Drag to rotate · Shift-drag or arrows to move · scroll or two touch points to zoom · stable pinch rotates, open palm pauses, fist resumes
      </p>
    </section>
  );
}
