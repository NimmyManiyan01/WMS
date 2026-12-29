import { createRoot, type Root } from "react-dom/client";
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

interface JourneyHtmlProps {
  children: ReactNode;
  position?: [number, number, number];
  center?: boolean;
  distanceFactor?: number;
  zIndexRange?: [number, number];
}

/**
 * Journey-only DOM labels using Drei Html positioning. Drei's Html unmounts
 * its nested ReactDOM root synchronously in a layout-effect cleanup. TanStack
 * Start's development StrictMode replays that cleanup during the parent
 * commit, so defer the nested-root teardown until the commit has completed.
 */
export function JourneyHtml({
  children,
  position,
  center = false,
  distanceFactor,
  zIndexRange = [16777271, 0],
}: JourneyHtmlProps) {
  const { camera, gl, size } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const rootRef = useRef<Root | null>(null);
  const cleanupVersion = useRef(0);
  const element = useMemo(() => document.createElement("div"), []);
  const target = gl.domElement.parentElement;
  const objectPosition = useMemo(() => new THREE.Vector3(), []);
  const cameraPosition = useMemo(() => new THREE.Vector3(), []);
  const cameraDirection = useMemo(() => new THREE.Vector3(), []);
  const projectedPosition = useMemo(() => new THREE.Vector3(), []);

  useLayoutEffect(() => {
    if (!target) return;

    cleanupVersion.current += 1;
    const root = rootRef.current ?? createRoot(element);
    rootRef.current = root;

    element.style.cssText =
      "position:absolute;top:0;left:0;transform-origin:0 0;pointer-events:none;";
    target.appendChild(element);

    return () => {
      if (element.parentElement === target) target.removeChild(element);

      const version = ++cleanupVersion.current;
      queueMicrotask(() => {
        if (version !== cleanupVersion.current || rootRef.current !== root) return;
        root.unmount();
        rootRef.current = null;
      });
    };
  }, [element, target]);

  useLayoutEffect(() => {
    rootRef.current?.render(
      <div
        style={{
          position: "absolute",
          transform: center ? "translate3d(-50%,-50%,0)" : "none",
          pointerEvents: "auto",
        }}
      >
        {children}
      </div>,
    );
  });

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;

    camera.updateMatrixWorld();
    group.updateWorldMatrix(true, false);
    objectPosition.setFromMatrixPosition(group.matrixWorld);
    cameraPosition.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(cameraDirection);

    const behindCamera = objectPosition
      .clone()
      .sub(cameraPosition)
      .angleTo(cameraDirection) > Math.PI / 2;
    element.style.display = behindCamera ? "none" : "block";

    projectedPosition.copy(objectPosition).project(camera);
    const x = projectedPosition.x * (size.width / 2) + size.width / 2;
    const y = -projectedPosition.y * (size.height / 2) + size.height / 2;
    const distance = objectPosition.distanceTo(cameraPosition);
    const scale =
      distanceFactor === undefined
        ? 1
        : camera instanceof THREE.OrthographicCamera
          ? camera.zoom * distanceFactor
          : camera instanceof THREE.PerspectiveCamera
            ? distanceFactor /
              (2 * Math.tan((camera.fov * Math.PI) / 360) * distance)
            : 1;
    const [nearZ, farZ] = zIndexRange;
    const zFactor = (farZ - nearZ) / (camera.far - camera.near);
    const zIndex = zFactor * distance + farZ - zFactor * camera.far;

    element.style.zIndex = String(Math.round(zIndex));
    element.style.transform = `translate3d(${x}px,${y}px,0) scale(${scale})`;
  });

  return <group ref={groupRef} position={position} />;
}
