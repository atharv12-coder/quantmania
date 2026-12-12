import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createMolecule } from "./molecularEngine";
import type { HandPosition, MolecularPreset } from "./molecularTypes";

interface MolecularSceneProps {
  preset: MolecularPreset;
  handPosition: HandPosition | null;
  isPinching: boolean;
  selectedAtomId: string | null;
  onSelectAtom: (atomId: string | null) => void;
  onMoveAtom: (atomId: string, position: [number, number, number]) => void;
  className?: string;
}

export function MolecularScene({
  preset,
  handPosition,
  isPinching,
  selectedAtomId,
  onSelectAtom,
  onMoveAtom,
  className = "h-[22rem] w-full overflow-hidden rounded-2xl sm:h-[28rem]",
}: MolecularSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const atomMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const dragRef = useRef<string | null>(null);
  const handPositionRef = useRef(handPosition);
  const isPinchingRef = useRef(isPinching);
  const selectedAtomIdRef = useRef(selectedAtomId);
  const onSelectAtomRef = useRef(onSelectAtom);
  const onMoveAtomRef = useRef(onMoveAtom);

  handPositionRef.current = handPosition;
  isPinchingRef.current = isPinching;
  selectedAtomIdRef.current = selectedAtomId;
  onSelectAtomRef.current = onSelectAtom;
  onMoveAtomRef.current = onMoveAtom;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0.4, 7);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;

    scene.add(new THREE.HemisphereLight(0xc8efff, 0x10131f, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 3);
    keyLight.position.set(4, 5, 6);
    scene.add(keyLight);

    const molecule = createMolecule(preset);
    atomMeshesRef.current = new Map();
    const atomRoot = new THREE.Group();
    const bondRoot = new THREE.Group();
    scene.add(atomRoot, bondRoot);

    molecule.atoms.forEach((atom) => {
      const radius = atom.symbol === "O" ? 0.52 : 0.38;
      const color = atom.symbol === "O" ? 0xef4444 : 0xe2e8f0;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 32, 24),
        new THREE.MeshPhysicalMaterial({
          color,
          emissive: color,
          emissiveIntensity: atom.id === selectedAtomIdRef.current ? 0.65 : 0.18,
          roughness: 0.28,
          metalness: 0.12,
          clearcoat: 0.7,
        }),
      );
      mesh.position.set(...atom.position);
      mesh.userData.atomId = atom.id;
      atomRoot.add(mesh);
      atomMeshesRef.current.set(atom.id, mesh);

      const labelCanvas = document.createElement("canvas");
      labelCanvas.width = 128;
      labelCanvas.height = 128;
      const context = labelCanvas.getContext("2d");
      if (context) {
        context.clearRect(0, 0, 128, 128);
        context.fillStyle = atom.symbol === "O" ? "#fecaca" : "#cffafe";
        context.font = "700 72px Inter, sans-serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(atom.symbol, 64, 68);
      }
      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: new THREE.CanvasTexture(labelCanvas),
          transparent: true,
          depthTest: false,
        }),
      );
      label.scale.set(0.58, 0.58, 0.58);
      label.position.set(0, 0, radius + 0.03);
      mesh.add(label);

      if (atom.id === selectedAtomIdRef.current) {
        const halo = new THREE.Mesh(
          new THREE.RingGeometry(radius * 1.15, radius * 1.28, 32),
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.95,
            side: THREE.DoubleSide,
          }),
        );
        halo.position.set(0, 0, -0.02);
        halo.lookAt(camera.position);
        mesh.add(halo);
      }
    });

    const rebuildBonds = () => {
      while (bondRoot.children.length) {
        const child = bondRoot.children.pop();
        if (child instanceof THREE.Mesh) child.geometry.dispose();
      }
      molecule.bonds.forEach((bond) => {
        const start = atomMeshesRef.current.get(bond.from)?.position;
        const end = atomMeshesRef.current.get(bond.to)?.position;
        if (!start || !end) return;
        const midpoint = start.clone().add(end).multiplyScalar(0.5);
        const direction = end.clone().sub(start);
        const bondMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.09, 0.09, direction.length(), 16),
          new THREE.MeshStandardMaterial({
            color: 0x67e8f9,
            emissive: 0x0891b2,
            emissiveIntensity: 0.35,
            roughness: 0.25,
          }),
        );
        bondMesh.position.copy(midpoint);
        bondMesh.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          direction.clone().normalize(),
        );
        bondRoot.add(bondMesh);
      });
    };
    rebuildBonds();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let previousPointer: [number, number] | null = null;

    const onPointerMove = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hit = raycaster.intersectObjects([...atomMeshesRef.current.values()], false)[0];
      if (dragRef.current && hit) return;
      if (event.buttons === 1 && hit) {
        dragRef.current = hit.object.userData.atomId as string;
        onSelectAtomRef.current(dragRef.current);
      }

      if (dragRef.current && previousPointer) {
        const dx = event.clientX - previousPointer[0];
        const dy = event.clientY - previousPointer[1];
        const mesh = atomMeshesRef.current.get(dragRef.current);
        if (mesh) {
          const scale = 0.012;
          const position: [number, number, number] = [
            mesh.position.x + dx * scale,
            mesh.position.y - dy * scale,
            mesh.position.z,
          ];
          mesh.position.set(...position);
          onMoveAtomRef.current(dragRef.current, position);
          rebuildBonds();
        }
      }
      previousPointer = [event.clientX, event.clientY];
    };

    const onPointerUp = () => {
      dragRef.current = null;
      previousPointer = null;
    };

    const onPointerDown = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects([...atomMeshesRef.current.values()], false)[0];
      onSelectAtomRef.current(hit ? (hit.object.userData.atomId as string) : null);
      if (hit) dragRef.current = hit.object.userData.atomId as string;
    };

    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointerleave", onPointerUp);

    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const rayPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const handRayPoint = new THREE.Vector3();
    let frameId = 0;
    const animate = () => {
      frameId = window.requestAnimationFrame(animate);

      const activeHandPosition = handPositionRef.current;
      if (activeHandPosition) {
        pointer.x = activeHandPosition.x * 2 - 1;
        pointer.y = -(activeHandPosition.y * 2 - 1);
        raycaster.setFromCamera(pointer, camera);
        raycaster.ray.intersectPlane(rayPlane, handRayPoint);

        if (isPinchingRef.current) {
          const hit = raycaster.intersectObjects([...atomMeshesRef.current.values()], true)[0];
          if (hit) {
            const atomId = hit.object.userData.atomId as string | undefined;
            if (atomId) {
              dragRef.current = atomId;
              onSelectAtomRef.current(atomId);
            }
          }
          if (dragRef.current) {
            const mesh = atomMeshesRef.current.get(dragRef.current);
            if (mesh) {
              const position: [number, number, number] = [
                THREE.MathUtils.clamp(handRayPoint.x, -3.2, 3.2),
                THREE.MathUtils.clamp(handRayPoint.y, -2.2, 2.2),
                mesh.position.z,
              ];
              mesh.position.set(...position);
              onMoveAtomRef.current(dragRef.current, position);
              rebuildBonds();
            }
          }
        } else {
          dragRef.current = null;
        }
      }

      atomRoot.rotation.y += 0.0012;
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frameId);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointerleave", onPointerUp);
      controls.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) {
          object.geometry?.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
    };
  }, [preset]);

  return <div ref={hostRef} className={className} />;
}
