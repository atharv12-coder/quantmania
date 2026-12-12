import * as THREE from "three";
import { useEffect, useRef } from "react";

export type BackgroundMode = "ar" | "xray" | "dark";

export interface LabTelemetry {
  element?: string;
  symbol?: string;
  mass_number?: number;
  mass_u?: number;
  matter_label?: string;
  orbital_shell?: number;
  energy_ev?: number;
  reaction_telemetry?: string;
  electron_injected_at?: number;
  protons?: number;
  neutrons?: number;
  electrons?: number;
  electron_shells?: number[];
  charge_e?: number;
  zoom_level?: number;
  temperature_k?: number;
  thermal_state?: string;
  projectile?: string;
  speed_fraction_c?: number;
  velocity_km_s?: number;
  kinetic_energy_mev?: number;
  scattering_angle_degrees?: number;
  travelled_distance_fm?: number;
  impact_result?: string;
  locked?: boolean;
  pair_symbols?: string[];
  pair_charges?: number[];
  fission_products?: { symbol: string; mass_number: number }[];
  projectile_fired_at?: number;
  status?: string[];
}

export interface SceneHandInteraction {
  position: { x: number; y: number } | null;
  grabbed: boolean;
  rotationX: number;
  rotationY: number;
  stress: number;
  tension: {
    from: { x: number; y: number };
    to: { x: number; y: number };
  } | null;
}

interface QuantumSceneProps {
  telemetry: LabTelemetry | null;
  backgroundMode: BackgroundMode;
  playbackRate: number;
  expandNucleus: boolean;
  quantumJump: number;
  overlay?: boolean;
  handInteraction?: SceneHandInteraction;
  onZoomChange: (direction: 1 | -1) => void;
}

const SHELL_COLORS = [0x22d3ee, 0xa855f7, 0xfacc15, 0x34d399];
const SHELL_CAPACITIES = [2, 8, 18, 32, 32, 18, 8];
const ATOMIC_NUMBERS: Record<string, number> = {
  H: 1,
  Li: 3,
  C: 6,
  O: 8,
  Na: 11,
  Si: 14,
  Cl: 17,
  Fe: 26,
  Cu: 29,
  Au: 79,
  U: 92,
};
const AXES = [
  { direction: new THREE.Vector3(1, 0, 0), color: 0xff627d },
  { direction: new THREE.Vector3(0, 1, 0), color: 0x71f0a2 },
  { direction: new THREE.Vector3(0, 0, 1), color: 0x51dcff },
];

function getShells(telemetry: LabTelemetry): number[] {
  if (telemetry.electron_shells?.length) return telemetry.electron_shells;
  let remaining = Math.max(0, telemetry.electrons ?? 1);
  return SHELL_CAPACITIES.map((capacity) => {
    const count = Math.min(capacity, remaining);
    remaining -= count;
    return count;
  });
}

function clearGroup(group: THREE.Group): void {
  for (const child of [...group.children]) {
    group.remove(child);
    child.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        materials.forEach((material) => material.dispose());
      } else if (object instanceof THREE.Sprite) {
        object.material.map?.dispose();
        object.material.dispose();
      }
    });
  }
}

function addAxis(scene: THREE.Group, direction: THREE.Vector3, color: number) {
  const points = [
    direction.clone().multiplyScalar(-2.2),
    direction.clone().multiplyScalar(2.2),
  ];
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const line = new THREE.Line(
    geometry,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6 }),
  );
  scene.add(line);
}

