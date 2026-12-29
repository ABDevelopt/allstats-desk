"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Maximize2, Minimize2, Pause, Play } from "lucide-react";
import { BTN_NEUTRAL_BORDERLESS, FOCUS } from "@/lib/ui/styles";

export interface Graph3DNode {
  id: string;
  label: string;
  domain: string;
  entityKind: "indicator" | "activity";
  altLabels: string[];
  hiddenLabels: string[];
}

export interface Graph3DEdge {
  source: string;
  target: string;
  rel: "broader" | "narrower" | "hasPart" | "related" | "confusedWith";
}

export interface OntologyGraph3DProps {
  nodes: Graph3DNode[];
  edges: Graph3DEdge[];
  visibleNodeIds: Set<string>;
  selectedId: string;
  onSelect: (id: string) => void;
  relFilter: "all" | "hierarchy" | "confusedWith" | "related";
  searchQuery: string;
  fitSignal: number;
  getNodeColor: (domain: string, dark: boolean) => string;
  onSummaryChange?: (summary: string) => void;
  compact?: boolean;
}

interface SimNode3D extends Graph3DNode {
  deg: number;
  r: number;
  x: number;
  y: number;
  z: number;
}

interface ResolvedEdge3D extends Graph3DEdge {
  ai: number;
  bi: number;
  a: SimNode3D;
  b: SimNode3D;
}

interface ProjectedLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  isSelected: boolean;
  isHovered: boolean;
  opacity: number;
}

const DOMAIN_ORDER = [
  "macro-economy",
  "business-kbli",
  "tourism-trade",
  "poverty-welfare",
  "labor",
  "human-dev",
  "demography",
  "social-environment",
  "agriculture",
  "surveys-activities",
];

function isDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  return (
    document.documentElement.classList.contains("dark") ||
    document.documentElement.getAttribute("data-theme") === "dark"
  );
}

function edgeMatchesRel(
  e: Graph3DEdge,
  relFilter: OntologyGraph3DProps["relFilter"],
): boolean {
  if (relFilter === "all") return true;
  if (relFilter === "hierarchy") {
    return e.rel === "broader" || e.rel === "narrower" || e.rel === "hasPart";
  }
  return e.rel === relFilter;
}

function formatNodeLabel(n: Graph3DNode): string {
  const shortTag =
    n.altLabels[0] && n.altLabels[0].length <= 10
      ? `${n.altLabels[0]} · ${n.label}`
      : n.label;
  return shortTag.length > 30 ? `${shortTag.slice(0, 28)}…` : shortTag;
}

const LAYOUT_CACHE = new Map<
  string,
  { nodes: SimNode3D[]; edges: ResolvedEdge3D[]; byId: Map<string, SimNode3D> }
>();

/**
 * Tata letak 3D deterministik berbasis bola Fibonacci + gaya tolak-tarik 3D.
 * Dihitung sekali dan di-cache agar perpindahan rute maupun tab tetap 60fps tanpa jitter.
 */
