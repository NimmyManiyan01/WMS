import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { EnvironmentLayout } from "./environmentLayout";

const COLORS: Record<EnvironmentLayout["kind"], string> = {
  office: "#6d8991",
  assembly: "#558c85",
  receiving: "#bd8254",
  "raw-storage": "#648c9c",
  supplier: "#958263",
  gate: "#ad5d53",
  "finished-storage": "#947b58",
  dispatch: "#557aa1",
};

function WallSegment({ position, size }: { position: [number, number, number]; size: [number, number, number] }) {
  return (
    <mesh position={position} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color="#c7d3cf" roughness={0.8} />
    </mesh>
  );
}

export function EnvironmentBlock({ environment, showDetails }: { environment: EnvironmentLayout; showDetails: boolean }) {
  const [width, height, depth] = environment.dimensions;
  const [x, , z] = environment.center;
  const wallHeight = Math.min(height * 0.62, 6);
  const wallThickness = 0.28;
  const doorWidth = environment.kind === "gate" ? 7 : 5;
  const side = environment.entrances[0]!.position;
  const entryAxis: "x" | "z" = side[0] !== x ? "x" : "z";
  const entryDirection = entryAxis === "x" ? Math.sign(side[0] - x) : Math.sign(side[2] - z);
  const color = COLORS[environment.kind];
  const floorColor = environment.kind === "raw-storage" ? "#9aaab0" : environment.kind === "finished-storage" ? "#c6b596" : "#737f80";
  const labelTexture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "rgba(8, 16, 20, 0.9)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "rgba(195, 220, 220, 0.75)";
    context.lineWidth = 4;
    context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
    context.fillStyle = "#f2f7f5";
    context.font = "700 100px Segoe UI, Arial, sans-serif";
    context.fillText(environment.id, 18, 106, canvas.width - 36);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [environment]);
  useEffect(() => () => labelTexture?.dispose(), [labelTexture]);
  const walls: { position: [number, number, number]; size: [number, number, number] }[] = [];
  if (entryAxis === "x") {
    const entryX = entryDirection * width / 2;
    const oppositeX = -entryX;
    const segmentLength = (depth - doorWidth) / 2 - wallThickness / 2;
    for (const sign of [-1, 1]) {
      walls.push({ position: [entryX, wallHeight / 2, sign * (doorWidth / 2 + (depth - doorWidth) / 4)], size: [wallThickness, wallHeight, segmentLength] });
    }
    walls.push({ position: [oppositeX, wallHeight / 2, 0], size: [wallThickness, wallHeight, depth - 2 * wallThickness] });
    for (const sign of [-1, 1]) {
      walls.push({ position: [0, wallHeight / 2, sign * depth / 2], size: [width - 2 * wallThickness, wallHeight, wallThickness] });
    }
  } else {
    const entryZ = entryDirection * depth / 2;
    const oppositeZ = -entryZ;
    const segmentLength = (width - doorWidth) / 2 - wallThickness / 2;
    for (const sign of [-1, 1]) {
      walls.push({ position: [sign * (doorWidth / 2 + (width - doorWidth) / 4), wallHeight / 2, entryZ], size: [segmentLength, wallHeight, wallThickness] });
    }
    walls.push({ position: [0, wallHeight / 2, oppositeZ], size: [width - 2 * wallThickness, wallHeight, wallThickness] });
    for (const sign of [-1, 1]) {
      walls.push({ position: [sign * width / 2, wallHeight / 2, 0], size: [wallThickness, wallHeight, depth - 2 * wallThickness] });
    }
  }

  return (
    <group position={[x, 0, z]} rotation={[0, environment.rotationY, 0]}>
      <mesh position={[0, -0.12, 0]} receiveShadow>
        <boxGeometry args={[width, 0.24, depth]} />
        <meshStandardMaterial color={floorColor} roughness={0.92} />
      </mesh>
      {walls.map((wall, index) => <WallSegment key={index} {...wall} />)}

      {environment.kind === "raw-storage" || environment.kind === "finished-storage" ? (
        <group>
          {[-1, 1].map((row) => (
            <group key={row} position={[0, 0, row * 5]}>
              {[-10, -5, 0, 5, 10].map((rackX) => (
                <group key={rackX} position={[rackX, 0, 0]}>
                  <mesh position={[0, 2.1, 0]} castShadow receiveShadow>
                    <boxGeometry args={[2.2, 4.2, 1.1]} />
                    <meshStandardMaterial color={environment.kind === "raw-storage" ? "#315f72" : "#7c623b"} metalness={0.48} roughness={0.46} />
                  </mesh>
                  {[0.9, 2.05, 3.2].map((shelfY) => (
                    <mesh key={shelfY} position={[0, shelfY, 0]}>
                      <boxGeometry args={[2.4, 0.08, 1.25]} />
                      <meshStandardMaterial color="#df8c3d" metalness={0.35} roughness={0.48} />
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          ))}
          <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[4.2, depth - 2]} />
            <meshStandardMaterial color="#d8d5c7" roughness={0.85} />
          </mesh>
        </group>
      ) : null}

      {environment.kind === "receiving" || environment.kind === "dispatch" ? (
        <group>
          {[-1, 1].map((lane) => (
            <group key={lane} position={[lane * (width * 0.23), 0, 0]}>
              <mesh position={[0, 0.36, -depth * 0.16]} castShadow receiveShadow>
                <boxGeometry args={[width * 0.23, 0.72, 4.2]} />
                <meshStandardMaterial color="#394b55" roughness={0.8} />
              </mesh>
              <mesh position={[0, 0.75, -depth * 0.16]}>
                <boxGeometry args={[width * 0.2, 0.06, 1.4]} />
                <meshStandardMaterial color="#e4a947" metalness={0.55} roughness={0.4} />
              </mesh>
            </group>
          ))}
          <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[4.2, depth - 2]} />
            <meshStandardMaterial color="#e4b84e" roughness={0.85} />
          </mesh>
        </group>
      ) : null}

      {environment.kind === "assembly" ? (
        <group>
          {[-7, 0, 7].map((lineX) => (
            <group key={lineX} position={[lineX, 0, 0]}>
              <mesh position={[0, 0.85, 0]} castShadow>
                <boxGeometry args={[1.5, 0.28, depth * 0.64]} />
                <meshStandardMaterial color="#344d55" metalness={0.5} roughness={0.48} />
              </mesh>
              {[-7, 0, 7].map((stationZ) => (
                <mesh key={stationZ} position={[0, 1.5, stationZ]} castShadow>
                  <boxGeometry args={[2.2, 1, 1.7]} />
                  <meshStandardMaterial color="#5b8b82" metalness={0.4} roughness={0.52} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      ) : null}

      {environment.kind === "office" ? (
        <group>
          {[-3, 3].map((deskX) => (
            <group key={deskX} position={[deskX, 0, 0]}>
              <mesh position={[0, 0.9, 0]} castShadow>
                <boxGeometry args={[3.6, 0.18, 1.8]} />
                <meshStandardMaterial color="#77634e" roughness={0.76} />
              </mesh>
              <mesh position={[0, 1.45, -0.5]}>
                <boxGeometry args={[1.6, 0.8, 0.08]} />
                <meshStandardMaterial color="#25353b" metalness={0.35} roughness={0.44} />
              </mesh>
            </group>
          ))}
        </group>
      ) : null}

      {environment.kind === "supplier" ? (
        <group position={[0, 0, -3]}>
          {[-5, 0, 5].map((x) => (
            <mesh key={x} position={[x, 0.8, 0]} castShadow>
              <boxGeometry args={[4, 1.6, 4]} />
              <meshStandardMaterial color="#9b815a" roughness={0.85} />
            </mesh>
          ))}
          <mesh position={[0, 0.06, 7]}>
            <boxGeometry args={[17, 0.08, 0.18]} />
            <meshStandardMaterial color="#e6b94b" />
          </mesh>
        </group>
      ) : null}

      {environment.kind === "gate" ? (
        <group>
          <mesh position={[0, 0.05, 0]}>
            <boxGeometry args={[doorWidth + 4, 0.12, 1.3]} />
            <meshStandardMaterial color="#e5c260" roughness={0.72} />
          </mesh>
          <mesh position={[0, 1.1, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.09, 0.09, doorWidth, 8]} />
            <meshStandardMaterial color="#d9dee0" metalness={0.55} roughness={0.38} />
          </mesh>
        </group>
      ) : null}

      {showDetails && labelTexture && (
        <sprite position={[0, wallHeight + 1.8, 0]} scale={[12, 4, 1]} renderOrder={10}>
          <spriteMaterial map={labelTexture} transparent depthTest={false} />
        </sprite>
      )}
    </group>
  );
}
