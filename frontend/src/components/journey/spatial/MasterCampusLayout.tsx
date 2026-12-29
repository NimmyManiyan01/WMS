import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useThree } from "@react-three/fiber";
import { Grid, OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { ENVIRONMENT_LAYOUTS, SITE_BOUNDS } from "./environmentLayout";
import { EnvironmentBlock } from "./EnvironmentBlock";

export type PreviewView = "isometric" | "top" | "operations" | "offices";

function GroundAndRoads() {
  const [minX, , minZ] = SITE_BOUNDS.min;
  const [maxX, , maxZ] = SITE_BOUNDS.max;
  const roadLength = maxZ - minZ - 10;
  const roadMidZ = (minZ + maxZ) / 2;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(minX + maxX) / 2, -0.36, roadMidZ]} receiveShadow>
        <planeGeometry args={[maxX - minX, maxZ - minZ]} />
        <meshStandardMaterial color="#535f60" roughness={0.96} />
      </mesh>
      <mesh position={[0, -0.2, roadMidZ]} receiveShadow>
        <boxGeometry args={[8, 0.08, roadLength]} />
        <meshStandardMaterial color="#303b40" roughness={0.9} />
      </mesh>
      <mesh position={[0, -0.145, roadMidZ]}>
        <boxGeometry args={[0.16, 0.02, roadLength - 3]} />
        <meshStandardMaterial color="#e7d895" roughness={0.8} />
      </mesh>
      <mesh position={[35, -0.21, 86]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <boxGeometry args={[4.5, 0.08, 62]} />
        <meshStandardMaterial color="#303b40" roughness={0.9} />
      </mesh>
      <Grid position={[0, -0.32, 17]} args={[150, 215]} cellSize={5} cellThickness={0.35} cellColor="#93a0a1" sectionSize={25} sectionThickness={0.7} sectionColor="#cad2d1" fadeDistance={260} fadeStrength={1.2} infiniteGrid={false} />
    </group>
  );
}

function CampusCamera({ view }: { view: PreviewView }) {
  const { camera } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const operationTarget = useMemo(() => new THREE.Vector3(0, 0, 36), []);
  const officeTarget = useMemo(() => new THREE.Vector3(-9, 0, -39), []);

  useEffect(() => {
    let target = new THREE.Vector3(0, 0, 17);
    let position = new THREE.Vector3(160, 190, 190);
    if (view === "top") position = new THREE.Vector3(0, 280, 0.01);
    if (view === "operations") {
      target = operationTarget;
      position = new THREE.Vector3(130, 145, 160);
    }
    if (view === "offices") {
      target = officeTarget;
      position = officeTarget.clone().add(new THREE.Vector3(125, 125, 150));
    }
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    if (controls.current) {
      controls.current.target.copy(target);
      controls.current.update();
    }
  }, [camera, officeTarget, operationTarget, view]);

  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} minPolarAngle={0.05} maxPolarAngle={Math.PI / 2.05} minDistance={45} maxDistance={420} />;
}

export function MasterCampusLayout({ view }: { view: PreviewView }) {
  return (
    <Canvas
      shadows="basic"
      dpr={[1, 1.5]}
      camera={{ position: [160, 190, 190], fov: 48, near: 0.1, far: 650 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onCreated={({ gl }) => gl.setClearColor("#172329")}
    >
      <ambientLight intensity={0.65} />
      <hemisphereLight args={["#dceaf0", "#42514c", 1.15]} />
      <directionalLight position={[-80, 130, 45]} intensity={2.1} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-150} shadow-camera-right={150} shadow-camera-top={180} shadow-camera-bottom={-180} shadow-bias={-0.00015} />
      <GroundAndRoads />
      {ENVIRONMENT_LAYOUTS.map((environment) => (
        <EnvironmentBlock key={environment.id} environment={environment} showDetails />
      ))}
      <CampusCamera view={view} />
    </Canvas>
  );
}