function build3DLayout(
  rawNodes: Graph3DNode[],
  rawEdges: Graph3DEdge[],
): { nodes: SimNode3D[]; edges: ResolvedEdge3D[]; byId: Map<string, SimNode3D> } {
  const cacheKey = `${rawNodes.length}:${rawNodes[0]?.id ?? ""}:${rawNodes[rawNodes.length - 1]?.id ?? ""}:${rawEdges.length}`;
  const cached = LAYOUT_CACHE.get(cacheKey);
  if (cached) return cached;
  const degMap = new Map<string, number>();
  for (const e of rawEdges) {
    degMap.set(e.source, (degMap.get(e.source) ?? 0) + 1);
    degMap.set(e.target, (degMap.get(e.target) ?? 0) + 1);
  }

  const domains = Array.from(
    new Set([...DOMAIN_ORDER, ...rawNodes.map((n) => n.domain)]),
  );
  const centers: Record<string, { x: number; y: number; z: number }> = {};
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  domains.forEach((d, idx) => {
    const y = 1 - (idx / Math.max(1, domains.length - 1)) * 2;
    const radiusAtY = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * idx;
    const R = 148;
    centers[d] = {
      x: Math.cos(theta) * radiusAtY * R,
      y: y * R * 0.85,
      z: Math.sin(theta) * radiusAtY * R,
    };
  });

  const byId = new Map<string, SimNode3D>();
  const list: SimNode3D[] = rawNodes.map((n, i) => {
    const c = centers[n.domain] ?? { x: 0, y: 0, z: 0 };
    const phi = Math.acos(1 - 2 * (((i * 0.6180339887) % 1) || 0.5));
    const theta = i * 2.39996;
    const rad = 24 + ((i * 17) % 44);
    const deg = degMap.get(n.id) ?? 1;
    const sn: SimNode3D = {
      ...n,
      deg,
      r: Math.max(3.6, Math.min(8.2, 3.2 + Math.sqrt(deg) * 1.15)),
      x: c.x + Math.sin(phi) * Math.cos(theta) * rad,
      y: c.y + Math.cos(phi) * rad,
      z: c.z + Math.sin(phi) * Math.sin(theta) * rad,
    };
    byId.set(n.id, sn);
    return sn;
  });

  const idxById = new Map(list.map((n, idx) => [n.id, idx]));
  const edges = rawEdges
    .map((e) => ({
      ...e,
      ai: idxById.get(e.source) ?? -1,
      bi: idxById.get(e.target) ?? -1,
      a: byId.get(e.source),
      b: byId.get(e.target),
    }))
    .filter((e): e is ResolvedEdge3D => Boolean(e.a && e.b));

  const vx = new Float64Array(list.length);
  const vy = new Float64Array(list.length);
  const vz = new Float64Array(list.length);

  for (let step = 0; step < 210; step++) {
    const alpha = 1 - step / 230;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const c = centers[a.domain] ?? { x: 0, y: 0, z: 0 };
      vx[i] += (c.x - a.x) * 0.016 * alpha;
      vy[i] += (c.y - a.y) * 0.016 * alpha;
      vz[i] += (c.z - a.z) * 0.016 * alpha;

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const d2 = dx * dx + dy * dy + dz * dz + 0.05;
        if (d2 < 24000) {
          const dist = Math.sqrt(d2);
          const minD = a.r + b.r + 24;
          const rep = (dist < minD ? 1500 : 520) / d2;
          const fx = (dx / dist) * rep * alpha;
          const fy = (dy / dist) * rep * alpha;
          const fz = (dz / dist) * rep * alpha;
          vx[i] -= fx;
          vy[i] -= fy;
          vz[i] -= fz;
          vx[j] += fx;
          vy[j] += fy;
          vz[j] += fz;
        }
      }
    }

    for (const e of edges) {
      const dx = e.b.x - e.a.x;
      const dy = e.b.y - e.a.y;
      const dz = e.b.z - e.a.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const targetLen = e.a.domain === e.b.domain ? 52 : 125;
      const pull = (dist - targetLen) * 0.004 * alpha;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      const fz = (dz / dist) * pull;
      vx[e.ai] += fx;
      vy[e.ai] += fy;
      vz[e.ai] += fz;
      vx[e.bi] -= fx;
      vy[e.bi] -= fy;
      vz[e.bi] -= fz;
    }

    for (let i = 0; i < list.length; i++) {
      vx[i] *= 0.78;
      vy[i] *= 0.78;
      vz[i] *= 0.78;
      list[i].x += vx[i];
      list[i].y += vy[i];
      list[i].z += vz[i];
    }
  }

  const result = { nodes: list, edges, byId };
  if (LAYOUT_CACHE.size >= 4) {
    LAYOUT_CACHE.clear();
  }
  LAYOUT_CACHE.set(cacheKey, result);
  return result;
}