function addPairAtoms(
  root: THREE.Group,
  symbols: string[],
  charges: number[],
  shellColor: number,
) {
  symbols.forEach((symbol, index) => {
    const atom = new THREE.Group();
    const offset = (index - (symbols.length - 1) / 2) * 1.15;
    atom.position.x = offset;
    const atomicNumber = ATOMIC_NUMBERS[symbol] ?? 1;
    const charge = charges[index] ?? 0;
    const nucleus = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 18, 14),
      new THREE.MeshStandardMaterial({
        color: 0xec4899,
        emissive: 0x9d174d,
        emissiveIntensity: 1,
      }),
    );
    atom.add(nucleus);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.48, 0.008, 4, 64),
      new THREE.MeshBasicMaterial({
        color: shellColor,
        transparent: true,
        opacity: 0.5,
      }),
    );
    ring.rotation.x = index * 0.45;
    atom.add(ring);
    const electronCount = Math.max(0, atomicNumber - charge);
    for (let electronIndex = 0; electronIndex < Math.min(electronCount, 4); electronIndex += 1) {
      const angle = (Math.PI * 2 * electronIndex) / Math.min(electronCount, 4);
      const electron = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 10, 8),
        new THREE.MeshStandardMaterial({
          color: 0x67e8f9,
          emissive: 0x22d3ee,
          emissiveIntensity: 1.8,
        }),
      );
      electron.position.set(Math.cos(angle) * 0.48, Math.sin(angle) * 0.48, 0);
      atom.add(electron);
    }
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeLabelTexture(`${symbol}${charge ? `${charge > 0 ? "+" : "−"}${Math.abs(charge)}` : ""}`),
        transparent: true,
        depthTest: false,
      }),
    );
    label.position.y = -0.75;
    label.scale.set(0.75, 0.22, 1);
    atom.add(label);
    root.add(atom);
  });
}

