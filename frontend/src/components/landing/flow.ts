// Warehub 360 campus story: buildings, cast and the 18-scene business flow.
// Units are metres-ish; x runs east, z runs south. Scene 0 is the opening shot.
// Textures and sky: Poly Haven (polyhaven.com), CC0 — see public/textures/LICENSE-polyhaven-CC0.txt.

export type BuildingKey =
  "procurement" | "assembly" | "warehouse" | "manager" | "finance" | "supplier" | "gate";

export interface Building {
  name: string;
  team: string;
  kind: "office" | "tower" | "warehouse" | "factory" | "gate";
  pos: [number, number]; // centre x, z
  size: [number, number, number]; // width (x), height, depth (z)
  h: number; // label height
  rot?: number; // yaw of the building (front faces +z when 0)
  color: string;
  head: Outfit; // team head
  crew: Outfit[]; // other team members
  stand: [number, number, number]; // where the team stands: x, z, facing yaw
}

/** Clothing for the people on campus. */
export type Outfit = "suit" | "suit-grey" | "shirt" | "shirt-blue" | "vest" | "guard";

export const BUILDINGS: Record<BuildingKey, Building> = {
  procurement: {
    name: "PROCUREMENT",
    team: "Procurement team",
    kind: "office",
    pos: [-56, -12],
    size: [18, 14, 10],
    h: 14,
    color: "#38bdf8",
    head: "suit",
    crew: ["shirt-blue", "suit-grey", "shirt"],
    stand: [-56, -1.5, 0],
  },
  assembly: {
    name: "ASSEMBLY",
    team: "Assembly team",
    kind: "factory",
    pos: [-30, -46],
    size: [16, 11, 18],
    h: 11,
    color: "#f59e0b",
    head: "vest",
    crew: ["vest", "vest", "shirt-blue"],
    stand: [-35, -33, 0],
  },
  warehouse: {
    name: "WAREHOUSE",
    team: "Warehouse team",
    kind: "warehouse",
    pos: [15.5, -19.7],
    size: [32, 10, 30.7],
    h: 10,
    color: "#22d3ee",
    head: "vest",
    crew: ["vest", "shirt-blue"],
    stand: [3, -1.6, 0.3],
  },
  manager: {
    name: "MANAGER",
    team: "Management",
    kind: "tower",
    pos: [-92, -30],
    size: [10, 30, 10],
    h: 30,
    color: "#a78bfa",
    head: "suit-grey",
    crew: ["suit"],
    stand: [-92, -21.5, 0],
  },
  finance: {
    name: "FINANCE",
    team: "Finance team",
    kind: "office",
    pos: [-74, 40],
    size: [14, 11, 9],
    h: 11,
    rot: Math.PI,
    color: "#34d399",
    head: "suit",
    crew: ["shirt", "suit-grey"],
    stand: [-74, 32, Math.PI],
  },
  supplier: {
    name: "SUPPLIER",
    team: "Supplier",
    kind: "factory",
    pos: [100, -18],
    size: [16, 10, 10],
    h: 10,
    color: "#f472b6",
    head: "shirt-blue",
    crew: ["vest", "vest", "shirt"],
    stand: [105, -8, 0],
  },
  gate: {
    name: "SECURITY GATE",
    team: "Security",
    kind: "gate",
    pos: [31, 9],
    size: [3, 3.2, 3],
    h: 6,
    color: "#fbbf24",
    head: "guard",
    crew: [],
    stand: [26.6, 15.8, -0.6],
  },
};

export interface Scene {
  short: string;
  title: string;
  text: string;
  from: BuildingKey;
  to: BuildingKey;
  doc?: string; // a document flies from the `from` head to the `to` head
  notify?: BuildingKey; // also notified: a second, lighter arc from the `from` head
  route: string;
  line: [BuildingKey, string]; // opening dialogue: speaker, words
  reply?: [BuildingKey, string]; // answer near the end of the scene
  focus?: [number, number, number, number]; // camera target x, y, z and distance (non-document scenes)
}

export const SPEAKER: Record<BuildingKey, string> = {
  procurement: "PROCUREMENT HEAD",
  assembly: "ASSEMBLY HEAD",
  warehouse: "WAREHOUSE HEAD",
  manager: "MANAGER",
  finance: "FINANCE MANAGER",
  supplier: "SUPPLIER",
  gate: "SECURITY GUARD",
};

