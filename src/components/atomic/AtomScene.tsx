import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

export interface AtomLayers {
  outerShell: boolean;
  orbits: boolean;
  aura: boolean;
  spin: boolean;
}

interface AtomSceneProps {
  protons: number;
  neutrons: number;
  electronShells: number[];
  shellColor: string;
  spinSpeed: number;
  isPlaying: boolean;
  expandNucleus: boolean;
  layers: AtomLayers;
  zoom: number;
  quantumJumpKey: number;
  onZoomChange: (zoom: number) => void;
}

interface NucleonBatch {
  mesh: THREE.InstancedMesh;
  positions: THREE.Vector3[];
}

interface ElectronOrbital {
  group: THREE.Group;
  radius: number;
  electrons: {
    node: THREE.Group;
    trail: THREE.Line;
    phase: number;
  }[];
}

interface SceneApi {
  rebuildAtom: () => void;
  setZoom: (zoom: number) => void;
  triggerWave: () => void;
}

interface SceneConfig {
  protons: number;
  neutrons: number;
  electronShells: number[];
  shellColor: string;
  spinSpeed: number;
  isPlaying: boolean;
  expandNucleus: boolean;
  layers: AtomLayers;
}

const BASE_CAMERA_DISTANCE = 13.5;
const MAX_ZOOM = 170;
const MIN_ZOOM = 50;

function themeColor(variable: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallback;
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => material.dispose());
    }
  });
}

function createNucleonBatch(
  count: number,
  color: string,
  nucleus: THREE.Group,
): NucleonBatch | null {
  if (count < 1) return null;

  const radius = Math.max(0.035, Math.min(0.105, 0.15 / Math.cbrt(count)));
  const geometry = new THREE.SphereGeometry(radius, 12, 10);
  const material = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const positions: THREE.Vector3[] = [];
  const transform = new THREE.Object3D();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let index = 0; index < count; index += 1) {
    const y = 1 - (index / Math.max(1, count - 1)) * 2;
    const circleRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = goldenAngle * index;
    const depth = 0.56 * Math.cbrt((index + 0.5) / count);
    const position = new THREE.Vector3(
      Math.cos(angle) * circleRadius * depth,
      y * depth,
      Math.sin(angle) * circleRadius * depth,
    );
    positions.push(position);
    transform.position.copy(position);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
  }

  nucleus.add(mesh);
  return { mesh, positions };
}

