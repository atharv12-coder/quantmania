import * as THREE from "three";
import { useEffect, useRef } from "react";

export interface LockedScanTarget {
  id: number;
  label: string;
  normalizedBbox: [number, number, number, number];
  frameWidth: number;
  frameHeight: number;
  confidence: number;
  material: string;
  shape: string;
  phase: string;
  updatedAt: number;
}

export interface HologramPosition {
  x: number;
  y: number;
}

interface ScannedObjectOverlayProps {
  target: LockedScanTarget | null;
  sliceRevision: number;
  hologramPosition: HologramPosition | null;
  zoom: number;
  rotation: number;
}

interface ScanSceneApi {
  updateTarget: (target: LockedScanTarget | null) => void;
  updateControls: (
    position: HologramPosition | null,
    zoom: number,
    rotation: number,
  ) => void;
  sliceLockedMesh: () => void;
}

const SCAN_VERTEX_SHADER = `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SCAN_FRAGMENT_SHADER = `
  uniform float uTime;
  varying vec2 vUv;

  float randomCell(vec2 cell) {
    return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  }

  void main() {
    vec2 grid = vec2(24.0, 20.0);
    vec2 cell = floor(vUv * grid);
    float cellPosition = (cell.x + 0.5) / grid.x;
    float sweep = fract(uTime * 0.22);
    float scanned = step(cellPosition, sweep);
    float block = step(0.28, randomCell(cell));
    float scanHead = 1.0 - smoothstep(0.0, 0.075, abs(cellPosition - sweep));
    float gridEdge = step(0.93, max(fract(vUv.x * grid.x), fract(vUv.y * grid.y)));
    float alpha = scanned * block * 0.12 + scanHead * 0.72 + gridEdge * 0.09;
    vec3 green = mix(vec3(0.08, 0.46, 0.12), vec3(0.58, 1.0, 0.28), scanHead);
    gl_FragColor = vec4(green, clamp(alpha, 0.0, 0.78));
  }
