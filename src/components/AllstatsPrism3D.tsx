"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  ALLSTATS_PRISM_PIECES,
  ALLSTATS_PRISM_VIEWBOX,
  AllstatsMark,
  type AllstatsPrismPiece,
} from "./AllstatsBrandIcons";

export { ALLSTATS_PRISM_PIECES, ALLSTATS_PRISM_VIEWBOX };

const VIEWBOX_CX = ALLSTATS_PRISM_VIEWBOX.width / 2;
const VIEWBOX_CY = ALLSTATS_PRISM_VIEWBOX.height / 2;
const LOGO_SCALE = 0.15;

export interface CenteredPrismGeometryData {
  color: string;
  centerX: number;
  centerY: number;
  localPoints: Array<[number, number]>;
}

/** Converts SVG viewBox coordinates into centered Three.js XY coordinates. */
export function buildCenteredPrismPieces(
  pieces: ReadonlyArray<AllstatsPrismPiece> = ALLSTATS_PRISM_PIECES,
): CenteredPrismGeometryData[] {
  return pieces.map((piece) => {
    const worldPoints = piece.points.map(
      ([x, y]) => [(x - VIEWBOX_CX) * LOGO_SCALE, (VIEWBOX_CY - y) * LOGO_SCALE] as const,
    );
    const centerX = worldPoints.reduce((sum, [x]) => sum + x, 0) / worldPoints.length;
    const centerY = worldPoints.reduce((sum, [, y]) => sum + y, 0) / worldPoints.length;
    return {
      color: piece.color,
      centerX,
      centerY,
      localPoints: worldPoints.map(([x, y]) => [x - centerX, y - centerY]),
    };
  });
}

interface AllstatsPrism3DProps {
  /** Square canvas size in CSS pixels. */
  size?: number;
  className?: string;
  /** Subtle tempo boost when active agent work is deeper in the pipeline. */
  speed?: number;
}

/**
 * Lightweight Three.js extruded 3D prism animation built from AllstatsMark.
 * Falls back cleanly to the static SVG mark when WebGL is unavailable or lost.
 */
export function AllstatsPrism3D({
  size = 44,
  className = "",
  speed = 1,
}: AllstatsPrism3DProps) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef(speed);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    // Supersample backing buffer so thin isometric gaps stay razor-sharp even on 1x displays
    const dpr = window.devicePixelRatio || 1;
    const renderScale = Math.min(Math.max(dpr * 2, 4), 6);
    renderer.setPixelRatio(renderScale);
    renderer.setSize(size, size, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const canvas = renderer.domElement;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    canvas.style.display = "block";
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    camera.position.set(0, 0, 4.85);

    // Stronger key-vs-fill contrast keeps front, bevel, and side planes crisp
    const ambient = new THREE.AmbientLight(0xffffff, 0.55);
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 0.65);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(3.2, 4.2, 4.8);
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rimLight.position.set(-3.5, -2.0, -2.5);
    scene.add(ambient, hemi, keyLight, rimLight);

    const prismGroup = new THREE.Group();
    scene.add(prismGroup);

    const extrudeDepth = 0.28;
    const bevelThickness = 0.022;
    const centeredPieces = buildCenteredPrismPieces();
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.MeshStandardMaterial[] = [];
    const plateEntries: Array<{
      mesh: THREE.Mesh;
      baseY: number;
      phase: number;
    }> = [];

    centeredPieces.forEach((piece, idx) => {
      const shape = new THREE.Shape();
      piece.localPoints.forEach(([x, y], pIdx) => {
        if (pIdx === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();

      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: extrudeDepth,
        bevelEnabled: true,
        bevelThickness,
        bevelSize: 0.012,
        bevelSegments: 1,
        curveSegments: 1,
      });
      geometry.translate(0, 0, -extrudeDepth / 2);

      const baseColor = new THREE.Color(piece.color);
      const material = new THREE.MeshStandardMaterial({
        color: baseColor,
        emissive: baseColor,
        emissiveIntensity: 0.08,
        roughness: 0.34,
        metalness: 0.08,
        flatShading: true,
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(piece.centerX, piece.centerY, 0);
      prismGroup.add(mesh);

      geometries.push(geometry);
      materials.push(material);
      plateEntries.push({
        mesh,
        baseY: piece.centerY,
        phase: idx * 0.72,
      });
    });

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;
    let disposed = false;
    let contextLost = false;
    let rafId = 0;
    let elapsed = 0;
    let lastTime = performance.now();

    const applyStaticPose = () => {
      prismGroup.rotation.set(0.18, -0.34, 0);
      prismGroup.position.set(0, 0, 0);
      plateEntries.forEach(({ mesh, baseY }, idx) => {
        mesh.position.y = baseY;
        mesh.position.z = 0;
        materials[idx].emissiveIntensity = 0.1;
      });
      renderer.render(scene, camera);
    };

    const tick = (now: number) => {
      if (disposed || contextLost || reduceMotion || document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt * Math.max(0.5, speedRef.current);

      // Slow continuous prism rotation with subtle breathing tilt
      prismGroup.rotation.y = elapsed * 1.15 + Math.sin(elapsed * 1.15) * 0.22;
      prismGroup.rotation.x = Math.sin(elapsed * 0.95) * 0.22 + 0.14;
      prismGroup.position.y = Math.sin(elapsed * 1.8) * 0.03;

      // Staggered Z-depth wave and emissive pulse across the 5 plates
      plateEntries.forEach(({ mesh, baseY, phase }, idx) => {
        const wave = Math.sin(elapsed * 2.8 - phase);
        mesh.position.z = wave * 0.15;
        mesh.position.y = baseY + Math.cos(elapsed * 2.1 - phase) * 0.035;
        materials[idx].emissiveIntensity = 0.06 + (wave * 0.5 + 0.5) * 0.16;
      });

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (disposed || contextLost || reduceMotion || document.hidden || rafId !== 0) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };

    const handleMotionChange = (evt: MediaQueryListEvent) => {
      reduceMotion = evt.matches;
      if (reduceMotion) {
        stopLoop();
        applyStaticPose();
      } else {
        startLoop();
      }
    };

    const handleContextLost = (evt: Event) => {
      evt.preventDefault();
      contextLost = true;
      stopLoop();
      setWebglUnavailable(true);
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    document.addEventListener("visibilitychange", handleVisibility);
    motionQuery.addEventListener("change", handleMotionChange);

    if (reduceMotion) applyStaticPose();
    else startLoop();

    return () => {
      disposed = true;
      stopLoop();
      canvas.removeEventListener("webglcontextlost", handleContextLost, false);
      document.removeEventListener("visibilitychange", handleVisibility);
      motionQuery.removeEventListener("change", handleMotionChange);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      canvas.remove();
    };
  }, [size]);

  if (webglUnavailable) {
    return (
      <span className={`inline-flex items-center justify-center ${className}`} aria-hidden="true">
        <AllstatsMark className="h-6 w-auto" />
      </span>
    );
  }

  return (
    <span
      ref={hostRef}
      className={`inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    />
  );
}