function createElectronOrbital(
  shellIndex: number,
  electronCount: number,
  atom: THREE.Group,
  shellColor: string,
  electronColor: string,
  showOrbits: boolean,
  showAura: boolean,
): ElectronOrbital {
  const radius = 1.15 + shellIndex * 0.48;
  const group = new THREE.Group();
  group.rotation.set(0.45 + shellIndex * 0.27, 0.25 * shellIndex, 0.62 * shellIndex);
  atom.add(group);

  const ringPoints = Array.from({ length: 100 }, (_, index) => {
    const angle = (index / 100) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
  });
  const ringGeometry = new THREE.BufferGeometry().setFromPoints(ringPoints);
  const orbitRing = new THREE.LineLoop(
    ringGeometry,
    new THREE.LineBasicMaterial({
      color: shellColor,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  orbitRing.visible = showOrbits;
  group.add(orbitRing);

  const electrons: ElectronOrbital["electrons"] = [];
  const trailSegments = 16;

  for (let index = 0; index < electronCount; index += 1) {
    const node = new THREE.Group();
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 12, 10),
      new THREE.MeshBasicMaterial({
        color: shellColor,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    );
    halo.visible = showAura;
    node.add(halo);
    node.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 16, 12),
        new THREE.MeshStandardMaterial({
          color: electronColor,
          emissive: electronColor,
          emissiveIntensity: 1.3,
          roughness: 0.2,
        }),
      ),
    );
    group.add(node);

    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array(trailSegments * 3), 3),
    );
    const trail = new THREE.Line(
      trailGeometry,
      new THREE.LineBasicMaterial({
        color: shellColor,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    trail.visible = showAura;
    group.add(trail);

    electrons.push({
      node,
      trail,
      phase: (index / Math.max(1, electronCount)) * Math.PI * 2,
    });
  }

  return { group, radius, electrons };
}

export function AtomScene({
  protons,
  neutrons,
  electronShells,
  shellColor,
  spinSpeed,
  isPlaying,
  expandNucleus,
  layers,
  zoom,
  quantumJumpKey,
  onZoomChange,
}: AtomSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneApiRef = useRef<SceneApi | null>(null);
  const zoomChangeRef = useRef(onZoomChange);
  const [sceneError, setSceneError] = useState(false);
  const configRef = useRef<SceneConfig>({
    protons,
    neutrons,
    electronShells,
    shellColor,
    spinSpeed,
    isPlaying,
    expandNucleus,
    layers,
  });

  configRef.current = {
    protons,
    neutrons,
    electronShells,
    shellColor,
    spinSpeed,
    isPlaying,
    expandNucleus,
    layers,
  };
  zoomChangeRef.current = onZoomChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0, BASE_CAMERA_DISTANCE);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch (error) {
      console.error("Could not initialize the atom visualization.", error);
      setSceneError(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.appendChild(renderer.domElement);

    scene.add(new THREE.AmbientLight(0xffffff, 1.5));
    const keyLight = new THREE.PointLight(0xffffff, 35, 40);
    keyLight.position.set(5, 7, 9);
    scene.add(keyLight);

    const root = new THREE.Group();
    scene.add(root);
    const shellGeometry = new THREE.SphereGeometry(4.45, 72, 48);
    const shellMaterial = new THREE.MeshBasicMaterial({
      color: configRef.current.shellColor,
      transparent: true,
      opacity: 0.04,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const outerShell = new THREE.Mesh(shellGeometry, shellMaterial);
    root.add(outerShell);
    const shellWireMaterial = new THREE.LineBasicMaterial({
      color: configRef.current.shellColor,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const shellWireMaterials = [shellWireMaterial];
    const shellWire = new THREE.LineSegments(
      new THREE.WireframeGeometry(shellGeometry),
      shellWireMaterial,
    );
    root.add(shellWire);

    const particlePositions = new Float32Array(180 * 3);
    for (let index = 0; index < 180; index += 1) {
      const radius = 2.3 + Math.random() * 2.1;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      particlePositions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
      particlePositions[index * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      particlePositions[index * 3 + 2] = radius * Math.cos(phi);
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const ambientParticles = new THREE.Points(
      particleGeometry,
      new THREE.PointsMaterial({
        color: configRef.current.shellColor,
        size: 0.045,
        transparent: true,
        opacity: 0.72,
        sizeAttenuation: true,
        depthWrite: false,
      }),
    );
    root.add(ambientParticles);

    const waveMaterial = new THREE.MeshBasicMaterial({
      color: configRef.current.shellColor,
      transparent: true,
      opacity: 0,
      wireframe: true,
      depthWrite: false,
    });
    const wave = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), waveMaterial);
    wave.visible = false;
    root.add(wave);

    const orbitControls = new OrbitControls(camera, renderer.domElement);
    orbitControls.enableDamping = true;
    orbitControls.dampingFactor = 0.075;
    orbitControls.enablePan = false;
    orbitControls.minDistance = 7.5;
    orbitControls.maxDistance = 27;
    orbitControls.rotateSpeed = 0.65;

    let atomGroup = new THREE.Group();
    let protonBatch: NucleonBatch | null = null;
    let neutronBatch: NucleonBatch | null = null;
    let orbitals: ElectronOrbital[] = [];
    let waveStartedAt: number | null = null;

    const rebuildAtom = () => {
      root.remove(atomGroup);
      disposeObject(atomGroup);
      atomGroup = new THREE.Group();
      const config = configRef.current;
      shellMaterial.color.set(config.shellColor);
      shellWireMaterials.forEach((material) => material.color.set(config.shellColor));
      waveMaterial.color.set(config.shellColor);
      (ambientParticles.material as THREE.PointsMaterial).color.set(config.shellColor);
      const nucleus = new THREE.Group();
      nucleus.scale.setScalar(config.expandNucleus ? 1.65 : 1);
      atomGroup.add(nucleus);

      protonBatch = createNucleonBatch(
        config.protons,
        themeColor("--color-proton", "#EC4899"),
        nucleus,
      );
      neutronBatch = createNucleonBatch(
        config.neutrons,
        themeColor("--color-neutron", "#A78BFA"),
        nucleus,
      );

      orbitals = config.electronShells
        .slice(0, 7)
        .flatMap((count, index) =>
          count > 0
            ? [
                createElectronOrbital(
            index,
            count,
            atomGroup,
            config.shellColor,
            themeColor("--color-accent", "#38BDF8"),
            config.layers.orbits,
            config.layers.aura,
                ),
              ]
            : [],
        )

      root.add(atomGroup);
      outerShell.visible = config.layers.outerShell;
      shellWire.visible = config.layers.outerShell;
      ambientParticles.visible = config.layers.aura;
    };

    const applyZoom = (zoomPercent: number) => {
      const distance = BASE_CAMERA_DISTANCE * (100 / zoomPercent);
      const direction = camera.position.clone().sub(orbitControls.target).normalize();
      camera.position
        .copy(orbitControls.target)
        .add(direction.multiplyScalar(Math.max(7.5, Math.min(27, distance))));
      orbitControls.update();
    };

    rebuildAtom();

    const handleControlsChange = () => {
      const distance = camera.position.distanceTo(orbitControls.target);
      const currentZoom = Math.max(
        MIN_ZOOM,
        Math.min(MAX_ZOOM, Math.round((BASE_CAMERA_DISTANCE / distance) * 100)),
      );
      zoomChangeRef.current(currentZoom);
    };
    orbitControls.addEventListener("change", handleControlsChange);

    sceneApiRef.current = {
      rebuildAtom,
      setZoom: applyZoom,
      triggerWave: () => {
        waveStartedAt = performance.now();
        wave.visible = true;
        wave.scale.setScalar(0.35);
      },
    };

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
    let previousFrame = performance.now();
    const transform = new THREE.Object3D();
    const animate = (now: number) => {
      const delta = Math.min((now - previousFrame) / 1000, 0.05);
      previousFrame = now;
      const config = configRef.current;

      if (config.isPlaying) {
        if (config.layers.spin) {
          atomGroup.rotation.y += delta * config.spinSpeed * 0.28;
          atomGroup.rotation.x += delta * config.spinSpeed * 0.08;
          orbitals.forEach((orbital, shellIndex) => {
            orbital.electrons.forEach((electron, electronIndex) => {
              electron.phase += delta * config.spinSpeed * (0.72 + shellIndex * 0.05);
              electron.node.position.set(
                Math.cos(electron.phase) * orbital.radius,
                Math.sin(electron.phase) * orbital.radius,
                0,
              );
              const positionAttribute = electron.trail.geometry.getAttribute(
                "position",
              ) as THREE.BufferAttribute;
              for (let segment = 0; segment < positionAttribute.count; segment += 1) {
                const trailAngle = electron.phase - segment * 0.055;
                positionAttribute.setXYZ(
                  segment,
                  Math.cos(trailAngle) * orbital.radius,
                  Math.sin(trailAngle) * orbital.radius,
                  0,
                );
              }
              positionAttribute.needsUpdate = true;
              electron.node.rotation.z = electronIndex * 0.08;
            });
          });
        }

        [protonBatch, neutronBatch].forEach((batch, batchIndex) => {
          if (!batch) return;
          batch.positions.forEach((position, index) => {
            transform.position.set(
              position.x + Math.sin(now * 0.002 + index) * 0.012,
              position.y + Math.cos(now * 0.0024 + index * 0.7) * 0.012,
              position.z + Math.sin(now * 0.0018 + index * 0.4 + batchIndex) * 0.012,
            );
            transform.updateMatrix();
            batch.mesh.setMatrixAt(index, transform.matrix);
          });
          batch.mesh.instanceMatrix.needsUpdate = true;
        });

        if (waveStartedAt !== null) {
          const progress = (now - waveStartedAt) / 900;
          if (progress >= 1) {
            wave.visible = false;
            waveStartedAt = null;
          } else {
            wave.scale.setScalar(0.35 + progress * 4.1);
            waveMaterial.opacity = (1 - progress) * 0.65;
          }
        }
      }

      orbitControls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(animate);
    };
    frameId = window.requestAnimationFrame(animate);

    const themeObserver = new MutationObserver(() => rebuildAtom());
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      orbitControls.removeEventListener("change", handleControlsChange);
      orbitControls.dispose();
      sceneApiRef.current = null;
      disposeObject(root);
      renderer.dispose();
      if (renderer.domElement.parentElement === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    sceneApiRef.current?.rebuildAtom();
  }, [protons, neutrons, electronShells, shellColor, expandNucleus, layers]);

  useEffect(() => {
    sceneApiRef.current?.setZoom(zoom);
  }, [zoom]);

  useEffect(() => {
    if (quantumJumpKey > 0) sceneApiRef.current?.triggerWave();
  }, [quantumJumpKey]);

  return (
    <div className="relative min-h-[20rem] overflow-hidden rounded-2xl border border-outline bg-app/60">
      <div
        ref={hostRef}
        role="img"
        aria-label="Interactive three-dimensional atom. Drag to rotate and use the mouse wheel to zoom."
        className="h-[20rem] w-full touch-none sm:h-[24rem]"
      />
      {sceneError && (
        <div className="absolute inset-0 flex items-center justify-center bg-surface/95 p-6 text-center">
          <div>
            <p className="font-semibold text-ink">3D view is unavailable</p>
            <p className="mt-1 text-sm text-muted">
              This browser could not start WebGL. The element table and measurements are still available.
            </p>
          </div>
        </div>
      )}
      {!sceneError && (
        <p className="pointer-events-none absolute bottom-3 left-3 rounded-lg bg-surface/80 px-2.5 py-1.5 text-xs text-muted backdrop-blur">
          Drag to rotate · scroll to zoom
        </p>
      )}
    </div>
  );
}
