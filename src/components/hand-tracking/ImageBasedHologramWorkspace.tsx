import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  MULTI_VIEW_ANGLES,
  type CapturedObjectView,
  type MultiViewAngleId,
} from "./objectScannerService";

interface ImageBasedHologramWorkspaceProps {
  objectName: string;
  views: CapturedObjectView[];
  depthMap?: Blob;
  modelFile?: Blob;
  imageRelief?: boolean;
  onClose: () => void;
}

interface PointerPosition {
  x: number;
  y: number;
}

function circularAngleDistance(first: number, second: number): number {
  const difference = Math.abs(first - second) % 360;
  return Math.min(difference, 360 - difference);
}

export function ImageBasedHologramWorkspace({
  objectName,
  views,
  depthMap,
  modelFile,
  imageRelief = false,
  onClose,
}: ImageBasedHologramWorkspaceProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rotationRef = useRef({ yaw: 0, pitch: 0 });
  const pointerRef = useRef<PointerPosition | null>(null);
  const autoRotateRef = useRef(true);
  const activeAngleRef = useRef<MultiViewAngleId | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [activeAngle, setActiveAngle] = useState<MultiViewAngleId | null>(null);
  const [viewerError, setViewerError] = useState<string | null>(null);

  autoRotateRef.current = autoRotate;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020617);
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0, 4.3);
    cameraRef.current = camera;
    scene.add(new THREE.HemisphereLight(0xdff8ff, 0x07111f, 2.4));
    const keyLight = new THREE.DirectionalLight(0xffffff, 3.2);
    keyLight.position.set(4, 5, 7);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x22d3ee, 1.8);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "low-power",
      });
    } catch (error) {
      console.error("Could not initialize the image-based hologram viewer.", error);
      setViewerError("This device could not start the 3D hologram renderer.");
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x020617, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute(
      "aria-label",
      imageRelief
        ? "Uploaded image 3D depth-relief hologram"
        : "Large image-based 360 degree object hologram",
    );
    host.appendChild(renderer.domElement);
    setViewerError(null);

    const objectMaterial = new THREE.SpriteMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const objectSprite = new THREE.Sprite(objectMaterial);
    objectSprite.position.set(0, 0.12, 0);
    objectSprite.scale.set(2.6, 2.6, 1);

    const glowMaterial = new THREE.SpriteMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowSprite = new THREE.Sprite(glowMaterial);
    glowSprite.position.set(0, 0.12, -0.08);
    glowSprite.scale.set(2.9, 2.9, 1);
    const reliefGeometry = new THREE.PlaneGeometry(1, 1, 80, 80);
    const reliefMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      alphaTest: 0.02,
    });
    const reliefMesh = new THREE.Mesh(reliefGeometry, reliefMaterial);
    reliefMesh.position.set(0, 0.12, 0);
    if (imageRelief) {
      scene.add(reliefMesh);
    } else {
      scene.add(objectSprite, glowSprite);
    }

    let modelUrl: string | null = null;
    let modelRoot: THREE.Group | null = null;
    if (modelFile) {
      reliefMesh.visible = false;
      objectSprite.visible = false;
      glowSprite.visible = false;
      modelUrl = URL.createObjectURL(modelFile);
      modelRoot = new THREE.Group();
      scene.add(modelRoot);
      const loader = new GLTFLoader();
      loader.load(
        modelUrl,
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const bounds = new THREE.Box3().setFromObject(gltf.scene);
          if (!bounds.isEmpty()) {
            const size = bounds.getSize(new THREE.Vector3());
            const center = bounds.getCenter(new THREE.Vector3());
            const maximum = Math.max(size.x, size.y, size.z);
            if (maximum > 0) {
              gltf.scene.scale.setScalar(2.8 / maximum);
              gltf.scene.position.sub(center.multiplyScalar(2.8 / maximum));
            }
          }
          gltf.scene.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.castShadow = true;
              child.receiveShadow = true;
            }
          });
          modelRoot?.add(gltf.scene);
          setViewerError(null);
        },
        undefined,
        (error) => {
          console.error("Could not load reconstructed GLB model.", error);
          setViewerError("The reconstructed GLB could not be loaded.");
        },
      );
    }

    const platformMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.34,
    });
    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(0.82, 1.04, 0.06, 48, 1, true),
      platformMaterial,
    );
    platform.position.y = -1.42;
    platform.visible = !modelFile;
    scene.add(platform);

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.75,
    });
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.02, 0.012, 8, 72),
      ringMaterial,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -1.38;
    ring.visible = !modelFile;
    scene.add(ring);

    const grid = new THREE.GridHelper(5, 28, 0x155e75, 0x0e3345);
    grid.position.y = -1.48;
    grid.visible = !modelFile;
    scene.add(grid);

    const textureByAngle = new Map<MultiViewAngleId, THREE.Texture>();
    const imageBitmaps: ImageBitmap[] = [];
    const angleById = new Map(
      MULTI_VIEW_ANGLES.map((angle) => [angle.id, angle]),
    );
    let disposed = false;
    let selectedAngle: MultiViewAngleId | null = null;
    let depthAlphaTexture: THREE.CanvasTexture | null = null;

    const applyDepthMap = async (texture: THREE.Texture) => {
      if (!depthMap) {
        setViewerError("The local AI depth map is missing; upload the image again.");
        return;
      }

      let bitmap: ImageBitmap | null = null;
      try {
        bitmap = await createImageBitmap(depthMap);
        if (disposed) return;
        const source = texture.image as CanvasImageSource & {
          width?: number;
          height?: number;
          naturalWidth?: number;
          naturalHeight?: number;
        };
        const imageWidth = source.naturalWidth || source.width || 1;
        const imageHeight = source.naturalHeight || source.height || 1;
        const aspect = imageWidth / imageHeight;
        reliefMesh.scale.set(
          aspect >= 1 ? 2.6 : 2.6 * aspect,
          aspect >= 1 ? 2.6 / aspect : 2.6,
          1,
        );

        const sampleSize = 96;
        const sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = sampleSize;
        sampleCanvas.height = sampleSize;
        const context = sampleCanvas.getContext("2d", {
          willReadFrequently: true,
        });
        if (!context) {
          throw new Error("The browser could not read the generated depth map.");
        }
        context.filter = "blur(2px)";
        context.drawImage(bitmap, 0, 0, sampleSize, sampleSize);
        const pixels = context.getImageData(0, 0, sampleSize, sampleSize).data;
        const depthValues: number[] = [];
        const borderDepths: number[] = [];
        const borderWidth = 4;
        for (let y = 0; y < sampleSize; y += 1) {
          for (let x = 0; x < sampleSize; x += 1) {
            const depth = pixels[(y * sampleSize + x) * 4] / 255;
            depthValues.push(depth);
            if (
              x < borderWidth ||
              x >= sampleSize - borderWidth ||
              y < borderWidth ||
              y >= sampleSize - borderWidth
            ) {
              borderDepths.push(depth);
            }
          }
        }
        const orderedDepthValues = [...depthValues].sort(
          (first, second) => first - second,
        );
        borderDepths.sort((first, second) => first - second);
        const backgroundDepth =
          borderDepths[Math.floor(borderDepths.length / 2)] ?? 0;
        const shallowDepth = orderedDepthValues[
          Math.floor(orderedDepthValues.length * 0.05)
        ] ?? 0;
        const deepDepth = orderedDepthValues[
          Math.floor(orderedDepthValues.length * 0.95)
        ] ?? 1;
        const foregroundIsHigher =
          deepDepth - backgroundDepth >= backgroundDepth - shallowDepth;
        const foregroundContrast = foregroundIsHigher
          ? deepDepth - backgroundDepth
          : backgroundDepth - shallowDepth;
        const separatesForeground = foregroundContrast > 0.08;
        const alphaStart = foregroundContrast * 0.18;
        const alphaEnd = foregroundContrast * 0.42;
        const alphaPixels = context.createImageData(sampleSize, sampleSize);
        for (let index = 0; index < depthValues.length; index += 1) {
          const depth = depthValues[index] ?? 0;
          const foregroundDistance = foregroundIsHigher
            ? depth - backgroundDepth
            : backgroundDepth - depth;
          const linearAlpha = separatesForeground
            ? Math.max(
                0,
                Math.min(
                  1,
                  (foregroundDistance - alphaStart) / (alphaEnd - alphaStart),
                ),
              )
            : 1;
          const alpha = Math.round(linearAlpha * linearAlpha * (3 - 2 * linearAlpha) * 255);
          const pixelIndex = index * 4;
          alphaPixels.data[pixelIndex] = alpha;
          alphaPixels.data[pixelIndex + 1] = alpha;
          alphaPixels.data[pixelIndex + 2] = alpha;
          alphaPixels.data[pixelIndex + 3] = 255;
        }
        const alphaCanvas = document.createElement("canvas");
        alphaCanvas.width = sampleSize;
        alphaCanvas.height = sampleSize;
        const alphaContext = alphaCanvas.getContext("2d");
        if (!alphaContext) {
          throw new Error("The browser could not create the hologram foreground mask.");
        }
        alphaContext.putImageData(alphaPixels, 0, 0);
        depthAlphaTexture?.dispose();
        if (modelUrl) URL.revokeObjectURL(modelUrl);
        if (modelRoot) {
          modelRoot.traverse((object) => {
            if (object instanceof THREE.Mesh) {
              object.geometry.dispose();
              const materials = Array.isArray(object.material) ? object.material : [object.material];
              materials.forEach((material) => material.dispose());
            }
          });
        }
        depthAlphaTexture = new THREE.CanvasTexture(alphaCanvas);
        reliefMaterial.alphaMap = depthAlphaTexture;
        reliefMaterial.needsUpdate = true;

        const positions = reliefGeometry.getAttribute(
          "position",
        ) as THREE.BufferAttribute;
        for (let index = 0; index < positions.count; index += 1) {
          const x = Math.max(
            0,
            Math.min(
              sampleSize - 1,
              Math.round((positions.getX(index) + 0.5) * (sampleSize - 1)),
            ),
          );
          const y = Math.max(
            0,
            Math.min(
              sampleSize - 1,
              Math.round((0.5 - positions.getY(index)) * (sampleSize - 1)),
            ),
          );
          const depth = pixels[(y * sampleSize + x) * 4] / 255;
          positions.setZ(index, (depth - 0.5) * 0.9);
        }
        positions.needsUpdate = true;
        reliefGeometry.computeVertexNormals();
        reliefGeometry.computeBoundingSphere();
        setViewerError(null);
      } catch (error) {
        console.error("Could not apply the local AI depth map to the hologram.", error);
        setViewerError("The local AI depth map could not be applied to this image.");
      } finally {
        bitmap?.close();
      }
    };

    const applyTexture = (texture: THREE.Texture) => {
      if (!imageRelief) {
        objectMaterial.map = texture;
        objectMaterial.needsUpdate = true;
        glowMaterial.map = texture;
        glowMaterial.needsUpdate = true;
        return;
      }

      reliefMaterial.map = texture;
      reliefMaterial.needsUpdate = true;
      void applyDepthMap(texture);
    };

    const selectCapturedView = () => {
      const pitchDegrees = (rotationRef.current.pitch * 180) / Math.PI;
      const preferredVerticalAngle =
        pitchDegrees > 42 ? "top" : pitchDegrees < -42 ? "bottom" : null;
      let candidate: CapturedObjectView | undefined;

      if (preferredVerticalAngle) {
        candidate = views.find(
          (view) =>
            view.angleId === preferredVerticalAngle &&
            textureByAngle.has(view.angleId),
        );
      }

      if (!candidate) {
        const yawDegrees =
          (((rotationRef.current.yaw * 180) / Math.PI) % 360 + 360) % 360;
        candidate = views
          .filter((view) => {
            const angle = angleById.get(view.angleId);
            return angle && angle.pitch === 0 && textureByAngle.has(view.angleId);
          })
          .sort((first, second) => {
            const firstYaw = angleById.get(first.angleId)?.yaw ?? 0;
            const secondYaw = angleById.get(second.angleId)?.yaw ?? 0;
            return (
              circularAngleDistance(yawDegrees, firstYaw) -
              circularAngleDistance(yawDegrees, secondYaw)
            );
          })[0];
      }

      candidate ??= views.find((view) => textureByAngle.has(view.angleId));
      if (!candidate || candidate.angleId === selectedAngle) return;

      const texture = textureByAngle.get(candidate.angleId);
      if (!texture) return;
      selectedAngle = candidate.angleId;
      activeAngleRef.current = candidate.angleId;
      setActiveAngle(candidate.angleId);
      applyTexture(texture);
    };

    views.forEach((view) => {
      void createImageBitmap(view.image)
        .then((bitmap) => {
          if (disposed) {
            bitmap.close();
            return;
          }
          imageBitmaps.push(bitmap);
          const texture = new THREE.Texture(bitmap);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = Math.min(
            renderer.capabilities.getMaxAnisotropy(),
            4,
          );
          texture.needsUpdate = true;
          textureByAngle.set(view.angleId, texture);
          selectCapturedView();
        })
        .catch((error: unknown) => {
          if (!disposed) {
            console.error(
              `Could not load the captured ${view.angleId} hologram view.`,
              error,
            );
          }
        });
    });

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
      const elapsedSeconds = previousFrameAt
        ? Math.min((now - previousFrameAt) / 1000, 0.1)
        : 0;
      if (autoRotateRef.current) {
        rotationRef.current.yaw += elapsedSeconds * 0.28;
        if (imageRelief) {
          rotationRef.current.pitch = Math.sin(now * 0.0005) * 0.18;
        }
      }
      previousFrameAt = now;
      selectCapturedView();
      if (imageRelief) {
        reliefMesh.rotation.y = Math.sin(rotationRef.current.yaw) * 0.72;
        reliefMesh.rotation.x = Math.sin(rotationRef.current.pitch) * 0.45;
      }
      if (modelRoot) {
        modelRoot.rotation.y = rotationRef.current.yaw;
        modelRoot.rotation.x = rotationRef.current.pitch;
      }
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    frameId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      cameraRef.current = null;
      textureByAngle.forEach((texture) => texture.dispose());
      imageBitmaps.forEach((bitmap) => bitmap.close());
      objectMaterial.dispose();
      glowMaterial.dispose();
      depthAlphaTexture?.dispose();
      reliefGeometry.dispose();
      reliefMaterial.dispose();
      platform.geometry.dispose();
      platformMaterial.dispose();
      ring.geometry.dispose();
      ringMaterial.dispose();
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) {
        grid.material.forEach((material) => material.dispose());
      } else {
        grid.material.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [depthMap, imageRelief, modelFile, views]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerRef.current = { x: event.clientX, y: event.clientY };
    setAutoRotate(false);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const previous = pointerRef.current;
    if (!previous) return;
    rotationRef.current.yaw += (event.clientX - previous.x) * 0.009;
    rotationRef.current.pitch = Math.max(
      -1.1,
      Math.min(1.1, rotationRef.current.pitch + (event.clientY - previous.y) * 0.006),
    );
    pointerRef.current = { x: event.clientX, y: event.clientY };
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    pointerRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const camera = cameraRef.current;
    if (!camera) return;
    camera.position.z = Math.max(
      2.8,
      Math.min(8, camera.position.z + Math.sign(event.deltaY) * 0.3),
    );
  };

  const showNextView = () => {
    if (views.length < 2) return;
    const currentIndex = views.findIndex(
      (view) => view.angleId === activeAngleRef.current,
    );
    const nextView = views[(currentIndex + 1 + views.length) % views.length];
    if (!nextView) return;
    const angle = MULTI_VIEW_ANGLES.find(
      (item) => item.id === nextView.angleId,
    );
    if (!angle) return;
    rotationRef.current.yaw = (angle.yaw * Math.PI) / 180;
    rotationRef.current.pitch = (angle.pitch * Math.PI) / 180;
  };

  const activeAngleLabel =
    MULTI_VIEW_ANGLES.find((angle) => angle.id === activeAngle)?.label ??
    "Loading captured view";

  const resetCamera = () => {
    rotationRef.current = { yaw: 0, pitch: 0 };
    const camera = cameraRef.current;
    if (camera) camera.position.set(0, 0, modelFile ? 4.3 : 4.3);
  };

  const downloadModel = () => {
    if (!modelFile) return;
    const url = URL.createObjectURL(modelFile);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${objectName.replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "") || "reconstructed-object"}.glb`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section
      className="fixed inset-0 z-[10000] bg-slate-950 text-white"
    aria-label={imageRelief ? "Uploaded image 3D hologram workspace" : "Large image-based 360 degree hologram workspace"}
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
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(8,145,178,0.2),transparent_58%)]" />
      <header className="absolute left-4 right-4 top-4 flex items-start justify-between gap-4">
        <div className="max-w-xl rounded-xl border border-cyan-300/20 bg-slate-950/85 p-4 backdrop-blur">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-200">
            {modelFile ? "Textured 3D reconstruction" : imageRelief ? "AI depth-estimated 3D hologram" : "360 degree image hologram"}
          </p>
          <h2 className="mt-1 text-lg font-semibold">{objectName}</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            {modelFile
              ? "A genuine textured depth-shell GLB with front, side and estimated backside geometry. Hidden surfaces are reconstructed from one photograph."
              : imageRelief
              ? "Local AI estimated depth from your photo and applied it to a 3D mesh. Drag to tilt it; unseen sides cannot be recovered from one photo."
              : `View ${activeAngleLabel} · ${views.length} saved camera angles. Drag to rotate through the captured images; this photo-based display does not invent hidden geometry.`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="pointer-events-auto rounded-lg border border-white/15 bg-slate-950/85 px-3 py-2 text-sm text-slate-100 hover:bg-white/10"
          aria-label="Close 360 degree image hologram"
        >
          Close
        </button>
      </header>
      {viewerError && (
        <p
          role="alert"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 rounded-lg border border-rose-300/25 bg-slate-950/90 px-4 py-3 text-sm text-rose-100"
        >
          {viewerError}
        </p>
      )}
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
          onClick={resetCamera}
          className="rounded-lg border border-cyan-200/20 px-3 py-2 text-xs text-cyan-100"
        >
          Reset camera
        </button>
        {modelFile && (
          <button
            type="button"
            onClick={downloadModel}
            className="rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-3 py-2 text-xs font-semibold text-emerald-100"
          >
            Download GLB
          </button>
        )}
        {!imageRelief && (
          <button
            type="button"
            onClick={showNextView}
            className="rounded-lg border border-cyan-200/20 px-3 py-2 text-xs text-cyan-100"
          >
            Next captured view
          </button>
        )}
      </div>
      <p className="pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 text-center text-[10px] text-slate-400">
        {modelFile
          ? "Drag to rotate the textured model · pinch or scroll to zoom · download exports the actual GLB"
          : imageRelief
          ? "Drag to tilt the AI depth mesh · scroll to zoom · auto-rotate shows its shape"
          : "Drag to rotate through real angles · scroll to zoom · auto-rotate cycles captured views"}
      </p>
    </section>
  );
}