`;

function getTargetBounds(
  target: LockedScanTarget,
  width: number,
  height: number,
): { centerX: number; centerY: number; width: number; height: number } {
  const scale = Math.max(
    width / target.frameWidth,
    height / target.frameHeight,
  );
  const displayedWidth = target.frameWidth * scale;
  const displayedHeight = target.frameHeight * scale;
  const offsetX = (width - displayedWidth) / 2;
  const offsetY = (height - displayedHeight) / 2;
  const [x, y, boxWidth, boxHeight] = target.normalizedBbox;
  const mirroredLeft = 1 - (x + boxWidth);

  return {
    centerX:
      offsetX + (mirroredLeft + boxWidth / 2) * target.frameWidth * scale,
    centerY: offsetY + (y + boxHeight / 2) * target.frameHeight * scale,
    width: Math.max(36, boxWidth * target.frameWidth * scale),
    height: Math.max(36, boxHeight * target.frameHeight * scale),
  };
}

export function ScannedObjectOverlay({
  target,
  sliceRevision,
  hologramPosition,
  zoom,
  rotation,
}: ScannedObjectOverlayProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneApiRef = useRef<ScanSceneApi | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(0, 1, 0, 1, 0.1, 2000);
    camera.position.z = 1000;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch (error) {
      console.error("Could not initialize the object scan overlay.", error);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    const lock = new THREE.Group();
    scene.add(lock);

    const proxyRoot = new THREE.Group();
    lock.add(proxyRoot);
    let proxyMesh: THREE.Mesh | null = null;
    let proxyEdgesMesh: THREE.LineSegments | null = null;
    let proxyShape: string | null = null;

    const proxyGeometry = new THREE.BoxGeometry(1, 1, 1);
    const proxyEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(proxyGeometry),
      new THREE.LineBasicMaterial({
        color: 0x8cff70,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
      }),
    );
    proxyEdges.renderOrder = 3;
    lock.add(proxyEdges);

    const scanMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: SCAN_VERTEX_SHADER,
      fragmentShader: SCAN_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const scanPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      scanMaterial,
    );
    scanPlane.renderOrder = 2;
    lock.add(scanPlane);

    const halfMaterial = new THREE.MeshBasicMaterial({
      color: 0x42e86f,
      transparent: true,
      opacity: 0.34,
      wireframe: true,
      depthTest: false,
    });
    const halfGeometry = new THREE.BoxGeometry(0.5, 1, 1);
    const leftHalf = new THREE.Mesh(halfGeometry, halfMaterial);
    const rightHalf = new THREE.Mesh(halfGeometry, halfMaterial);
    leftHalf.visible = false;
    rightHalf.visible = false;
    leftHalf.renderOrder = 4;
    rightHalf.renderOrder = 4;
    lock.add(leftHalf, rightHalf);

    const interior = new THREE.Group();
    interior.visible = false;
    interior.renderOrder = 5;
    const interiorMaterial = new THREE.MeshBasicMaterial({
      color: 0xcaff8a,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
    });
    const particleGeometry = new THREE.SphereGeometry(0.045, 10, 8);
    [-0.28, -0.1, 0.1, 0.28].forEach((x, index) => {
      const particle = new THREE.Mesh(particleGeometry, interiorMaterial);
      particle.position.set(x, index % 2 === 0 ? 0.08 : -0.08, 0.54);
      interior.add(particle);
    });
    const crossSection = new THREE.Mesh(
      new THREE.CircleGeometry(0.32, 32),
      new THREE.MeshBasicMaterial({
        color: 0x7dff91,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    );
    crossSection.rotation.y = Math.PI / 2;
    crossSection.position.z = 0.53;
    interior.add(crossSection);
    lock.add(interior);

    let width = 1;
    let height = 1;
    let currentTarget: LockedScanTarget | null = null;
    let boxWidth = 1;
    let boxHeight = 1;
    let sliceStartedAt: number | null = null;
    let sliced = false;
    let hologramPositionValue: HologramPosition | null = null;
    let hologramZoom = 1;
    let manualRotation = 0;
    let previousFrameAt = 0;
    let autoRotation = 0;

    const updateProxyShape = (shape: string) => {
      if (proxyShape === shape) return;
      proxyShape = shape;
      if (proxyMesh) {
        proxyRoot.remove(proxyMesh);
        proxyMesh.geometry.dispose();
        const material = proxyMesh.material;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material.dispose();
        proxyMesh = null;
      }
      if (proxyEdgesMesh) {
        proxyRoot.remove(proxyEdgesMesh);
        proxyEdgesMesh.geometry.dispose();
        const material = proxyEdgesMesh.material;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material.dispose();
        proxyEdgesMesh = null;
      }

      let geometry: THREE.BufferGeometry;
      switch (shape) {
        case "box-shaped":
          geometry = new THREE.BoxGeometry(0.78, 0.8, 0.72);
          break;
        case "cylindrical":
          geometry = new THREE.CylinderGeometry(0.34, 0.34, 0.84, 20);
          break;
        case "spherical":
          geometry = new THREE.SphereGeometry(0.4, 20, 16);
          break;
        case "flat or rectangular":
          geometry = new THREE.BoxGeometry(0.82, 0.84, 0.22);
          break;
        case "irregular":
          geometry = new THREE.IcosahedronGeometry(0.4, 1);
          break;
        default:
          proxyRoot.visible = false;
          return;
      }

      const surface = new THREE.Mesh(
        geometry,
        new THREE.MeshBasicMaterial({
          color: 0x53ff90,
          transparent: true,
          opacity: 0.1,
          depthTest: false,
          side: THREE.DoubleSide,
        }),
      );
      surface.renderOrder = 4;
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({
          color: 0xb5ff91,
          transparent: true,
          opacity: 0.9,
          depthTest: false,
        }),
      );
      edges.renderOrder = 5;
      proxyRoot.add(surface, edges);
      proxyMesh = surface;
      proxyEdgesMesh = edges;
      proxyRoot.visible = true;
    };

    const updateProxyPosition = () => {
      if (!currentTarget) return;
      const bounds = getTargetBounds(currentTarget, width, height);
      const x = hologramPositionValue
        ? hologramPositionValue.x * width
        : bounds.centerX;
      const y = hologramPositionValue
        ? hologramPositionValue.y * height
        : bounds.centerY;
      const depth = Math.max(18, Math.min(boxWidth, boxHeight) * 0.38);
      proxyRoot.position.set(x - bounds.centerX, y - bounds.centerY, depth / 2 + 3);
      proxyRoot.scale.set(
        boxWidth * hologramZoom,
        boxHeight * hologramZoom,
        depth * hologramZoom,
      );
      proxyRoot.rotation.y = autoRotation + manualRotation;
    };

    const updateTarget = (nextTarget: LockedScanTarget | null) => {
      const targetChanged = currentTarget?.id !== nextTarget?.id;
      currentTarget = nextTarget;
      lock.visible = Boolean(nextTarget);
      if (!nextTarget) return;

      const bounds = getTargetBounds(nextTarget, width, height);
      boxWidth = bounds.width * 0.86;
      boxHeight = bounds.height * 0.86;
      const depth = Math.max(18, Math.min(boxWidth, boxHeight) * 0.38);
      lock.position.set(bounds.centerX, bounds.centerY, 0);
      lock.scale.set(1, 1, 1);
      lock.rotation.set(-0.04, -0.12, 0);
      proxyEdges.scale.set(boxWidth, boxHeight, depth);
      updateProxyShape(nextTarget.shape);
      scanPlane.scale.set(boxWidth * 0.92, boxHeight * 0.92, 1);
      scanPlane.position.set(0, 0, depth / 2 + 1);
      updateProxyPosition();
      leftHalf.scale.set(boxWidth, boxHeight, depth);
      rightHalf.scale.set(boxWidth, boxHeight, depth);
      leftHalf.position.set(-boxWidth * 0.25, 0, 0);
      rightHalf.position.set(boxWidth * 0.25, 0, 0);
      interior.scale.set(
        Math.min(boxWidth, boxHeight) * 0.72,
        Math.min(boxWidth, boxHeight) * 0.72,
        Math.max(12, depth * 0.55),
      );
      interior.position.set(0, 0, depth / 2 + 2);
      if (targetChanged) {
        sliced = false;
        sliceStartedAt = null;
        leftHalf.visible = false;
        rightHalf.visible = false;
        interior.visible = false;
      }
    };

    const updateControls = (
      position: HologramPosition | null,
      nextZoom: number,
      nextRotation: number,
    ) => {
      hologramPositionValue = position;
      hologramZoom = Math.max(0.7, Math.min(1.6, nextZoom));
      manualRotation = (nextRotation * Math.PI) / 180;
      updateProxyPosition();
    };

    const resize = () => {
      const bounds = host.getBoundingClientRect();
      if (bounds.width < 1 || bounds.height < 1) return;
      width = bounds.width;
      height = bounds.height;
      camera.left = 0;
      camera.right = width;
      camera.top = 0;
      camera.bottom = height;
      camera.position.set(width / 2, height / 2, 1000);
      camera.lookAt(width / 2, height / 2, 0);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      if (currentTarget) updateTarget(currentTarget);
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    sceneApiRef.current = {
      updateTarget,
      updateControls,
      sliceLockedMesh: () => {
        if (!currentTarget) return;
        sliced = true;
        sliceStartedAt = performance.now();
        leftHalf.visible = true;
        rightHalf.visible = true;
        interior.visible = true;
      },
    };
    updateTarget(target);

    let frameId = 0;
    const animate = (now: number) => {
      const deltaSeconds = previousFrameAt
        ? Math.min((now - previousFrameAt) / 1000, 0.1)
        : 0;
      previousFrameAt = now;
      autoRotation += deltaSeconds * 0.55;
      scanMaterial.uniforms.uTime.value = now / 1000;
      proxyRoot.rotation.y = autoRotation + manualRotation;
      if (sliced && sliceStartedAt !== null) {
        const progress = Math.min(1, (now - sliceStartedAt) / 700);
        const eased = 1 - (1 - progress) ** 3;
        const separation = boxWidth * 0.28 * eased;
        leftHalf.position.x = -boxWidth * 0.25 - separation;
        rightHalf.position.x = boxWidth * 0.25 + separation;
      }
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    frameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      sceneApiRef.current = null;
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      proxyGeometry.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    sceneApiRef.current?.updateTarget(target);
  }, [target]);

  useEffect(() => {
    sceneApiRef.current?.updateControls(hologramPosition, zoom, rotation);
  }, [hologramPosition, zoom, rotation]);

  useEffect(() => {
    if (sliceRevision > 0) sceneApiRef.current?.sliceLockedMesh();
  }, [sliceRevision]);

  return (
    <div
      ref={hostRef}
      className="pointer-events-none absolute inset-0 z-[4]"
      aria-hidden="true"
    />
  );
}
