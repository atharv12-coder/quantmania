import { useEffect, useRef } from "react";
import * as THREE from "three";
import type {
  CapturedObjectView,
  MultiViewReconstruction,
} from "./objectScannerService";

interface MultiViewHologramPreviewProps {
  reconstruction: MultiViewReconstruction | null;
  capturedViews: CapturedObjectView[];
  previewImageUrl: string | null;
  status: "idle" | "building" | "ready" | "error";
  onOpen: () => void;
}

export function MultiViewHologramPreview({
  reconstruction,
  capturedViews,
  previewImageUrl,
  status,
  onOpen,
}: MultiViewHologramPreviewProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const canOpenImageHologram = capturedViews.length >= 2;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !reconstruction) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 30);
    camera.position.set(0, 0, 3.2);
    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: false,
      powerPreference: "low-power",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x020617, 0);
    mount.replaceChildren(renderer.domElement);

    const coordinates = new Float32Array(reconstruction.pointCloud.length * 3);
    const colors = new Float32Array(reconstruction.pointCloud.length * 3);
    reconstruction.pointCloud.forEach((point, index) => {
      coordinates.set(point.position, index * 3);
      colors.set(point.color.map((channel) => channel / 255), index * 3);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(coordinates, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();

    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        size: 0.035,
        vertexColors: true,
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const model = new THREE.Group();
    model.add(points);
    const bounds = geometry.boundingSphere;
    if (bounds && bounds.radius > 0) {
      model.scale.setScalar(Math.min(1, 0.9 / bounds.radius));
      model.position.sub(bounds.center.multiplyScalar(model.scale.x));
    }
    scene.add(model);

    let frameId = 0;
    const resize = () => {
      const width = Math.max(1, mount.clientWidth);
      const height = Math.max(1, mount.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);
    resize();

    const render = () => {
      model.rotation.y += 0.004;
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(render);
    };
    render();

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      geometry.dispose();
      points.material.dispose();
      renderer.dispose();
      mount.replaceChildren();
    };
  }, [reconstruction]);

  const statusLabel = reconstruction
    ? `${reconstruction.pointCount} point sparse reconstruction`
    : canOpenImageHologram
      ? `${capturedViews.length} captured views · 360 photo hologram`
    : status === "building"
      ? "Matching captured views…"
      : status === "error"
        ? "Reconstruction unavailable"
        : "Waiting for reconstruction";

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={
        reconstruction
          ? `Open ${reconstruction.objectName} reconstructed hologram`
          : canOpenImageHologram
            ? `Open image-based 360 degree hologram with ${capturedViews.length} captured views`
            : statusLabel
      }
      title={
        reconstruction
          ? "Open reconstructed hologram workspace"
          : canOpenImageHologram
            ? "Open large image-based 360 degree hologram"
            : statusLabel
      }
      disabled={!reconstruction && !canOpenImageHologram}
      className="relative h-[4.5rem] w-[4.5rem] shrink-0 overflow-hidden rounded-lg border border-cyan-200/30 bg-slate-950/80 text-left disabled:cursor-default"
    >
      {reconstruction ? (
        <div ref={mountRef} className="absolute inset-0" aria-hidden="true" />
      ) : canOpenImageHologram && previewImageUrl ? (
        <img
          src={previewImageUrl}
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-80"
          aria-hidden="true"
        />
      ) : (
        <span className="absolute inset-0 grid place-items-center px-1 text-center text-[8px] leading-tight text-slate-400">
          {statusLabel}
        </span>
      )}
      {(reconstruction || canOpenImageHologram) && (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-slate-950/85 px-1 py-0.5 text-center text-[7px] font-semibold text-cyan-100">
          {reconstruction ? "SPARSE 3D · OPEN" : "360 PHOTO · OPEN"}
        </span>
      )}
    </button>
  );
}
