import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  CircleDot,
  Copy,
  Download,
  Eye,
  EyeOff,
  Link2,
  Link2Off,
  Lock,
  RotateCw,
  Trash2,
  Unlock,
  Upload,
  Unlink,
  Save,
  Undo2,
  Redo2,
  Plus,
  Layers3,
  X,
} from "lucide-react";
import { PERIODIC_ELEMENTS, type PeriodicElement } from "../../data/periodicElements";
import type { ARStudioObject, ARStudioSnapshot } from "./arStudioTypes";
import { getAssemblyTheme } from "./universalThemeEngine";
import { getAssemblyInformation } from "./combinationInfoEngine";

const ARStudioScene = lazy(() =>
  import("./ARStudioScene").then((module) => ({ default: module.ARStudioScene })),
);

interface ARStudioExperienceProps {
  handPosition: { x: number; y: number; z: number } | null;
  isPinching: boolean;
  isFist: boolean;
}

const STORAGE_KEY = "quantumlearn-ar-studio-scene-v1";

function createId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function atomObject(element: PeriodicElement, index: number): ARStudioObject {
  const offset = (index % 5 - 2) * 0.65;
  const theme = getAssemblyTheme([], [element]);
  const color = element.symbol === "O" ? "#ef4444" : element.symbol === "H" ? "#e5e7eb" : theme.accent;
  return {
    id: createId(element.symbol.toLowerCase()),
    name: element.name,
    type: "atom",
    elementSymbol: element.symbol,
    elementName: element.name,
    position: [offset, -0.45 + (index % 3) * 0.12, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color,
    visible: true,
    locked: false,
    connectionIds: [],
    themeId: theme.id,
    label: element.name,
    description: `${element.name}, atomic number ${element.atomicNumber}.`,
  };
}

function getInitialObjects(): ARStudioObject[] {
  const hydrogen = PERIODIC_ELEMENTS.find((element) => element.atomicNumber === 1)!;
  const oxygen = PERIODIC_ELEMENTS.find((element) => element.atomicNumber === 8)!;
  const oxygenId = "o-water";
  const hydrogenOneId = "h-water-1";
  const hydrogenTwoId = "h-water-2";
  return [
    {
      ...atomObject(oxygen, 0),
      id: oxygenId,
      name: "Oxygen",
      position: [0, 0.15, 0],
      connectionIds: [hydrogenOneId, hydrogenTwoId],
    },
    {
      ...atomObject(hydrogen, 1),
      id: hydrogenOneId,
      name: "Hydrogen",
      position: [-1.2, -0.75, 0],
      connectionIds: [oxygenId],
    },
    {
      ...atomObject(hydrogen, 2),
      id: hydrogenTwoId,
      name: "Hydrogen",
      position: [1.2, -0.75, 0],
      connectionIds: [oxygenId],
    },
  ];
}

function getGridPosition(element: PeriodicElement) {
  if (element.atomicNumber >= 58 && element.atomicNumber <= 71) {
    return { column: element.atomicNumber - 54, row: 8 };
  }
  if (element.atomicNumber >= 90 && element.atomicNumber <= 103) {
    return { column: element.atomicNumber - 86, row: 9 };
  }
  return { column: element.group, row: element.period };
}

export function ARStudioExperience({
  handPosition,
  isPinching,
  isFist,
}: ARStudioExperienceProps) {
  const [objects, setObjects] = useState<ARStudioObject[]>(getInitialObjects);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [multiSelectedElements, setMultiSelectedElements] = useState<number[]>([]);
  const [undoStack, setUndoStack] = useState<ARStudioSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<ARStudioSnapshot[]>([]);
  const [panelOpen, setPanelOpen] = useState(true);
  const [propertiesOpen, setPropertiesOpen] = useState(true);
  const [statusMessage, setStatusMessage] = useState("AR Studio ready");
  const [labelsVisible, setLabelsVisible] = useState(true);
  const [fitRevision, setFitRevision] = useState(0);
  const quickAddedIdsRef = useRef<Map<number, string>>(new Map());
  const [linkMode, setLinkMode] = useState(false);
  const [linkStartId, setLinkStartId] = useState<string | null>(null);
  const connectionStyle: "chemical" | "mechanical" | "visual" = "mechanical";
  const fileInputRef = useRef<HTMLInputElement>(null);
  const trashRef = useRef<HTMLDivElement>(null);
  const [trashActive, setTrashActive] = useState(false);

  useEffect(() => {
    if ((!isFist && !isPinching) || !handPosition) {
      setTrashActive((active) => active ? false : active);
      return;
    }
    const trash = trashRef.current;
    if (!trash) return;
    const rect = trash.getBoundingClientRect();
    const screenX = handPosition.x * window.innerWidth;
    const screenY = handPosition.y * window.innerHeight;
    const nextActive =
      screenX >= rect.left &&
        screenX <= rect.right &&
        screenY >= rect.top &&
        screenY <= rect.bottom;
    setTrashActive((active) => active === nextActive ? active : nextActive);
  }, [handPosition, isFist, isPinching]);

  const snapshot = useCallback(
    (nextObjects: ARStudioObject[], nextSelectedIds: string[] = selectedIds) =>
      ({ objects: nextObjects.map((item) => ({
        ...item,
        position: [...item.position] as [number, number, number],
        rotation: [...item.rotation] as [number, number, number],
        scale: [...item.scale] as [number, number, number],
        connectionIds: [...item.connectionIds],
      })), selectedIds: [...nextSelectedIds] }),
    [selectedIds],
  );

  const currentSnapshot = useCallback(
    () => snapshot(objects, selectedIds),
    [objects, selectedIds, snapshot],
  );

  const commit = useCallback(
    (nextObjects: ARStudioObject[], nextSelectedIds: string[] = selectedIds) => {
      setUndoStack((stack) => [...stack.slice(-39), snapshot(objects, selectedIds)]);
      setRedoStack([]);
      setObjects(nextObjects);
      setSelectedIds(nextSelectedIds);
    },
    [objects, selectedIds, snapshot],
  );

  const undo = () => {
    const previous = undoStack.at(-1);
    if (!previous) return;
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((stack) => [...stack, currentSnapshot()]);
    setObjects(previous.objects);
    setSelectedIds(previous.selectedIds);
  };

  const redo = () => {
    const next = redoStack.at(-1);
    if (!next) return;
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((stack) => [...stack, currentSnapshot()]);
    setObjects(next.objects);
    setSelectedIds(next.selectedIds);
  };

  const selectObject = useCallback((id: string | null, additive: boolean) => {
    if (linkMode && id) {
      if (!linkStartId) {
        setLinkStartId(id);
        setSelectedIds([id]);
        setStatusMessage("Link mode: select the second object");
        return;
      }
      if (linkStartId === id) {
        setStatusMessage("Select a different object to create a link");
        return;
      }
      setObjects((current) =>
        current.map((item) => {
          if (item.id === linkStartId || item.id === id) {
            const peers = item.id === linkStartId ? [id] : [linkStartId];
            return {
              ...item,
              connectionIds: [...new Set([...item.connectionIds, ...peers])],
              connectionStyle,
            };
          }
          return item;
        }),
      );
      setUndoStack((stack) => [
        ...stack.slice(-39),
        snapshot(objects, [linkStartId, id]),
      ]);
      setRedoStack([]);
      setSelectedIds([linkStartId, id]);
      setLinkStartId(null);
      setLinkMode(false);
      setStatusMessage("Objects connected");
      return;
    }
    setSelectedIds((current) => {
      if (!id) return additive ? current : [];
      if (additive) {
        return current.includes(id)
          ? current.filter((item) => item !== id)
          : [...current, id];
      }
      return [id];
    });
  }, [linkMode, linkStartId, connectionStyle, objects, snapshot]);

  const moveObject = useCallback((id: string, position: [number, number, number]) => {
    setObjects((current) => {
      const target = current.find((item) => item.id === id);
      if (!target) return current;
      const changed =
        Math.abs(target.position[0] - position[0]) > 0.025 ||
        Math.abs(target.position[1] - position[1]) > 0.025 ||
        Math.abs(target.position[2] - position[2]) > 0.025;
      if (!changed) return current;
      return current.map((item) => item.id === id ? { ...item, position } : item);
    });
  }, []);

  const releaseOverTrash = useCallback(
    (hand: { x: number; y: number; z: number }, grabbedId: string | null) => {
      const trash = trashRef.current;
      if (!trash) return;
      const rect = trash.getBoundingClientRect();
      const screenX = hand.x * window.innerWidth;
      const screenY = hand.y * window.innerHeight;
      if (
        screenX >= rect.left &&
        screenX <= rect.right &&
        screenY >= rect.top &&
        screenY <= rect.bottom
      ) {
        const idsToDelete =
          grabbedId
            ? [grabbedId]
            : selectedIds.length > 0
              ? [...selectedIds]
              : [];
        if (idsToDelete.length === 0) return;
        const next = objects
          .filter((item) => !idsToDelete.includes(item.id))
          .map((item) => ({
            ...item,
            connectionIds: item.connectionIds.filter((id) => !idsToDelete.includes(id)),
          }));
        commit(next, []);
        setStatusMessage(`Thrown ${idsToDelete.length} object${idsToDelete.length === 1 ? "" : "s"} into the hologram bin`);
        setTrashActive(false);
      }
    },
    [commit, objects, selectedIds],
  );

  const togglePeriodicElement = (element: PeriodicElement) => {
    setMultiSelectedElements((current) => {
      const isSelected = current.includes(element.atomicNumber);
      if (isSelected) {
        const quickId = quickAddedIdsRef.current.get(element.atomicNumber);
        if (quickId) {
          quickAddedIdsRef.current.delete(element.atomicNumber);
          const next = objects
            .filter((item) => item.id !== quickId)
            .map((item) => ({
              ...item,
              connectionIds: item.connectionIds.filter((id) => id !== quickId),
            }));
          commit(next, selectedIds.filter((id) => id !== quickId));
        }
        return current.filter((number) => number !== element.atomicNumber);
      }

      const nextObject = atomObject(element, objects.length);
      quickAddedIdsRef.current.set(element.atomicNumber, nextObject.id);
      commit([...objects, nextObject], [nextObject.id]);
      setStatusMessage(`${element.name} placed independently in the AR workspace`);
      return [...current, element.atomicNumber];
    });
  };

  const clearPeriodicSelection = () => {
    const quickIds = new Set(quickAddedIdsRef.current.values());
    const next = objects
      .filter((item) => !quickIds.has(item.id))
      .map((item) => ({
        ...item,
        connectionIds: item.connectionIds.filter((id) => !quickIds.has(id)),
      }));
    if (quickIds.size > 0) commit(next, []);
    quickAddedIdsRef.current.clear();
    setMultiSelectedElements([]);
  };

  const addSelectedElements = () => {
    if (multiSelectedElements.length === 0) {
      setStatusMessage("Select elements from the periodic table first");
      return;
    }
    const missing = multiSelectedElements.filter(
      (atomicNumber) => !quickAddedIdsRef.current.has(atomicNumber),
    );
    if (missing.length === 0) {
      setStatusMessage(`${multiSelectedElements.length} elements already placed in the workspace`);
      return;
    }
    const added: ARStudioObject[] = [];
    missing.forEach((atomicNumber) => {
      const element = PERIODIC_ELEMENTS.find((item) => item.atomicNumber === atomicNumber);
      if (!element) return;
      const next = atomObject(element, objects.length + added.length);
      added.push(next);
      quickAddedIdsRef.current.set(atomicNumber, next.id);
    });
    if (added.length === 0) return;
    commit([...objects, ...added], added.map((item) => item.id));
    setStatusMessage(`Added ${added.length} element${added.length === 1 ? "" : "s"}`);
  };

  const deleteSelected = () => {
    if (selectedIds.length === 0) return;
    const next = objects
      .filter((item) => !selectedIds.includes(item.id))
      .map((item) => ({
        ...item,
        connectionIds: item.connectionIds.filter((id) => !selectedIds.includes(id)),
      }));
    commit(next, []);
    setStatusMessage(`Deleted ${selectedIds.length} object${selectedIds.length === 1 ? "" : "s"}`);
  };

  const duplicateSelected = () => {
    if (selectedIds.length === 0) return;
    const copies = objects
      .filter((item) => selectedIds.includes(item.id))
      .map((item) => ({
        ...item,
        id: createId(item.elementSymbol?.toLowerCase() ?? item.type),
        name: `${item.name} Copy`,
        position: [
          item.position[0] + 0.6,
          item.position[1] - 0.35,
          item.position[2],
        ] as [number, number, number],
        connectionIds: [],
        label: `${item.name} Copy`,
      }));
    commit([...objects, ...copies], copies.map((item) => item.id));
    setStatusMessage(`Duplicated ${copies.length} object${copies.length === 1 ? "" : "s"}`);
  };

  const addShape = (type: "sphere" | "cube" | "cylinder" | "cone" | "torus") => {
    const item: ARStudioObject = {
      id: createId(type),
      name: type[0].toUpperCase() + type.slice(1),
      type,
      position: [0.2 * (objects.length % 5), -0.2, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: "#22d3ee",
      visible: true,
      locked: false,
      connectionIds: [],
    };
    commit([...objects, item], [item.id]);
  };

  const importModel = (file: File) => {
    const url = URL.createObjectURL(file);
    const item: ARStudioObject = {
      id: createId("glb"),
      name: file.name.replace(/\.(glb|gltf)$/i, ""),
      type: "glb",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      color: "#a78bfa",
      visible: true,
      locked: false,
      connectionIds: [],
      label: file.name,
      glbUrl: url,
    };
    commit([...objects, item], [item.id]);
  };

  const disconnectSelected = () => {
    if (selectedIds.length === 0) return;
    const selected = new Set(selectedIds);
    const next = objects.map((item) => ({
      ...item,
      connectionIds: selected.has(item.id)
        ? []
        : item.connectionIds.filter((id) => !selected.has(id)),
    }));
    commit(next);
    setStatusMessage("Selected connections removed");
  };

  const breakSelected = () => {
    if (selectedIds.length === 0) return;
    const selected = new Set(selectedIds);
    let offset = -selectedIds.length / 2;
    const next = objects.map((item) => {
      if (!selected.has(item.id)) return item;
      const position: [number, number, number] = [
        offset * 0.75,
        item.position[1] - 0.65,
        item.position[2],
      ];
      offset += 1;
      return { ...item, position, connectionIds: [] };
    });
    commit(next);
    setStatusMessage("Selected structure separated");
  };

  const reassembleSelected = () => {
    const symbols = objects
      .filter((item) => item.elementSymbol)
      .map((item) => item.elementSymbol);
    const hasOxygen = symbols.includes("O");
    const hasHydrogen = symbols.includes("H");
    const selected = new Set(selectedIds);
    let hydrogenIndex = 0;
    const next = objects.map((item) => {
      if (selectedIds.length > 0 && !selected.has(item.id)) return item;
      if (item.elementSymbol === "O") {
        return {
          ...item,
          position: [0, 0.15, 0] as [number, number, number],
          connectionIds: objects
            .filter((candidate) => candidate.elementSymbol === "H")
            .map((candidate) => candidate.id),
        };
      }
      if (item.elementSymbol === "H") {
        const position: [number, number, number] =
          hydrogenIndex === 0 ? [-1.2, -0.75, 0] : [1.2, -0.75, 0];
        hydrogenIndex += 1;
        const oxygen = objects.find((candidate) => candidate.elementSymbol === "O");
        return {
          ...item,
          position,
          connectionIds: oxygen ? [oxygen.id] : [],
        };
      }
      return item;
    });
    commit(next);
    setStatusMessage(
      hasOxygen && hasHydrogen ? "Water structure restored" : "Objects reassembled",
    );
  };

  const saveScene = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentSnapshot()));
    setStatusMessage("Scene saved locally");
  };

  const loadScene = () => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      setStatusMessage("No saved AR Studio scene found");
      return;
    }
    try {
      const saved = JSON.parse(raw) as ARStudioSnapshot;
      commit(saved.objects, saved.selectedIds);
      setStatusMessage("Saved scene loaded");
    } catch {
      setStatusMessage("Saved scene could not be loaded");
    }
  };

  const updateSelectedObject = (patch: Partial<ARStudioObject>) => {
    if (selectedIds.length !== 1) return;
    const next = objects.map((item) =>
      item.id === selectedIds[0]
        ? {
            ...item,
            ...patch,
            label:
              patch.name !== undefined
                ? item.elementSymbol
                  ? `${patch.name} — ${item.elementSymbol}`
                  : patch.name
                : item.label,
          }
        : item,
    );
    commit(next);
  };

  const selectedObject = objects.find((item) => selectedIds.includes(item.id)) ?? null;

  const selectedElementLabel = useMemo(() => {
    if (multiSelectedElements.length === 0) return "0 selected";
    return `${multiSelectedElements.length} selected`;
  }, [multiSelectedElements]);

  const activeElements = objects
    .filter((item) => item.elementSymbol)
    .map((item) => PERIODIC_ELEMENTS.find((element) => element.symbol === item.elementSymbol))
    .filter((element): element is PeriodicElement => Boolean(element));
  const activeTheme = getAssemblyTheme(objects, activeElements);
  const assemblyInfo = getAssemblyInformation(objects, activeElements);

  return (
    <div className="absolute inset-0 z-[1] overflow-hidden bg-transparent">
      <Suspense
        fallback={
          <div className="absolute inset-0 grid place-items-center text-xs text-cyan-100">
            Loading AR Studio…
          </div>
        }
      >
        <ARStudioScene
          objects={objects}
          selectedIds={selectedIds}
          labelsVisible={labelsVisible}
          fitRevision={fitRevision}
          handPosition={handPosition}
          isPinching={isPinching}
          isFist={isFist}
          onReleaseOverTrash={releaseOverTrash}
          onSelect={selectObject}
          onMove={moveObject}
        />
      </Suspense>

      {panelOpen && (
        <aside className="absolute bottom-20 left-3 top-16 z-30 w-[17rem] max-w-[calc(100%-1.5rem)] overflow-hidden rounded-2xl border border-cyan-300/25 bg-slate-950/88 shadow-2xl backdrop-blur-xl sm:left-4 sm:w-[19rem]">
          <div className="flex items-center justify-between border-b border-cyan-300/15 px-4 py-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-300">AR elements</p>
              <p className="mt-1 text-xs text-slate-400">{selectedElementLabel}</p>
            </div>
            <button type="button" onClick={() => setPanelOpen(false)} className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-3">
            <p className="mb-2 text-center text-sm font-semibold text-slate-100">Periodic table</p>
            <div className="overflow-x-auto pb-2">
              <div className="grid min-w-[18rem] grid-cols-[repeat(18,minmax(0,1fr))] gap-[2px]">
                {PERIODIC_ELEMENTS.map((element) => {
                  const position = getGridPosition(element);
                  const selected = multiSelectedElements.includes(element.atomicNumber);
                  return (
                    <button
                      key={element.atomicNumber}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => togglePeriodicElement(element)}
                      className={`flex aspect-square min-h-5 flex-col items-center justify-center rounded-[3px] border text-center ${
                        selected
                          ? "border-cyan-100 bg-cyan-300/35 ring-1 ring-cyan-200"
                          : "border-white/10 bg-slate-800/80 text-slate-100 hover:border-cyan-300/60"
                      }`}
                      style={{ gridColumn: position.column, gridRow: position.row }}
                      title={`${element.name} (${element.symbol})`}
                    >
                      <span className="text-[5px] leading-none text-slate-400">{element.atomicNumber}</span>
                      <span className="text-[7px] font-bold leading-none">{element.symbol}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={addSelectedElements} className="rounded-lg bg-cyan-300 px-3 py-2 text-xs font-bold text-slate-950">
                <Plus className="mr-1 inline h-3.5 w-3.5" />Add Selected
              </button>
              <button type="button" onClick={clearPeriodicSelection} className="rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200">
                Clear Selection
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMultiSelectedElements(PERIODIC_ELEMENTS.map((element) => element.atomicNumber))}
                className="rounded-lg border border-cyan-300/20 px-2 py-1.5 text-[10px] font-semibold text-cyan-100"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="rounded-lg border border-white/15 px-2 py-1.5 text-[10px] font-semibold text-slate-300"
              >
                Remove Object Selection
              </button>
            </div>
          </div>

          <div className="border-t border-cyan-300/15 p-3">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
              <Layers3 className="h-3.5 w-3.5 text-cyan-300" />Object hierarchy
            </div>
            <div className="max-h-28 space-y-1 overflow-y-auto">
              {objects.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedIds([item.id])}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                    selectedIds.includes(item.id) ? "bg-cyan-300/15 text-cyan-100" : "text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <CircleDot className="h-3 w-3" />
                  <span className="truncate">{item.name}</span>
                  {item.locked && <Lock className="ml-auto h-3 w-3 text-amber-300" />}
                  {!item.visible && <EyeOff className="ml-auto h-3 w-3" />}
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}

      {!panelOpen && (
        <button type="button" onClick={() => setPanelOpen(true)} className="absolute left-3 top-16 z-30 rounded-xl border border-cyan-300/30 bg-slate-950/85 px-3 py-2 text-xs font-semibold text-cyan-100">
          Elements
        </button>
      )}

      {propertiesOpen && (
        <aside className="absolute bottom-20 right-3 z-30 w-[16.5rem] max-w-[calc(100%-1.5rem)] rounded-2xl border border-cyan-300/25 bg-slate-950/88 p-3 shadow-2xl backdrop-blur-xl sm:right-4 sm:w-[18rem]">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-cyan-300">Object properties</p>
            <button type="button" onClick={() => setPropertiesOpen(false)} className="rounded-md p-1 text-slate-400 hover:bg-white/10"><X className="h-4 w-4" /></button>
          </div>
          <div className="mb-3 rounded-lg border border-white/10 bg-slate-900/70 p-2.5">
            <p className="text-xs font-semibold text-cyan-100">{assemblyInfo.title}</p>
            {assemblyInfo.formula && (
              <p className="mt-1 text-[10px] text-slate-300">{assemblyInfo.formula}</p>
            )}
            <p className="mt-1 text-[9px] uppercase tracking-wider text-slate-500">
              {assemblyInfo.kind.replace("-", " ")} · {assemblyInfo.connectionCount} link(s)
            </p>
            <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400">
              {assemblyInfo.description}
            </p>
            <p className="mt-1.5 text-[10px] text-slate-500">Theme: {activeTheme.name}</p>
          </div>
          {selectedObject ? (
            <div className="space-y-3">
              <label className="block text-[10px] text-slate-400">
                Name
                <input value={selectedObject.name} onChange={(event) => updateSelectedObject({ name: event.target.value })} className="mt-1 w-full rounded-md border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white" />
              </label>
              <label className="block text-[10px] text-slate-400">
                Color
                <input type="color" value={selectedObject.color} onChange={(event) => updateSelectedObject({ color: event.target.value })} className="mt-1 h-8 w-full rounded-md border border-white/10 bg-slate-900" />
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(["x", "y", "z"] as const).map((axis, index) => (
                  <label key={axis} className="text-[10px] uppercase text-slate-400">
                    {axis}
                    <input
                      type="number"
                      step="0.1"
                      value={selectedObject.position[index]}
                      onChange={(event) => {
                        const position = [...selectedObject.position] as [number, number, number];
                        position[index] = Number(event.target.value);
                        updateSelectedObject({ position });
                      }}
                      className="mt-1 w-full rounded-md border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-white"
                    />
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => updateSelectedObject({ visible: !selectedObject.visible })} className="rounded-md border border-white/10 px-2 py-2 text-xs text-slate-200">
                  {selectedObject.visible ? <Eye className="mr-1 inline h-3.5 w-3.5" /> : <EyeOff className="mr-1 inline h-3.5 w-3.5" />}
                  {selectedObject.visible ? "Hide" : "Show"}
                </button>
                <button type="button" onClick={() => updateSelectedObject({ locked: !selectedObject.locked })} className="rounded-md border border-white/10 px-2 py-2 text-xs text-slate-200">
                  {selectedObject.locked ? <Unlock className="mr-1 inline h-3.5 w-3.5" /> : <Lock className="mr-1 inline h-3.5 w-3.5" />}
                  {selectedObject.locked ? "Unlock" : "Lock"}
                </button>
              </div>
              <button
                type="button"
                onClick={() => updateSelectedObject({ labelsVisible: selectedObject.labelsVisible === false ? true : false })}
                className="w-full rounded-md border border-cyan-300/20 px-2 py-2 text-xs text-cyan-100"
              >
                {selectedObject.labelsVisible === false ? "Show object label" : "Hide object label"}
              </button>
              <div className="grid grid-cols-3 gap-2">
                {([-1, 1] as const).map((direction) => (
                  <button
                    key={direction}
                    type="button"
                    onClick={() => updateSelectedObject({
                      scale: [
                        THREE_MAX(selectedObject.scale[0] + direction * 0.1),
                        THREE_MAX(selectedObject.scale[1] + direction * 0.1),
                        THREE_MAX(selectedObject.scale[2] + direction * 0.1),
                      ],
                    })}
                    className="rounded-md border border-white/10 px-1 py-2 text-[10px] text-slate-200"
                  >
                    {direction < 0 ? "Scale -" : "Scale +"}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-slate-400">Select one object to edit its properties.</p>
          )}
        </aside>
      )}

      <div className="absolute bottom-3 left-1/2 z-40 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-xl border border-cyan-300/20 bg-slate-950/90 p-1.5 backdrop-blur-xl">
        <button type="button" onClick={undo} disabled={undoStack.length === 0} title="Undo" className="rounded-md p-2 text-cyan-100 disabled:opacity-30"><Undo2 className="h-4 w-4" /></button>
        <button type="button" onClick={redo} disabled={redoStack.length === 0} title="Redo" className="rounded-md p-2 text-cyan-100 disabled:opacity-30"><Redo2 className="h-4 w-4" /></button>
        <button type="button" onClick={() => addShape("sphere")} title="Add sphere" className="rounded-md p-2 text-slate-200"><CircleDot className="h-4 w-4" /></button>
        <button type="button" onClick={() => addShape("cube")} title="Add cube" className="rounded-md p-2 text-slate-200"><Box className="h-4 w-4" /></button>
        <button type="button" onClick={() => addShape("cone")} title="Add cone" className="rounded-md p-2 text-slate-200"><CircleDot className="h-4 w-4" /></button>
        <button type="button" onClick={() => addShape("torus")} title="Add torus" className="rounded-md p-2 text-slate-200"><CircleDot className="h-4 w-4" /></button>
        <button
          type="button"
          onClick={() => setFitRevision((revision) => revision + 1)}
          title="Fit all objects"
          className="rounded-md border border-cyan-300/20 px-2 py-2 text-[10px] font-bold text-cyan-100"
        >
          FIT
        </button>
        <button
          type="button"
          onClick={() => setLabelsVisible((visible) => !visible)}
          aria-pressed={labelsVisible}
          title={labelsVisible ? "Hide all labels" : "Show all labels"}
          className={`rounded-md p-2 ${labelsVisible ? "text-cyan-100" : "text-slate-500"}`}
        >
          {labelsVisible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()} title="Import GLB" className="rounded-md p-2 text-slate-200"><Upload className="h-4 w-4" /></button>
        <button type="button" onClick={duplicateSelected} title="Duplicate" className="rounded-md p-2 text-slate-200"><Copy className="h-4 w-4" /></button>
        <button
          type="button"
          onClick={() => {
            setLinkMode((current) => {
              const next = !current;
              setLinkStartId(null);
              setStatusMessage(next ? "Link mode: select the first object" : "Link mode cancelled");
              return next;
            });
          }}
          aria-pressed={linkMode}
          title="Link objects"
          className={`rounded-md p-2 ${linkMode ? "bg-cyan-300/20 text-cyan-100" : "text-slate-200"}`}
        >
          <Link2 className="h-4 w-4" />
        </button>
        <button type="button" onClick={disconnectSelected} title="Disconnect" className="rounded-md p-2 text-slate-200"><Link2Off className="h-4 w-4" /></button>
        <button type="button" onClick={breakSelected} title="Break" className="rounded-md p-2 text-amber-200"><Unlink className="h-4 w-4" /></button>
        <button type="button" onClick={reassembleSelected} title="Reassemble" className="rounded-md p-2 text-emerald-200"><RotateCw className="h-4 w-4" /></button>
        <button type="button" onClick={deleteSelected} title="Delete" className="rounded-md p-2 text-rose-200"><Trash2 className="h-4 w-4" /></button>
        <button type="button" onClick={saveScene} title="Save" className="rounded-md p-2 text-slate-200"><Save className="h-4 w-4" /></button>
        <button type="button" onClick={loadScene} title="Load" className="rounded-md p-2 text-slate-200"><Download className="h-4 w-4" /></button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".glb,.gltf"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) importModel(file);
            event.target.value = "";
          }}
        />
      </div>

      <div className="absolute bottom-3 left-3 z-20 hidden rounded-md bg-slate-950/70 px-2 py-1 text-[10px] text-cyan-100 sm:block">
        {statusMessage}
      </div>

      {!propertiesOpen && (
        <button type="button" onClick={() => setPropertiesOpen(true)} className="absolute bottom-20 right-3 z-30 rounded-xl border border-cyan-300/30 bg-slate-950/85 px-3 py-2 text-xs font-semibold text-cyan-100">
          Properties
        </button>
      )}

      <div
        ref={trashRef}
        className={`absolute right-4 top-20 z-40 flex h-24 w-24 flex-col items-center justify-center rounded-3xl border-2 text-center backdrop-blur-md transition-all ${
          trashActive
            ? "scale-110 border-rose-200 bg-rose-500/40 text-white shadow-[0_0_32px_rgba(251,113,133,0.75)]"
            : "border-rose-300/50 bg-slate-950/75 text-rose-100"
        }`}
        aria-label="Hologram delete bin"
      >
        <Trash2 className={`h-7 w-7 ${trashActive ? "animate-bounce" : ""}`} />
        <span className="mt-1.5 text-[10px] font-bold uppercase tracking-wider">Throw here</span>
      </div>
    </div>
  );
}

function THREE_MAX(value: number) {
  return Math.max(0.2, Math.min(3, value));
}