function addAtom(
  root: THREE.Group,
  telemetry: LabTelemetry,
  expandNucleus: boolean,
) {
  clearGroup(root);
  const protons = Math.max(1, telemetry.protons ?? 1);
  const neutrons = Math.max(0, telemetry.neutrons ?? 0);
  const electrons = Math.max(0, telemetry.electrons ?? protons);
  const zoomLevel = telemetry.zoom_level ?? 1;
  const deepZoom = zoomLevel >= 3;
  const shellColor = SHELL_COLORS[(protons + zoomLevel) % SHELL_COLORS.length];
  const isFissioned = (telemetry.fission_products?.length ?? 0) > 0;
  root.userData.fissioned = isFissioned;

  for (const axis of AXES) addAxis(root, axis.direction, axis.color);

  const outerShell = new THREE.Mesh(
    new THREE.SphereGeometry(
      (telemetry.pair_symbols?.length ?? 0) > 1 ? 2.35 : 1.95,
      48,
      32,
    ),
    new THREE.MeshBasicMaterial({
      color: isFissioned ? 0xfacc15 : shellColor,
      transparent: true,
      opacity: isFissioned ? 0.18 : 0.075,
      wireframe: true,
    }),
  );
  root.add(outerShell);

  if (!isFissioned && (telemetry.pair_symbols?.length ?? 0) > 1 && !deepZoom) {
    addPairAtoms(
      root,
      telemetry.pair_symbols ?? [],
      telemetry.pair_charges ?? [],
      shellColor,
    );
  } else if (!isFissioned && deepZoom) {
    const quarkLabels =
      telemetry.projectile === "neutron" ? ["u", "d", "d"] : ["u", "u", "d"];
    const quarks = quarkLabels.map((label, index) => ({
      label,
      color: label === "u" ? 0x38bdf8 : 0xec4899,
      position: [
        new THREE.Vector3(-0.45, -0.22, 0),
        new THREE.Vector3(0.45, -0.22, 0),
        new THREE.Vector3(0, 0.48, 0),
      ][index],
    }));
    const quarkMeshes: THREE.Mesh[] = [];
    for (const quark of quarks) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 20, 16),
        new THREE.MeshStandardMaterial({
          color: quark.color,
          emissive: quark.color,
          emissiveIntensity: 1.6,
        }),
      );
      mesh.position.copy(quark.position);
      mesh.userData.quarkOffset = quark.position.clone();
      root.add(mesh);
      quarkMeshes.push(mesh);
    }
    const springMaterial = new THREE.LineBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.8,
    });
    for (let index = 0; index < quarkMeshes.length; index += 1) {
      const next = quarkMeshes[(index + 1) % quarkMeshes.length];
      const points = [
        quarkMeshes[index].position.clone(),
        new THREE.Vector3(0, 0, 0.18),
        next.position.clone(),
      ];
      const spring = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        springMaterial.clone(),
      );
      spring.userData.gluonSpring = index;
      spring.userData.springStart = quarkMeshes[index].position.clone();
      spring.userData.springEnd = next.position.clone();
      root.add(spring);
    }
    const nucleusLabel = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: makeLabelTexture(`${quarkLabels.join(" ")}  ·  0.84 fm`),
        transparent: true,
        depthTest: false,
      }),
    );
    nucleusLabel.position.set(0, -0.95, 0);
    nucleusLabel.scale.set(2.15, 0.42, 1);
    root.add(nucleusLabel);
  } else if (!isFissioned) {
    const particleCount = Math.min(20, Math.max(4, protons + neutrons));
    const particleGeometry = new THREE.SphereGeometry(
      expandNucleus ? 0.17 : 0.12,
      16,
      12,
    );
    for (let index = 0; index < particleCount; index += 1) {
      const proton = index < Math.round((protons / (protons + neutrons || 1)) * particleCount);
      const angle = index * 2.399963;
      const radius = 0.1 + 0.11 * Math.sqrt(index);
      const mesh = new THREE.Mesh(
        particleGeometry,
        new THREE.MeshStandardMaterial({
          color: proton ? 0xec4899 : 0xa78bfa,
          emissive: proton ? 0x9d174d : 0x6d28d9,
          emissiveIntensity: 0.8,
          roughness: 0.35,
        }),
      );
      mesh.position.set(
        Math.cos(angle) * radius,
        Math.sin(angle) * radius,
        (index % 3 - 1) * 0.13,
      );
      root.add(mesh);
    }

    const shells = getShells({ ...telemetry, electrons });
    let shellIndex = 0;
    for (const count of shells) {
      if (count <= 0) continue;
      const orbit = new THREE.Group();
      orbit.rotation.set(shellIndex * 0.48, shellIndex * 0.32, shellIndex * 0.21);
      const orbitRadius = 0.72 + shellIndex * 0.3;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(orbitRadius, 0.008, 4, 96),
        new THREE.MeshBasicMaterial({
          color: shellColor,
          transparent: true,
          opacity: 0.42,
        }),
      );
      orbit.add(ring);
      const visibleElectrons = Math.min(count, 8);
      for (let index = 0; index < visibleElectrons; index += 1) {
        const electron = new THREE.Mesh(
          new THREE.SphereGeometry(0.055, 12, 10),
          new THREE.MeshStandardMaterial({
            color: 0x67e8f9,
            emissive: 0x22d3ee,
            emissiveIntensity: 2,
          }),
        );
        const angle = (Math.PI * 2 * index) / visibleElectrons;
        electron.position.set(
          Math.cos(angle) * orbitRadius,
          Math.sin(angle) * orbitRadius,
          0,
        );
        electron.userData.orbitAngle = angle;
        electron.userData.orbitRadius = orbitRadius;
        electron.userData.orbitSpeed = 1.3 / (shellIndex + 1);
        orbit.add(electron);
      }
      root.add(orbit);
      shellIndex += 1;
    }
  }

  for (const [index, product] of (telemetry.fission_products ?? []).entries()) {
    const fragment = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 24, 20),
      new THREE.MeshStandardMaterial({
        color: index % 2 === 0 ? 0xf59e0b : 0x60a5fa,
        emissive: index % 2 === 0 ? 0xb45309 : 0x1d4ed8,
        emissiveIntensity: 1.2,
      }),
    );
    fragment.position.set(index === 0 ? -0.9 : 0.9, 0.1, 0);
    fragment.userData.fissionFragmentIndex = index;
    fragment.userData.startedAt = performance.now();
    fragment.userData.fragmentLabel = `${product.symbol}-${product.mass_number}`;
    root.add(fragment);
  }
  if ((telemetry.fission_products?.length ?? 0) > 0) {
    for (let index = 0; index < 3; index += 1) {
      const neutron = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 12, 10),
        new THREE.MeshStandardMaterial({
          color: 0x93c5fd,
          emissive: 0x2563eb,
          emissiveIntensity: 1.6,
        }),
      );
      neutron.userData.fissionNeutronIndex = index;
      root.add(neutron);
    }
    const shockwave = new THREE.Mesh(
      new THREE.TorusGeometry(1.35, 0.025, 6, 96),
      new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: 0.55,
      }),
    );
    shockwave.userData.gammaShockwave = true;
    root.add(shockwave);
  }

  if (telemetry.projectile_fired_at) {
    const projectile = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 14, 12),
      new THREE.MeshStandardMaterial({
        color: 0xfef08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 2.2,
      }),
    );
    projectile.userData.acceleratorProjectile = true;
    projectile.userData.startedAt = performance.now();
    root.add(projectile);

    const trail = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-2.3, 0, 0.2),
        new THREE.Vector3(-2.3, 0, 0.2),
      ]),
      new THREE.LineBasicMaterial({
        color: 0xfde68a,
        transparent: true,
        opacity: 0.8,
      }),
    );
    trail.userData.acceleratorTrail = true;
    trail.userData.startedAt = projectile.userData.startedAt;
    root.add(trail);
  }

  if (telemetry.electron_injected_at) {
    const electron = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 16, 12),
      new THREE.MeshStandardMaterial({
        color: 0x67e8f9,
        emissive: 0x22d3ee,
        emissiveIntensity: 2.8,
      }),
    );
    electron.userData.injectedElectron = true;
    electron.userData.startedAt = performance.now();
    root.add(electron);
    const trail = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-2.4, 0, 0.3),
        new THREE.Vector3(-2.4, 0, 0.3),
      ]),
      new THREE.LineBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.9,
      }),
    );
    trail.userData.injectionTrail = true;
    trail.userData.startedAt = electron.userData.startedAt;
    root.add(trail);
  }
}

function makeLabelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "rgba(2, 6, 23, 0.78)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = "bold 30px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#e0f2fe";
    context.fillText(text, canvas.width / 2, canvas.height / 2);
  }
  return new THREE.CanvasTexture(canvas);
}

export function QuantumScene({
  telemetry,
  backgroundMode,
  playbackRate,
  expandNucleus,
  quantumJump,
  overlay = false,
  handInteraction,
  onZoomChange,
}: QuantumSceneProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const playbackRateRef = useRef(playbackRate);
  const onZoomChangeRef = useRef(onZoomChange);
  const handInteractionRef = useRef(handInteraction);
  const jumpUntilRef = useRef(0);
  const dragRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const currentTelemetry: LabTelemetry = telemetry ?? {
    element: "Hydrogen",
    symbol: "H",
    protons: 1,
    neutrons: 0,
    electrons: 1,
    electron_shells: [1],
    zoom_level: 1,
  };
  const productKey = (currentTelemetry.fission_products ?? [])
    .map((product) => `${product.symbol}-${product.mass_number}`)
    .join(",");
  const shellKey = (currentTelemetry.electron_shells ?? []).join(",");
  const zoomLevel = currentTelemetry.zoom_level ?? 1;
  const zoomDescription =
    zoomLevel === 1
      ? "Atomic orbitals"
      : zoomLevel === 2
        ? "Nucleus core · protons +1e / neutrons 0e"
        : zoomLevel === 3
          ? "Nucleon interior · quarks and gluon springs"
          : `Charge inspector · net ${currentTelemetry.charge_e ?? 0}e`;

  playbackRateRef.current = playbackRate;
  onZoomChangeRef.current = onZoomChange;
  handInteractionRef.current = handInteraction;

  useEffect(() => {
    if (quantumJump > 0) jumpUntilRef.current = performance.now() + 900;
  }, [quantumJump]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch (error) {
      console.error("Quantum scene WebGL initialization failed.", error);
      host.dataset.renderError = "WebGL is unavailable in this browser.";
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.pointerEvents = "none";
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight),
      0.1,
      50,
    );
    camera.position.set(0, 0, 5.2);
    cameraRef.current = camera;

    scene.add(new THREE.AmbientLight(0x9bdcff, 1.2));
    const keyLight = new THREE.PointLight(0x38bdf8, 3.2, 15);
    keyLight.position.set(2.4, 2.2, 3);
    scene.add(keyLight);

    const root = new THREE.Group();
    rootRef.current = root;
    scene.add(root);
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      onZoomChangeRef.current(event.deltaY < 0 ? 1 : -1);
    };
    host.addEventListener("wheel", handleWheel, { passive: false });

    const resizeObserver = new ResizeObserver(() => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    });
    resizeObserver.observe(host);

    let animationFrame = 0;
    let previousTime = 0;
    const animate = (time: number) => {
      animationFrame = window.requestAnimationFrame(animate);
      const deltaSeconds = previousTime
        ? Math.min((time - previousTime) / 1000, 0.05)
        : 0;
      previousTime = time;
      const rate = playbackRateRef.current;
      const hand = handInteractionRef.current;
      if (root.userData.fissioned) {
        root.position.x += (0 - root.position.x) * 0.12;
        root.position.y += (0 - root.position.y) * 0.12;
      }
      if (hand?.grabbed && hand.position && !root.userData.fissioned) {
        const targetX = (hand.position.x - 0.5) * 4.2;
        const targetY = (0.5 - hand.position.y) * 3.2;
        root.position.x += (targetX - root.position.x) * 0.18;
        root.position.y += (targetY - root.position.y) * 0.18;
        root.rotation.x += (hand.rotationX - root.rotation.x) * 0.14;
        root.rotation.y += (hand.rotationY - root.rotation.y) * 0.14;
      } else {
        root.rotation.y += deltaSeconds * 0.24 * rate;
        root.rotation.x += deltaSeconds * 0.07 * rate;
      }
      for (const child of root.children) {
        const quarkOffset = child.userData.quarkOffset;
        if (quarkOffset instanceof THREE.Vector3) {
          child.position.set(
            quarkOffset.x + Math.sin(time * 0.006 + quarkOffset.y) * 0.035,
            quarkOffset.y + Math.cos(time * 0.007 + quarkOffset.x) * 0.035,
            quarkOffset.z + Math.sin(time * 0.005) * 0.05,
          );
        }
        const springIndex = child.userData.gluonSpring;
        if (
          child instanceof THREE.Line &&
          typeof springIndex === "number" &&
          child.userData.springStart instanceof THREE.Vector3 &&
          child.userData.springEnd instanceof THREE.Vector3
        ) {
          const middle = new THREE.Vector3(
            0,
            0,
            0.18 + Math.sin(time * 0.009 + springIndex) * 0.12,
          );
          const positions = child.geometry.getAttribute("position");
          positions.setXYZ(0, child.userData.springStart.x, child.userData.springStart.y, child.userData.springStart.z);
          positions.setXYZ(1, middle.x, middle.y, middle.z);
          positions.setXYZ(2, child.userData.springEnd.x, child.userData.springEnd.y, child.userData.springEnd.z);
          positions.needsUpdate = true;
        }
        const neutronIndex = child.userData.fissionNeutronIndex;
        if (typeof neutronIndex === "number") {
          const angle = time * 0.001 + neutronIndex * (Math.PI * 2 / 3);
          const radius = 0.55 + ((time * 0.00025) % 0.7);
          child.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.2);
        }
        const fragmentIndex = child.userData.fissionFragmentIndex;
        const fragmentStartedAt = child.userData.startedAt;
        if (
          typeof fragmentIndex === "number" &&
          typeof fragmentStartedAt === "number"
        ) {
          const progress = Math.max(
            0,
            Math.min(1, (time - fragmentStartedAt) / 700),
          );
          const easedProgress = 1 - (1 - progress) ** 3;
          const direction = fragmentIndex === 0 ? -1 : 1;
          child.position.set(
            direction * (0.9 + easedProgress),
            Math.sin(progress * Math.PI) * 0.32,
            0,
          );
          child.rotation.z += deltaSeconds * direction * 2.4 * rate;
          child.scale.setScalar(0.35 + easedProgress * 0.65);
        }
        if (child.userData.gammaShockwave) {
          const scale = 0.8 + ((time * 0.0004) % 0.8);
          child.scale.setScalar(scale);
        }
        if (
          child.userData.acceleratorProjectile &&
          typeof child.userData.startedAt === "number"
        ) {
          const progress = Math.min(1, (time - child.userData.startedAt) / 900);
          child.position.set(-2.3 + progress * 4.6, 0, 0.2);
          child.visible = progress < 1;
        }
        if (
          child.userData.injectedElectron &&
          typeof child.userData.startedAt === "number"
        ) {
          const progress = Math.min(1, (time - child.userData.startedAt) / 1000);
          child.position.set(-2.4 + progress * 3.2, 0, 0.3);
          child.visible = progress < 1;
        }
        if (
          child instanceof THREE.Line &&
          child.userData.acceleratorTrail &&
          typeof child.userData.startedAt === "number"
        ) {
          const progress = Math.min(1, (time - child.userData.startedAt) / 900);
          const positions = child.geometry.getAttribute("position");
          positions.setXYZ(0, -2.3, 0, 0.2);
          positions.setXYZ(1, -2.3 + progress * 4.6, 0, 0.2);
          positions.needsUpdate = true;
          child.visible = progress < 1;
        }
        if (
          child instanceof THREE.Line &&
          child.userData.injectionTrail &&
          typeof child.userData.startedAt === "number"
        ) {
          const progress = Math.min(1, (time - child.userData.startedAt) / 1000);
          const positions = child.geometry.getAttribute("position");
          positions.setXYZ(0, -2.4, 0, 0.3);
          positions.setXYZ(1, -2.4 + progress * 3.2, 0, 0.3);
          positions.needsUpdate = true;
          child.visible = progress < 1;
        }
        if (child instanceof THREE.Group) {
          for (const electron of child.children) {
            const { orbitAngle, orbitRadius, orbitSpeed } = electron.userData;
            if (
              typeof orbitAngle === "number" &&
              typeof orbitRadius === "number" &&
              typeof orbitSpeed === "number"
            ) {
              const nextAngle = orbitAngle + time * 0.0004 * orbitSpeed * rate;
              electron.position.set(
                Math.cos(nextAngle) * orbitRadius,
                Math.sin(nextAngle) * orbitRadius,
                0,
              );
            }
          }
        }
      }
      const pulse =
        time < jumpUntilRef.current
          ? 1 + 0.07 * Math.sin((time / 900) * Math.PI * 8)
          : 1;
      root.scale.setScalar(pulse);
      renderer.render(scene, camera);
    };
    animationFrame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      host.removeEventListener("wheel", handleWheel);
      resizeObserver.disconnect();
      clearGroup(root);
      renderer.dispose();
      renderer.domElement.remove();
      rootRef.current = null;
      cameraRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!rootRef.current) return;
    addAtom(rootRef.current, currentTelemetry, expandNucleus);
    const camera = cameraRef.current;
    if (camera) {
      const zoom = Math.min(4, Math.max(1, currentTelemetry.zoom_level ?? 1));
      camera.position.z = zoom >= 3 ? 3.4 - (zoom - 3) * 0.35 : 5.2 - (zoom - 1) * 0.55;
      camera.updateProjectionMatrix();
    }
  }, [
    currentTelemetry.symbol,
    currentTelemetry.protons,
    currentTelemetry.neutrons,
    currentTelemetry.electrons,
    currentTelemetry.zoom_level,
    currentTelemetry.projectile_fired_at,
    currentTelemetry.electron_injected_at,
    shellKey,
    productKey,
    expandNucleus,
  ]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = { x: event.clientX, y: event.clientY, active: true };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !rootRef.current) return;
    const dx = event.clientX - dragRef.current.x;
    const dy = event.clientY - dragRef.current.y;
    rootRef.current.rotation.y += dx * 0.008;
    rootRef.current.rotation.x += dy * 0.008;
    dragRef.current.x = event.clientX;
    dragRef.current.y = event.clientY;
  };
  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  return (
    <div
      ref={mountRef}
      className={
        overlay
          ? "absolute inset-0 z-[1] overflow-hidden bg-transparent"
          : `relative h-full min-h-64 overflow-hidden rounded-xl border border-cyan-300/25 ${
              backgroundMode === "xray"
                ? "bg-cyan-950/55"
                : backgroundMode === "dark"
                  ? "bg-slate-950/85"
                  : "bg-slate-950/35"
            }`
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      role="img"
      aria-label={`Interactive 3D ${currentTelemetry.element ?? currentTelemetry.symbol ?? "atom"} model`}
      style={{ touchAction: "none" }}
    >
      {!overlay && (
        <>
          <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-cyan-200/20 bg-slate-950/65 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-100">
            {currentTelemetry.element ?? currentTelemetry.symbol ?? "Atom"} · 3D model
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg bg-slate-950/70 px-2.5 py-1.5 text-[10px] text-slate-200">
            {`Zoom ${zoomLevel}/4 · ${zoomDescription}`}
          </div>
        </>
      )}
      {!overlay && zoomLevel >= 3 && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 rounded-lg border border-fuchsia-300/30 bg-slate-950/75 px-2.5 py-1.5 text-[10px] text-fuchsia-100">
          {zoomLevel >= 4
            ? `Z ${currentTelemetry.protons ?? "—"} · charge ${currentTelemetry.charge_e ?? 0}e · illustrative mass view`
            : "Illustrative quarks · proton: uud / neutron: udd · ~0.84 fm"}
        </div>
      )}
      {backgroundMode === "xray" && (
        <div className="pointer-events-none absolute inset-0 z-[1] bg-[linear-gradient(rgba(34,211,238,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(34,211,238,0.05)_1px,transparent_1px)] bg-[size:24px_24px]" />
      )}
      {handInteraction?.stress && handInteraction.stress > 0 && handInteraction.tension && (
        <svg
          className="pointer-events-none absolute inset-0 z-20 h-full w-full"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line
            x1={handInteraction.tension.from.x * 1000}
            y1={handInteraction.tension.from.y * 1000}
            x2={handInteraction.tension.to.x * 1000}
            y2={handInteraction.tension.to.y * 1000}
            stroke="#fb7185"
            strokeWidth={2 + handInteraction.stress * 5}
            strokeDasharray="9 7"
            filter="drop-shadow(0 0 8px #fb7185)"
          />
          <line
            x1={handInteraction.tension.from.x * 1000}
            y1={handInteraction.tension.from.y * 1000 - 12}
            x2={handInteraction.tension.to.x * 1000}
            y2={handInteraction.tension.to.y * 1000 + 12}
            stroke="#fecdd3"
            strokeWidth="1.5"
            filter="drop-shadow(0 0 5px #fb7185)"
          />
        </svg>
      )}
    </div>
  );
}