export const PHASES = [
  { name: "PLANNING & REQUISITION", from: 1, to: 4 },
  { name: "SOURCING & PROCUREMENT", from: 5, to: 9 },
  { name: "INBOUND & WAREHOUSE", from: 10, to: 14 },
  { name: "PRODUCTION & DISPATCH", from: 15, to: 18 },
];

export const SCENE_SECONDS = 7;

export const SCENES: Scene[] = [
  {
    short: "OPENING",
    title: "WAREHUB 360 CAMPUS",
    text: "Every team, building and vehicle in one live digital twin.",
    from: "warehouse",
    to: "warehouse",
    route: "/login",
    line: [
      "warehouse",
      "Welcome to Warehub 360 — let's follow one order from request to gate exit!",
    ],
    focus: [-22, 0, -4, 200],
  },
  {
    short: "FG REQUEST",
    title: "FINISHED GOODS REQUEST",
    text: "The procurement team head sends a finished goods request to the assembly building.",
    from: "procurement",
    to: "assembly",
    doc: "FG REQUEST",
    route: "/procurement/finished-goods",
    line: [
      "procurement",
      "Assembly team! We need 500 pump units — here's the finished goods request!",
    ],
    reply: ["assembly", "Got it, we're on it!"],
  },
  {
    short: "BOM",
    title: "BILL OF MATERIALS",
    text: "The assembly head creates the BOM for the finished good and sends it to the warehouse.",
    from: "assembly",
    to: "warehouse",
    doc: "BOM",
    route: "/assembly-material-requirements",
    line: ["assembly", "BOM is ready! Warehouse, check which parts we have."],
    reply: ["warehouse", "Checking stock now!"],
  },
  {
    short: "MATERIAL REQ",
    title: "MATERIAL REQUEST",
    text: "The warehouse head raises a material request to procurement for the parts the build still needs.",
    from: "warehouse",
    to: "procurement",
    doc: "MATERIAL REQUEST",
    route: "/warehouse/material-requests",
    line: ["warehouse", "We're short on parts — raising a material request to procurement!"],
    reply: ["procurement", "Request received!"],
  },
  {
    short: "APPROVAL",
    title: "MANAGER APPROVAL",
    text: "Procurement forwards the material request to the manager's building for approval.",
    from: "procurement",
    to: "manager",
    doc: "APPROVAL",
    route: "/manager-dashboard",
    line: ["procurement", "Manager, this material request needs your approval."],
    reply: ["manager", "Approved — go ahead!"],
  },
  {
    short: "RFQ",
    title: "REQUEST FOR QUOTATION",
    text: "Once approved, the procurement team prepares the RFQ and sends it to the supplier.",
    from: "procurement",
    to: "supplier",
    doc: "RFQ",
    route: "/procurement/rfqs",
    line: ["procurement", "Sending the RFQ to our supplier!"],
    reply: ["supplier", "RFQ received — quoting now!"],
  },
  {
    short: "QUOTE & BILL",
    title: "QUOTATION & BILL",
    text: "The supplier sends back its quotation and bill against the RFQ.",
    from: "supplier",
    to: "procurement",
    doc: "QUOTATION",
    route: "/procurement/quotations",
    line: ["supplier", "Here's our quotation and the bill!"],
    reply: ["procurement", "Thanks — comparing the bids!"],
  },
  {
    short: "BID COMPARE",
    title: "BID COMPARISON TO FINANCE",
    text: "Procurement compares the bids and sends the recommendation to the finance manager's building.",
    from: "procurement",
    to: "finance",
    doc: "BID COMPARISON",
    route: "/finance/approvals",
    line: ["procurement", "Best bid found! Finance, please review."],
    reply: ["finance", "Budget approved!"],
  },
  {
    short: "PURCHASE ORDER",
    title: "PURCHASE ORDER TO SUPPLIER",
    text: "With finance approval, procurement sends the purchase order to the supplier.",
    from: "procurement",
    to: "supplier",
    doc: "PURCHASE ORDER",
    route: "/procurement/purchase-orders",
    line: ["procurement", "Purchase order released!"],
    reply: ["supplier", "We'll ship right away!"],
  },
  {
    short: "ASN",
    title: "ADVANCE SHIPPING NOTICE",
    text: "The supplier creates the ASN and sends it to the procurement team, and the warehouse is notified of the inbound truck so it can plan the dock.",
    from: "supplier",
    to: "procurement",
    doc: "ASN",
    notify: "warehouse",
    route: "/procurement/asns",
    line: ["supplier", "Truck loaded — ASN sent to procurement!"],
    reply: ["warehouse", "ASN notification received — dock 2 is ready!"],
  },
  {
    short: "GATE ENTRY",
    title: "TRUCK ARRIVES AT THE GATE",
    text: "Security verifies the truck, driver and ASN, issues a unique gate entry ID and lets it in.",
    from: "gate",
    to: "gate",
    route: "/gate-entry",
    line: ["gate", "Truck EN-4012 — driver and ASN verified."],
    reply: ["gate", "Entry ID GE-26-04012 issued — gate opening!"],
    focus: [31, 2, 10, 32],
  },
  {
    short: "DOCK",
    title: "DOCK ALLOCATION",
    text: "The warehouse allocates a free dock and the truck reverses into the bay.",
    from: "warehouse",
    to: "warehouse",
    route: "/dock-management",
    line: ["warehouse", "Bay 2 is free — back it in!"],
    focus: [14, 1.5, 2, 42],
  },
  {
    short: "GRN",
    title: "GOODS RECEIPT NOTE",
    text: "Goods are unloaded and checked against the ASN, pass quality inspection, and every raw material pallet gets its own QR label before the GRN is posted.",
    from: "warehouse",
    to: "warehouse",
    route: "/grn",
    line: ["warehouse", "Unloading… all 48 pallets match the ASN and pass QC."],
    reply: ["warehouse", "Raw material QR labels printed — GRN posted!"],
    focus: [16, 1.2, -5.8, 24],
  },
  {
    short: "DOCK RELEASE",
    title: "LOCATION QR & PUTAWAY TASK",
    text: "The dock is released and the truck leaves. A location QR label is printed and pasted on the pallet under its GRN label, and a putaway task is assigned to rack A2-04.",
    from: "warehouse",
    to: "warehouse",
    route: "/putaway-tasks",
    line: ["warehouse", "Location A2-04 labelled — putaway task assigned!"],
    focus: [11, 1.1, -5.4, 20],
  },
  {
    short: "PUTAWAY",
    title: "FORKLIFT PUTAWAY TO RACKS",
    text: "A forklift picks up the pallet, scans the location QR and stores it in the raw material rack.",
    from: "warehouse",
    to: "warehouse",
    route: "/inventory",
    line: ["warehouse", "Pallet going up to rack A2-04!"],
    reply: ["warehouse", "Location scanned — stored and synced!"],
    focus: [13, 2.2, -8.6, 26],
  },
  {
    short: "ASSEMBLY",
    title: "ASSEMBLY",
    text: "Materials are issued from the warehouse and the production line in the assembly building builds the finished goods.",
    from: "warehouse",
    to: "assembly",
    doc: "MATERIAL ISSUE",
    route: "/assembly-dashboard",
    line: ["warehouse", "Materials issued to assembly!"],
    reply: ["assembly", "Line 1 is running — let's build!"],
    focus: [2, 2, -11, 38],
  },
  {
    short: "FG STORE",
    title: "FINISHED GOODS QR & FG STORE",
    text: "Each finished good gets its own QR label at the end of the line, then goes to the finished goods store, kept separate from raw material.",
    from: "assembly",
    to: "warehouse",
    doc: "FINISHED GOODS",
    route: "/warehouse/finished-goods-store",
    line: ["assembly", "500 pumps built and QR-labelled — sending them over!"],
    reply: ["warehouse", "Stored in the FG zone, apart from raw material!"],
    focus: [3, 2, -10, 36],
  },
  {
    short: "DISPATCH",
    title: "DISPATCH",
    text: "Finished goods are picked from the FG store, packed and loaded onto the outbound truck at the dock.",
    from: "warehouse",
    to: "warehouse",
    route: "/dispatch",
    line: ["warehouse", "Outbound truck at bay 3 — start loading!"],
    focus: [19, 1, -20, 40],
  },
  {
    short: "GATE EXIT",
    title: "GATE EXIT",
    text: "Security verifies the gate pass, records a unique gate exit ID and the loaded vehicle leaves the campus.",
    from: "gate",
    to: "gate",
    route: "/vehicle-exit",
    line: ["gate", "Gate pass verified."],
    reply: ["gate", "Exit ID GX-26-04012 logged — safe travels!"],
    focus: [31, 2, 10, 32],
  },
];

export const phaseOf = (i: number) => PHASES.find((p) => i >= p.from && i <= p.to);