export function OntologyGraph3D({
  nodes: rawNodes,
  edges: rawEdges,
  visibleNodeIds,
  selectedId,
  onSelect,
  relFilter,
  searchQuery,
  fitSignal,
  getNodeColor,
  onSummaryChange,
  compact = false,
}: OntologyGraph3DProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelLayerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [themeTick, setThemeTick] = useState(0);
  const [isNativeFs, setIsNativeFs] = useState(false);
  const [isViewportFs, setIsViewportFs] = useState(false);
  const [isSceneReady, setIsSceneReady] = useState(false);
  const [sceneVersion, setSceneVersion] = useState(0);
  const isFullscreen = isNativeFs || isViewportFs;

  const { nodes: simNodes, edges: simEdges, byId } = useMemo(
    () => build3DLayout(rawNodes, rawEdges),
    [rawNodes, rawEdges],
  );

  // Refs untuk akses sinkron dari animation loop Three.js tanpa menginisialisasi ulang WebGL.
  const stateRef = useRef({
    visibleNodeIds,
    selectedId,
    hoveredId,
    relFilter,
    searchQuery,
    autoRotate,
    getNodeColor,
    onSelect,
  });
  stateRef.current = {
    visibleNodeIds,
    selectedId,
    hoveredId,
    relFilter,
    searchQuery,
    autoRotate,
    getNodeColor,
    onSelect,
  };

  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const targetGoalRef = useRef<THREE.Vector3 | null>(null);
  const camPosGoalRef = useRef<THREE.Vector3 | null>(null);
  const meshMapRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const haloRef = useRef<THREE.Mesh | null>(null);
  const edgeGroupRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const labelElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const userInteractingRef = useRef(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) setAutoRotate(false);
  }, []);

  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick((t) => t + 1));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });
    return () => obs.disconnect();
  }, []);

  const computeBounds = useCallback(() => {
    const pool = simNodes.filter((n) => visibleNodeIds.has(n.id));
    const list = pool.length > 0 ? pool : simNodes;
    const box = new THREE.Box3();
    for (const n of list) {
      box.expandByPoint(new THREE.Vector3(n.x, n.y, n.z));
    }
    const center = new THREE.Vector3();
    const sphere = new THREE.Sphere();
    box.getCenter(center);
    box.getBoundingSphere(sphere);
    return { center, radius: Math.max(85, sphere.radius) };
  }, [simNodes, visibleNodeIds]);

  const fitCamera = useCallback(
    (instant = false) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const { center, radius } = computeBounds();
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      const dist = Math.min(540, Math.max(190, (radius / Math.sin(fovRad / 2)) * 1.08));
      const dir = new THREE.Vector3(0.32, 0.22, 0.92).normalize();
      const nextPos = center.clone().addScaledVector(dir, dist);
      if (instant) {
        controls.target.copy(center);
        camera.position.copy(nextPos);
        controls.update();
        targetGoalRef.current = null;
        camPosGoalRef.current = null;
      } else {
        targetGoalRef.current = center;
        camPosGoalRef.current = nextPos;
      }
    },
    [computeBounds],
  );

  const zoomBy = useCallback((factor: number) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    targetGoalRef.current = null;
    camPosGoalRef.current = null;
    const offset = camera.position.clone().sub(controls.target);
    const nextLen = THREE.MathUtils.clamp(offset.length() * factor, 85, 650);
    offset.setLength(nextLen);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }, []);

  // Bangun scene Three.js setelah transisi rute/tab selesai agar tidak menghambat animasi UI.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let initRafId = 0;
    let initTimerId = 0;
    let cleanupScene: (() => void) | null = null;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const deferMs = prefersReduced ? 0 : 280;

    const initScene = () => {
      if (disposed) return;

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        });
      } catch {
        setWebglError(true);
        return;
      }

      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setSize(width, height);
      renderer.domElement.style.display = "block";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      renderer.domElement.style.outline = "none";
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      sceneRef.current = scene;

      const camera = new THREE.PerspectiveCamera(44, width / height, 1, 2000);
      cameraRef.current = camera;

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.075;
      controls.rotateSpeed = 0.72;
      controls.zoomSpeed = 0.9;
      controls.panSpeed = 0.7;
      controls.minDistance = 85;
      controls.maxDistance = 650;
      controls.autoRotateSpeed = 0.45;
      controlsRef.current = controls;

      // Pencahayaan bersih dan lembut agar simpul 3D terasa berdimensi.
      const ambient = new THREE.AmbientLight(0xffffff, 0.85);
      scene.add(ambient);
      const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
      keyLight.position.set(220, 320, 260);
      scene.add(keyLight);
      const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.45);
      rimLight.position.set(-240, -180, -200);
      scene.add(rimLight);

      // Grup garis relasi
      const edgeGroup = new THREE.Group();
      scene.add(edgeGroup);
      edgeGroupRef.current = edgeGroup;

      // Geometri bersama untuk performa tinggi
      const sphereGeo = new THREE.SphereGeometry(1, 18, 18);
      const octaGeo = new THREE.OctahedronGeometry(1.26, 0);
      const haloGeo = new THREE.SphereGeometry(1, 18, 18);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x0093dd,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.visible = false;
      scene.add(haloMesh);
      haloRef.current = haloMesh;

      const nodeGroup = new THREE.Group();
      const meshMap = new Map<string, THREE.Mesh>();
      const materials: THREE.MeshStandardMaterial[] = [];
      const initialDark = isDarkTheme();

      for (const n of simNodes) {
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(stateRef.current.getNodeColor(n.domain, initialDark)),
          roughness: 0.3,
          metalness: 0.12,
          transparent: true,
          opacity: 1,
        });
        materials.push(mat);
        const mesh = new THREE.Mesh(n.entityKind === "activity" ? octaGeo : sphereGeo, mat);
        mesh.position.set(n.x, n.y, n.z);
        mesh.scale.setScalar(n.r);
        mesh.userData = { nodeId: n.id };
        nodeGroup.add(mesh);
        meshMap.set(n.id, mesh);
      }
      scene.add(nodeGroup);
      meshMapRef.current = meshMap;

      // Posisi kamera awal
      fitCamera(true);
      setSceneVersion((v) => v + 1);

      // Interaksi pointer (raycasting untuk hover & klik tanpa bentrok dengan drag orbit)
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      const meshesArray = Array.from(meshMap.values());
      let downX = 0;
      let downY = 0;

      const pickNode = (clientX: number, clientY: number): string | null => {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return null;
        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(meshesArray, false);
        for (const hit of hits) {
          const id = hit.object.userData?.nodeId as string | undefined;
          if (id && stateRef.current.visibleNodeIds.has(id)) return id;
        }
        return null;
      };

      const onPointerDown = (e: PointerEvent) => {
        downX = e.clientX;
        downY = e.clientY;
        userInteractingRef.current = true;
        targetGoalRef.current = null;
        camPosGoalRef.current = null;
      };

      let pointerRafId = 0;
      let pendingClientX = 0;
      let pendingClientY = 0;

      const onPointerMove = (e: PointerEvent) => {
        if (userInteractingRef.current) return;
        pendingClientX = e.clientX;
        pendingClientY = e.clientY;
        if (pointerRafId !== 0) return;
        pointerRafId = window.requestAnimationFrame(() => {
          pointerRafId = 0;
          if (disposed || userInteractingRef.current) return;
          const hitId = pickNode(pendingClientX, pendingClientY);
          renderer.domElement.style.cursor = hitId ? "pointer" : "grab";
          setHoveredId((prev) => (prev === hitId ? prev : hitId));
        });
      };

      const onPointerUp = (e: PointerEvent) => {
        userInteractingRef.current = false;
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (moved < 5) {
          const hitId = pickNode(e.clientX, e.clientY);
          if (hitId) {
            stateRef.current.onSelect(hitId);
          }
        }
      };

      const onPointerLeave = () => {
        userInteractingRef.current = false;
        setHoveredId(null);
        renderer.domElement.style.cursor = "grab";
      };

      renderer.domElement.style.cursor = "grab";
      renderer.domElement.addEventListener("pointerdown", onPointerDown);
      renderer.domElement.addEventListener("pointermove", onPointerMove);
      renderer.domElement.addEventListener("pointerup", onPointerUp);
      renderer.domElement.addEventListener("pointerleave", onPointerLeave);

      let viewportW = Math.max(1, container.clientWidth);
      let viewportH = Math.max(1, container.clientHeight);
      let lastProjectionSig = "";

      const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const w = Math.max(1, Math.round(entry.contentRect.width));
          const h = Math.max(1, Math.round(entry.contentRect.height));
          viewportW = w;
          viewportH = h;
          lastProjectionSig = "";
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      });
      resizeObserver.observe(container);

      // Proyeksi label HTML berfont Inter di setiap frame (DOM update langsung agar 60fps tanpa re-render React)
      const projVec = new THREE.Vector3();
      let rafId = 0;
      let signaledReady = false;
      const clock = new THREE.Clock();

      const animate = () => {
        if (disposed) return;
        if (document.hidden) {
          rafId = 0;
          return;
        }
        rafId = window.requestAnimationFrame(animate);
        const elapsed = clock.getElapsedTime();
        const st = stateRef.current;

        controls.autoRotate = st.autoRotate && !userInteractingRef.current && !st.hoveredId;

        if (targetGoalRef.current) {
          controls.target.lerp(targetGoalRef.current, 0.08);
          if (controls.target.distanceTo(targetGoalRef.current) < 0.4) {
            controls.target.copy(targetGoalRef.current);
            targetGoalRef.current = null;
          }
        }
        if (camPosGoalRef.current) {
          camera.position.lerp(camPosGoalRef.current, 0.08);
          if (camera.position.distanceTo(camPosGoalRef.current) < 0.8) {
            camera.position.copy(camPosGoalRef.current);
            camPosGoalRef.current = null;
          }
        }

        controls.update();

        // Animasi lembut halo simpul terpilih
        if (haloRef.current && haloRef.current.visible) {
          const selNode = byId.get(st.selectedId);
          if (selNode) {
            const pulse = 1.55 + Math.sin(elapsed * 2.4) * 0.14;
            haloRef.current.position.set(selNode.x, selNode.y, selNode.z);
            haloRef.current.scale.setScalar(selNode.r * pulse);
          }
        }

        renderer.render(scene, camera);
        if (!signaledReady) {
          signaledReady = true;
          setIsSceneReady(true);
        }

        // Update posisi label HTML 2D hanya ketika kamera, ukuran layar, tema, atau filter berubah
        const layer = labelLayerRef.current;
        if (layer) {
          const w = viewportW;
          const h = viewportH;
          const focusId = st.hoveredId ?? st.selectedId;
          const darkNow = isDarkTheme();
          const cp = camera.position;
          const ct = controls.target;
          const projSig = `${w}x${h}|${cp.x.toFixed(2)},${cp.y.toFixed(2)},${cp.z.toFixed(2)}|${ct.x.toFixed(2)},${ct.y.toFixed(2)},${ct.z.toFixed(2)}|${st.selectedId}|${st.hoveredId ?? ""}|${st.relFilter}|${st.searchQuery}|${st.visibleNodeIds.size}|${darkNow ? "d" : "l"}`;
          if (projSig === lastProjectionSig) {
            return;
          }
          lastProjectionSig = projSig;
          const camDist = cp.distanceTo(ct);

          const neighborSet = new Set<string>();
          if (focusId) {
            neighborSet.add(focusId);
            for (const e of simEdges) {
              if (!edgeMatchesRel(e, st.relFilter)) continue;
              if (e.source === focusId) neighborSet.add(e.target);
              if (e.target === focusId) neighborSet.add(e.source);
            }
          }

          const activeLabels: ProjectedLabel[] = [];
          const hasSearch = Boolean(st.searchQuery.trim());

          for (const n of simNodes) {
            if (!st.visibleNodeIds.has(n.id)) continue;
            const isSelected = n.id === st.selectedId;
            const isHovered = n.id === st.hoveredId;
            const isNeighbor = neighborSet.has(n.id);
            const show =
              isSelected ||
              isHovered ||
              isNeighbor ||
              hasSearch ||
              (n.deg >= 8 && camDist < 420) ||
              camDist < 220;
            if (!show) continue;

            projVec.set(n.x, n.y + n.r + 3.5, n.z);
            projVec.project(camera);
            if (projVec.z >= 1 || projVec.z < -1) continue;

            const sx = (projVec.x * 0.5 + 0.5) * w;
            const sy = (-projVec.y * 0.5 + 0.5) * h;
            if (sx < -60 || sx > w + 60 || sy < -30 || sy > h + 30) continue;

            const distFactor = THREE.MathUtils.clamp(1.25 - projVec.z * 0.35, 0.45, 1);
            activeLabels.push({
              id: n.id,
              text: formatNodeLabel(n),
              x: sx,
              y: sy,
              isSelected,
              isHovered,
              opacity: isSelected || isHovered ? 1 : isNeighbor ? 0.92 : distFactor * 0.78,
            });
          }

          const activeIds = new Set(activeLabels.map((l) => l.id));
          for (const [id, el] of labelElsRef.current.entries()) {
            if (!activeIds.has(id)) {
              el.style.display = "none";
            }
          }

          for (const lbl of activeLabels) {
            let el = labelElsRef.current.get(lbl.id);
            if (!el) {
              el = document.createElement("div");
              el.className =
                "pointer-events-none absolute left-0 top-0 whitespace-nowrap rounded-[8px] px-2 py-0.5 font-sans text-[12px] leading-tight transition-opacity duration-150";
              el.textContent = lbl.text;
              layer.appendChild(el);
              labelElsRef.current.set(lbl.id, el);
            }
            el.style.display = "block";
            el.style.transform = `translate3d(${lbl.x.toFixed(1)}px, ${lbl.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
            el.style.opacity = lbl.opacity.toFixed(2);
            const active = lbl.isSelected || lbl.isHovered;
            const toneKey = `${active ? "1" : "0"}:${darkNow ? "d" : "l"}`;
            if (el.dataset.tone !== toneKey) {
              el.dataset.tone = toneKey;
              el.style.zIndex = active ? "20" : "10";
              if (active) {
                el.style.backgroundColor = darkNow
                  ? "rgba(0, 102, 158, 0.94)"
                  : "rgba(0, 60, 128, 0.94)";
                el.style.color = "#ffffff";
                el.style.fontWeight = "600";
              } else {
                el.style.backgroundColor = darkNow
                  ? "rgba(19, 25, 36, 0.82)"
                  : "rgba(255, 255, 255, 0.86)";
                el.style.color = darkNow ? "#f1f5f9" : "#111111";
                el.style.fontWeight = "500";
              }
            }
          }
        }
      };

      const onVisibilityChange = () => {
        if (!document.hidden && !disposed && rafId === 0) {
          clock.getDelta();
          animate();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);

      animate();

      cleanupScene = () => {
        window.cancelAnimationFrame(rafId);
        if (pointerRafId !== 0) window.cancelAnimationFrame(pointerRafId);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener("pointerdown", onPointerDown);
        renderer.domElement.removeEventListener("pointermove", onPointerMove);
        renderer.domElement.removeEventListener("pointerup", onPointerUp);
        renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
        controls.dispose();
        sphereGeo.dispose();
        octaGeo.dispose();
        haloGeo.dispose();
        haloMat.dispose();
        for (const m of materials) m.dispose();
        if (edgeGroupRef.current) {
          for (const child of edgeGroupRef.current.children) {
            if (child instanceof THREE.Line || child instanceof THREE.LineSegments) {
              child.geometry.dispose();
              const mat = child.material;
              if (Array.isArray(mat)) mat.forEach((mm) => mm.dispose());
              else mat.dispose();
            }
          }
        }
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
        edgeGroupRef.current = null;
        haloRef.current = null;
        meshMapRef.current.clear();
        controlsRef.current = null;
        cameraRef.current = null;
        sceneRef.current = null;
        labelElsRef.current.clear();
        if (labelLayerRef.current) labelLayerRef.current.innerHTML = "";
      };
    };

    if (deferMs === 0) {
      initScene();
    } else {
      initTimerId = window.setTimeout(() => {
        initRafId = window.requestAnimationFrame(initScene);
      }, deferMs);
    }

    return () => {
      disposed = true;
      if (initTimerId) window.clearTimeout(initTimerId);
      if (initRafId) window.cancelAnimationFrame(initRafId);
      cleanupScene?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simNodes, simEdges, byId]);

  // Sinkronkan warna simpul, opasitas, dan garis relasi saat filter / pilihan / tema berubah.
  useEffect(() => {
    const edgeGroup = edgeGroupRef.current;
    if (!edgeGroup) return;

    const dark = isDarkTheme();
    const focusId = hoveredId ?? selectedId;

    const neighborIds = new Set<string>();
    if (focusId) {
      neighborIds.add(focusId);
      for (const e of simEdges) {
        if (!edgeMatchesRel(e, relFilter)) continue;
        if (e.source === focusId) neighborIds.add(e.target);
        if (e.target === focusId) neighborIds.add(e.source);
      }
    }

    // Update material simpul (re-use Color objects without per-node allocation)
    const tmpColor = new THREE.Color();
    const zeroColor = new THREE.Color(0x000000);
    for (const n of simNodes) {
      const mesh = meshMapRef.current.get(n.id);
      if (!mesh) continue;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const isVis = visibleNodeIds.has(n.id);
      const isFocus = !focusId || neighborIds.has(n.id);
      const isSelected = n.id === selectedId;
      const isHovered = n.id === hoveredId;

      tmpColor.set(getNodeColor(n.domain, dark));
      mat.color.copy(tmpColor);
      mat.emissive.copy(isSelected || isHovered ? tmpColor : zeroColor);
      mat.emissiveIntensity = isSelected ? 0.45 : isHovered ? 0.3 : 0;
      mat.opacity = !isVis ? 0.06 : isFocus ? 1 : 0.22;
      mesh.scale.setScalar(isSelected ? n.r * 1.22 : isHovered ? n.r * 1.14 : n.r);
    }

    // Update halo simpul terpilih
    if (haloRef.current) {
      const selNode = byId.get(selectedId);
      if (selNode && visibleNodeIds.has(selNode.id)) {
        haloRef.current.visible = true;
        haloRef.current.position.set(selNode.x, selNode.y, selNode.z);
        (haloRef.current.material as THREE.MeshBasicMaterial).color.set(
          getNodeColor(selNode.domain, dark),
        );
      } else {
        haloRef.current.visible = false;
      }
    }

    // Bangun ulang garis relasi (terpisah antara garis fokus vs latar & putus-putus untuk confusedWith)
    while (edgeGroup.children.length > 0) {
      const child = edgeGroup.children[0];
      edgeGroup.remove(child);
      if (child instanceof THREE.Line || child instanceof THREE.LineSegments) {
        child.geometry.dispose();
        const mat = child.material;
        if (Array.isArray(mat)) mat.forEach((mm) => mm.dispose());
        else mat.dispose();
      }
    }

    const colorHierarchy = new THREE.Color(dark ? "#7aa7ff" : "#003c80");
    const colorPart = new THREE.Color(dark ? "#fb923c" : "#b45309");
    const colorConfused = new THREE.Color(dark ? "#f87171" : "#dc2626");
    const colorRelated = new THREE.Color(dark ? "#64748b" : "#94a3b8");

    const focusPos: number[] = [];
    const focusCol: number[] = [];
    const dimPos: number[] = [];
    const dimCol: number[] = [];
    const confusedFocusPos: number[] = [];
    const confusedDimPos: number[] = [];

    let edgeCount = 0;
    for (const e of simEdges) {
      if (!edgeMatchesRel(e, relFilter)) continue;
      if (!visibleNodeIds.has(e.source) && !visibleNodeIds.has(e.target)) continue;
      edgeCount++;

      const isFocus = Boolean(focusId && (e.source === focusId || e.target === focusId));
      if (e.rel === "confusedWith") {
        const targetArr = isFocus ? confusedFocusPos : confusedDimPos;
        targetArr.push(e.a.x, e.a.y, e.a.z, e.b.x, e.b.y, e.b.z);
        continue;
      }

      const c =
        e.rel === "hasPart"
          ? colorPart
          : e.rel === "broader" || e.rel === "narrower"
            ? colorHierarchy
            : colorRelated;

      if (isFocus || !focusId) {
        focusPos.push(e.a.x, e.a.y, e.a.z, e.b.x, e.b.y, e.b.z);
        focusCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
      } else {
        dimPos.push(e.a.x, e.a.y, e.a.z, e.b.x, e.b.y, e.b.z);
        dimCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }

    const addSegments = (positions: number[], colors: number[], opacity: number) => {
      if (positions.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      const mat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      edgeGroup.add(new THREE.LineSegments(geo, mat));
    };

    const addDashedSegments = (positions: number[], color: THREE.Color, opacity: number) => {
      if (positions.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      const mat = new THREE.LineDashedMaterial({
        color,
        dashSize: 5,
        gapSize: 3.5,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.computeLineDistances();
      edgeGroup.add(lines);
    };

    addSegments(dimPos, dimCol, dark ? 0.14 : 0.12);
    addSegments(focusPos, focusCol, focusId ? 0.85 : 0.35);
    addDashedSegments(confusedDimPos, colorConfused, dark ? 0.18 : 0.15);
    addDashedSegments(confusedFocusPos, colorConfused, 0.9);

    onSummaryChange?.(`${visibleNodeIds.size} konsep · ${edgeCount} relasi`);
  }, [
    sceneVersion,
    simNodes,
    simEdges,
    byId,
    visibleNodeIds,
    selectedId,
    hoveredId,
    relFilter,
    themeTick,
    getNodeColor,
    onSummaryChange,
  ]);

  // Arahkan kamera lembut ke simpul yang baru dipilih (dari klik, pencarian, atau inspektor).
  const prevSelectedRef = useRef<string>(selectedId);
  useEffect(() => {
    if (prevSelectedRef.current === selectedId) return;
    prevSelectedRef.current = selectedId;
    const node = byId.get(selectedId);
    if (!node || !controlsRef.current) return;
    targetGoalRef.current = new THREE.Vector3(node.x, node.y, node.z);
  }, [selectedId, byId]);

  // Pas-kan kamera ulang saat grup berubah atau tombol reset ditekan.
  const prevFitRef = useRef(fitSignal);
  useEffect(() => {
    if (prevFitRef.current === fitSignal) return;
    prevFitRef.current = fitSignal;
    fitCamera(false);
  }, [fitSignal, fitCamera]);

  // Sinkronkan status native Fullscreen API dan tombol Escape untuk fallback layar penuh.
  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFs(document.fullscreenElement === wrapperRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!isViewportFs) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsViewportFs(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [isViewportFs]);

  const prevFsRef = useRef(isFullscreen);
  useEffect(() => {
    if (prevFsRef.current === isFullscreen) return;
    prevFsRef.current = isFullscreen;
    const id = window.requestAnimationFrame(() => fitCamera(false));
    return () => window.cancelAnimationFrame(id);
  }, [isFullscreen, fitCamera]);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement === wrapperRef.current) {
      try {
        await document.exitFullscreen();
      } catch {
        setIsNativeFs(false);
      }
      return;
    }
    if (isViewportFs) {
      setIsViewportFs(false);
      return;
    }
    const el = wrapperRef.current;
    if (el && typeof el.requestFullscreen === "function") {
      try {
        await el.requestFullscreen();
        return;
      } catch {
        // Fallback ke overlay layar penuh jika Fullscreen API dibatasi oleh webview/browser.
      }
    }
    setIsViewportFs(true);
  }, [isViewportFs]);

  const visibleList = useMemo(
    () => simNodes.filter((n) => visibleNodeIds.has(n.id)),
    [simNodes, visibleNodeIds],
  );
  const selectedLabel = byId.get(selectedId)?.label ?? "";

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      void toggleFullscreen();
      return;
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      zoomBy(0.84);
      return;
    }
    if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      zoomBy(1.18);
      return;
    }
    if (e.key === "0") {
      e.preventDefault();
      fitCamera(false);
      return;
    }
    const next = e.key === "ArrowRight" || e.key === "ArrowDown";
    const prev = e.key === "ArrowLeft" || e.key === "ArrowUp";
    if (!next && !prev) return;
    e.preventDefault();
    if (visibleList.length === 0) return;
    const idx = visibleList.findIndex((n) => n.id === selectedId);
    const step = next ? 1 : -1;
    const target = visibleList[(idx + step + visibleList.length) % visibleList.length];
    onSelect(target.id);
  };

  const inlineHeightClass = compact
    ? "h-[340px] sm:h-[400px]"
    : "h-[420px] sm:h-[560px]";

  if (webglError) {
    return (
      <div className={`flex ${inlineHeightClass} items-center justify-center p-6 text-center text-sm text-[var(--text-secondary)]`}>
        Graf 3D memerlukan dukungan WebGL pada peramban Anda. Gunakan tab Cari Standar, KBLI 2025,
        atau KBJI 2026 untuk menelusuri knowledge graph.
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      tabIndex={0}
      role="application"
      aria-label="Graf 3D konsep statistik BPS. Seret untuk memutar, gulir untuk zoom, panah kiri dan kanan memilih konsep, angka nol mengatur ulang kamera, tombol F untuk layar penuh."
      onKeyDown={onKeyDown}
      className={`${
        isViewportFs
          ? "fixed inset-0 z-50 h-dvh w-screen"
          : isNativeFs
            ? "relative isolate h-screen w-screen"
            : `relative isolate z-0 w-full ${inlineHeightClass}`
      } overflow-hidden bg-[var(--bg-surface)] select-none ${FOCUS}`}
    >
      <div
        aria-hidden={isSceneReady}
        className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          isSceneReady ? "opacity-0" : "opacity-100"
        }`}
      >
        <span className="rounded-[10px] bg-[var(--bg-elevated)]/80 px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]">
          Menyiapkan graf 3D...
        </span>
      </div>
      <div
        ref={containerRef}
        className={`h-full w-full transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          isSceneReady ? "opacity-100" : "opacity-0"
        }`}
      />
      <div
        ref={labelLayerRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-10 overflow-hidden transition-opacity duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          isSceneReady ? "opacity-100" : "opacity-0"
        }`}
      />

      {isFullscreen && selectedLabel && (
        <div className="pointer-events-none absolute left-4 top-4 z-20 max-w-[calc(100%-5rem)] rounded-[12px] bg-[var(--bg-elevated)]/90 px-4 py-2.5 backdrop-blur-md">
          <p className="text-[11px] font-medium text-[var(--text-secondary)]">Konsep terpilih</p>
          <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
            {selectedLabel}
          </p>
        </div>
      )}

      <div
        role="group"
        aria-label="Kontrol kamera graf 3D"
        className="absolute right-4 top-4 z-20 flex flex-col gap-2"
      >
        <button
          type="button"
          aria-pressed={isFullscreen}
          onClick={() => void toggleFullscreen()}
          aria-label={isFullscreen ? "Keluar layar penuh" : "Tampilkan layar penuh"}
          title={isFullscreen ? "Keluar layar penuh (Esc)" : "Layar penuh (F)"}
          className={`${BTN_NEUTRAL_BORDERLESS} w-11 !px-0`}
        >
          {isFullscreen ? (
            <Minimize2 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => zoomBy(0.82)}
          aria-label="Perbesar"
          className={`${BTN_NEUTRAL_BORDERLESS} w-11 !px-0 text-base`}
        >
          +
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1.22)}
          aria-label="Perkecil"
          className={`${BTN_NEUTRAL_BORDERLESS} w-11 !px-0 text-base`}
        >
          -
        </button>
        <button
          type="button"
          onClick={() => fitCamera(false)}
          aria-label="Pas-kan kamera graf 3D"
          className={`${BTN_NEUTRAL_BORDERLESS} w-11 !px-0`}
        >
          Pas
        </button>
        <button
          type="button"
          aria-pressed={autoRotate}
          onClick={() => setAutoRotate((v) => !v)}
          aria-label={autoRotate ? "Jeda rotasi otomatis" : "Putar graf otomatis"}
          title={autoRotate ? "Jeda rotasi otomatis" : "Putar graf otomatis"}
          className={`${BTN_NEUTRAL_BORDERLESS} w-11 !px-0`}
        >
          {autoRotate ? (
            <Pause className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <p className="pointer-events-none absolute bottom-3 left-4 z-20 hidden rounded-[8px] bg-[var(--bg-surface)]/80 px-2.5 py-1 text-[11px] text-[var(--text-secondary)] backdrop-blur-sm sm:block">
        {isFullscreen
          ? "Seret untuk memutar · Gulir untuk zoom · Tekan Esc untuk keluar layar penuh"
          : "Seret untuk memutar · Gulir untuk zoom · Klik simpul untuk detail"}
      </p>
    </div>
  );
}
