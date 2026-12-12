import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { ARStudioObject } from "./arStudioTypes";

interface ARStudioSceneProps {
  objects: ARStudioObject[];
  selectedIds: string[];
  handPosition: { x: number; y: number; z: number } | null;
  isPinching: boolean;
  isFist: boolean;
  labelsVisible: boolean;
  fitRevision: number;
  onSelect: (id: string | null, additive: boolean) => void;
  onMove: (id: string, position: [number, number, number]) => void;
  onReleaseOverTrash: (
    hand: { x: number; y: number; z: number },
    grabbedId: string | null,
  ) => void;
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Sprite) {
      child.geometry?.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => material.dispose());
    }
  });
}

function createLabelSprite(item: ARStudioObject) {
  const name = item.label ?? item.name;
  const symbol = item.elementSymbol ? ` — ${item.elementSymbol}` : "";
  const fullText = `${name}${symbol}`;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;

  const fontSize = fullText.length > 28 ? 34 : fullText.length > 18 ? 40 : 46;
  context.font = `700 ${fontSize}px Inter, Arial, sans-serif`;
  const measuredWidth = context.measureText(fullText).width;
  const canvasWidth = Math.max(320, Math.min(720, Math.ceil(measuredWidth + 48)));
  const canvasHeight = 112;
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;

  context.font = `700 ${fontSize}px Inter, Arial, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.fillStyle = "rgba(2, 6, 23, 0.88)";
  context.strokeStyle = "rgba(103, 232, 249, 0.82)";
  context.lineWidth = 4;
  context.beginPath();
  context.roundRect(2, 2, canvasWidth - 4, canvasHeight - 4, 22);
  context.fill();
  context.stroke();
  context.fillStyle = "#f8fafc";
  context.shadowColor = "rgba(34, 211, 238, 0.45)";
  context.shadowBlur = 8;
  context.fillText(fullText, canvasWidth / 2, canvasHeight / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  sprite.scale.set(canvasWidth / 430, canvasHeight / 430, 1);
  sprite.position.set(0, item.type === "atom" ? 0.82 : 1.02, 0);
  sprite.renderOrder = 100;
  return sprite;
}

export function ARStudioScene({
  objects,
  selectedIds,
  handPosition,
  isPinching,
  isFist,
  labelsVisible,
  fitRevision,
  onSelect,
  onMove,
  onReleaseOverTrash,
}: ARStudioSceneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const objectsRef = useRef(objects);
  const selectedIdsRef = useRef(selectedIds);
  const handPositionRef = useRef(handPosition);
  const isPinchingRef = useRef(isPinching);
  const isFistRef = useRef(isFist);
  const previousFistRef = useRef(false);
  const grabbedFistIdRef = useRef<string | null>(null);
  const onReleaseOverTrashRef = useRef(onReleaseOverTrash);
  const labelsVisibleRef = useRef(labelsVisible);
  const onSelectRef = useRef(onSelect);
  const onMoveRef = useRef(onMove);
  const meshMapRef = useRef<Map<string, THREE.Object3D>>(new Map());
  const dragIdRef = useRef<string | null>(null);
  const rebuildObjectsRef = useRef<(() => void) | null>(null);
  const rebuildBondsRef = useRef<(() => void) | null>(null);
  const rebuildWaterEffectRef = useRef<(() => void) | null>(null);
  const fitAllObjectsRef = useRef<(() => void) | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  objectsRef.current = objects;
  selectedIdsRef.current = selectedIds;
  handPositionRef.current = handPosition;
  isPinchingRef.current = isPinching;
  isFistRef.current = isFist;
  labelsVisibleRef.current = labelsVisible;
  onSelectRef.current = onSelect;
  onMoveRef.current = onMove;
  onReleaseOverTrashRef.current = onReleaseOverTrash;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0.5, 8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xdff8ff, 0x10131f, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffffff, 3);
    keyLight.position.set(5, 7, 8);
    scene.add(keyLight);

    const objectRoot = new THREE.Group();
    const bondRoot = new THREE.Group();
    const particleRoot = new THREE.Group();
    scene.add(objectRoot, bondRoot, particleRoot);
    meshMapRef.current = new Map();

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const rebuildObjects = () => {
      while (objectRoot.children.length) {
        const child = objectRoot.children.pop();
        if (child) disposeObject(child);
      }
      meshMapRef.current.clear();

      objectsRef.current.forEach((item) => {
        if (!item.visible) return;
        let mesh: THREE.Object3D;
        if (item.type === "glb") {
          mesh = new THREE.Group();
        } else if (item.type === "cube") {
          mesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.8, 0.8, 0.8),
            new THREE.MeshPhysicalMaterial({ color: item.color, roughness: 0.28, clearcoat: 0.5 }),
          );
        } else if (item.type === "cylinder") {
          mesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.42, 0.42, 1, 24),
            new THREE.MeshPhysicalMaterial({ color: item.color, roughness: 0.28, clearcoat: 0.5 }),
          );
        } else if (item.type === "cone") {
          mesh = new THREE.Mesh(
            new THREE.ConeGeometry(0.48, 1, 24),
            new THREE.MeshPhysicalMaterial({ color: item.color, roughness: 0.28, clearcoat: 0.5 }),
          );
        } else if (item.type === "torus") {
          mesh = new THREE.Mesh(
            new THREE.TorusGeometry(0.42, 0.14, 16, 32),
            new THREE.MeshPhysicalMaterial({ color: item.color, roughness: 0.28, clearcoat: 0.5 }),
          );
        } else {
          const radius = item.type === "atom" ? (item.elementSymbol === "O" ? 0.52 : 0.38) : 0.48;
          mesh = new THREE.Mesh(
            new THREE.SphereGeometry(radius, 28, 20),
            new THREE.MeshPhysicalMaterial({
              color: item.color,
              emissive: item.color,
              emissiveIntensity: selectedIdsRef.current.includes(item.id) ? 0.55 : 0.12,
              roughness: 0.25,
              clearcoat: 0.7,
            }),
          );
        }

        mesh.position.set(...item.position);
        mesh.rotation.set(...item.rotation);
        mesh.scale.set(...item.scale);
        mesh.userData.objectId = item.id;
        objectRoot.add(mesh);
        meshMapRef.current.set(item.id, mesh);

        if (selectedIdsRef.current.includes(item.id)) {
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(
              item.type === "atom" && item.elementSymbol === "O" ? 0.68 : 0.54,
              item.type === "atom" && item.elementSymbol === "O" ? 0.76 : 0.62,
              32,
            ),
            new THREE.MeshBasicMaterial({
              color: 0x22d3ee,
              transparent: true,
              opacity: 0.9,
              side: THREE.DoubleSide,
            }),
          );
          halo.position.z = item.type === "cube" || item.type === "cylinder" ? 0.48 : 0.02;
          halo.lookAt(camera.position);
          mesh.add(halo);
        }

        if (labelsVisibleRef.current && (item.labelsVisible !== false)) {
          const label = createLabelSprite(item);
          if (label) mesh.add(label);
        }

        if (item.glbUrl) {
          const loader = new GLTFLoader();
          loader.load(item.glbUrl, (gltf) => {
            gltf.scene.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(gltf.scene);
            const size = box.getSize(new THREE.Vector3());
            const center = box.getCenter(new THREE.Vector3());
            const largest = Math.max(size.x, size.y, size.z);
            if (largest > 0) {
              const normalizedScale = 2.6 / largest;
              gltf.scene.scale.setScalar(normalizedScale);
              gltf.scene.position.sub(center.multiplyScalar(normalizedScale));
            }
            gltf.scene.updateMatrixWorld(true);
            gltf.scene.traverse((child) => {
              if (child instanceof THREE.Mesh) {
                child.userData.objectId = item.id;
              }
            });
            mesh.add(gltf.scene);
            window.requestAnimationFrame(() => fitAllObjects());
          });
        }
      });
    };

    const rebuildBonds = () => {
      while (bondRoot.children.length) {
        const child = bondRoot.children.pop();
        if (child) disposeObject(child);
      }
      objectsRef.current.forEach((item) => {
        item.connectionIds.forEach((toId) => {
          if (item.id >= toId) return;
          const startObject = meshMapRef.current.get(item.id);
          const endObject = meshMapRef.current.get(toId);
          if (!startObject || !endObject) return;
          const start = startObject.position.clone();
          const end = endObject.position.clone();
          const midpoint = start.clone().add(end).multiplyScalar(0.5);
          const direction = end.clone().sub(start);
          const bond = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08, 0.08, direction.length(), 16),
            new THREE.MeshStandardMaterial({
              color: 0x67e8f9,
              emissive: 0x0891b2,
              emissiveIntensity: 0.4,
            }),
          );
          bond.position.copy(midpoint);
          bond.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            direction.clone().normalize(),
          );
          bondRoot.add(bond);
        });
      });
    };

    const rebuildWaterEffect = () => {
      while (particleRoot.children.length) {
        const child = particleRoot.children.pop();
        if (child) disposeObject(child);
      }
      const hasHydrogen = objectsRef.current.some((item) => item.elementSymbol === "H");
      const hasOxygen = objectsRef.current.some((item) => item.elementSymbol === "O");
      if (!hasHydrogen || !hasOxygen) return;

      const positions = new Float32Array(96 * 3);
      for (let index = 0; index < 96; index += 1) {
        positions[index * 3] = ((index * 37) % 97) / 97 * 8 - 4;
        positions[index * 3 + 1] = ((index * 53) % 101) / 101 * 5 - 2.5;
        positions[index * 3 + 2] = ((index * 19) % 89) / 89 * 3 - 1.5;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        color: 0x67e8f9,
        size: 0.065,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      particleRoot.add(new THREE.Points(geometry, material));
    };

    const fitAllObjects = () => {
      if (objectRoot.children.length === 0) return;
      objectRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(objectRoot);
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const largest = Math.max(size.x, size.y, size.z, 2.5);
      const distance = largest / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      camera.position.set(center.x, center.y + size.y * 0.08, center.z + Math.max(7, distance * 1.45));
      camera.lookAt(center);
      camera.updateProjectionMatrix();
    };

    rebuildObjects();
    rebuildBonds();
    rebuildWaterEffect();
    fitAllObjects();
    rebuildObjectsRef.current = rebuildObjects;
    rebuildBondsRef.current = rebuildBonds;
    rebuildWaterEffectRef.current = rebuildWaterEffect;
    fitAllObjectsRef.current = fitAllObjects;

    const onPointerDown = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects([...meshMapRef.current.values()], true)[0];
      let hitObject: THREE.Object3D | null = hit?.object ?? null;
      while (hitObject && !hitObject.userData.objectId) hitObject = hitObject.parent;
      const id = hitObject?.userData.objectId as string | undefined;
      onSelectRef.current(id ?? null, event.shiftKey || event.ctrlKey || event.metaKey);
      if (id) {
        const item = objectsRef.current.find((candidate) => candidate.id === id);
        if (item && !item.locked) dragIdRef.current = id;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragIdRef.current || event.buttons !== 1) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
      const point = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(plane, point)) {
        const position: [number, number, number] = [
          THREE.MathUtils.clamp(point.x, -4, 4),
          THREE.MathUtils.clamp(point.y, -2.5, 2.5),
          0,
        ];
        const mesh = meshMapRef.current.get(dragIdRef.current);
        mesh?.position.set(...position);
        onMoveRef.current(dragIdRef.current, position);
        rebuildBonds();
      }
    };

    const onPointerUp = () => {
      dragIdRef.current = null;
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);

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
    const handPoint = new THREE.Vector3();
    let frameId = 0;
    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const elapsed = performance.now() * 0.001;
      particleRoot.rotation.y = elapsed * 0.08;
      particleRoot.children.forEach((child, index) => {
        if (child instanceof THREE.Points) {
          child.position.y = Math.sin(elapsed * 0.7 + index) * 0.12;
          const material = child.material as THREE.PointsMaterial;
          material.opacity = 0.48 + Math.sin(elapsed * 1.2) * 0.14;
        }
      });
      const hand = handPositionRef.current;
      if (hand) {
        pointer.x = hand.x * 2 - 1;
        pointer.y = -(hand.y * 2 - 1);
        raycaster.setFromCamera(pointer, camera);
        raycaster.ray.intersectPlane(rayPlane, handPoint);
        if (isPinchingRef.current || isFistRef.current) {
          const hit = raycaster.intersectObjects([...meshMapRef.current.values()], true)[0];
          let hitObject: THREE.Object3D | null = hit?.object ?? null;
          while (hitObject && !hitObject.userData.objectId) hitObject = hitObject.parent;
          const id = hitObject?.userData.objectId as string | undefined;
          if (id) {
            const item = objectsRef.current.find((candidate) => candidate.id === id);
            if (item && !item.locked) {
              dragIdRef.current = id;
              if (isFistRef.current) grabbedFistIdRef.current = id;
              onSelectRef.current(id, true);
              const position: [number, number, number] = [
                THREE.MathUtils.clamp(handPoint.x, -4, 4),
                THREE.MathUtils.clamp(handPoint.y, -2.5, 2.5),
                0,
              ];
              meshMapRef.current.get(id)?.position.set(...position);
              onMoveRef.current(id, position);
              rebuildBonds();
            }
          }
        } else if (previousFistRef.current && grabbedFistIdRef.current) {
          onReleaseOverTrashRef.current(hand, grabbedFistIdRef.current);
          grabbedFistIdRef.current = null;
          dragIdRef.current = null;
        } else {
          dragIdRef.current = null;
        }
      } else if (previousFistRef.current && grabbedFistIdRef.current) {
        onReleaseOverTrashRef.current(
          { x: 0.5, y: 0.5, z: 0 },
          grabbedFistIdRef.current,
        );
        grabbedFistIdRef.current = null;
        dragIdRef.current = null;
      }
      previousFistRef.current = isFistRef.current;
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      scene.traverse(disposeObject);
      renderer.dispose();
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    objectsRef.current = objects;
    selectedIdsRef.current = selectedIds;
  }, [objects, selectedIds]);

  useEffect(() => {
    rebuildObjectsRef.current?.();
    rebuildBondsRef.current?.();
    rebuildWaterEffectRef.current?.();
    window.requestAnimationFrame(() => fitAllObjectsRef.current?.());
  }, [selectedIds, objects.map((item) => [
    item.id,
    item.type,
    item.elementSymbol,
    item.name,
    item.label,
    item.visible,
    item.labelsVisible,
    item.color,
    item.scale.join(","),
    item.rotation.join(","),
    item.glbUrl,
    item.connectionIds.join("|"),
  ].join(":")).join(";")]);

  useEffect(() => {
    handPositionRef.current = handPosition;
    isPinchingRef.current = isPinching;
    isFistRef.current = isFist;
  }, [handPosition, isPinching, isFist]);

  useEffect(() => {
    labelsVisibleRef.current = labelsVisible;
    rebuildObjectsRef.current?.();
  }, [labelsVisible]);

  useEffect(() => {
    if (fitRevision > 0) {
      window.requestAnimationFrame(() => fitAllObjectsRef.current?.());
    }
  }, [fitRevision]);

  return <div ref={hostRef} className="absolute inset-0" />;
}
