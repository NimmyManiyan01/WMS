// Warehub 360 campus story: buildings, cast and the 18-scene business flow.
// Units are metres-ish; x runs east, z runs south. Scene 0 is the opening shot.
// Textures and sky: Poly Haven (polyhaven.com), CC0 — see public/textures/LICENSE-polyhaven-CC0.txt.

export type BuildingKey =
  | "procurement"
  | "assembly"
  | "warehouse"
  | "manager"
  | "finance"
  | "supplier"
  | "supplier2"
  | "gate";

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
    pos: [-100, -20],
    size: [40, 24.5, 22],
    h: 24.5,
    color: "#38bdf8",
    head: "suit",
    crew: ["shirt-blue", "suit-grey", "shirt"],
    stand: [-100, -3.5, 0],
  },
  assembly: {
    name: "ASSEMBLY",
    team: "Assembly team",
    kind: "factory",
    pos: [-44, -84],
    size: [44, 19, 40],
    h: 16,
    color: "#f59e0b",
    head: "vest",
    crew: ["vest", "vest", "shirt-blue"],
    stand: [-56, -58, 0],
  },
  warehouse: {
    name: "WAREHOUSE",
    team: "Warehouse team",
    kind: "warehouse",
    pos: [13.75, -25.175],
    size: [35.5, 13, 41.65],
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
    pos: [-156, -47],
    size: [22, 56, 22],
    h: 56,
    color: "#a78bfa",
    head: "suit-grey",
    crew: ["suit"],
    stand: [-156, -31.5, 0],
  },
  finance: {
    name: "FINANCE",
    team: "Finance team",
    kind: "office",
    pos: [-92, 58],
    size: [32, 21, 18],
    h: 21,
    rot: Math.PI,
    color: "#34d399",
    head: "suit",
    crew: ["shirt", "suit-grey"],
    stand: [-92, 44, Math.PI],
  },
  supplier: {
    name: "SUPPLIER A",
    team: "Supplier A · pump parts",
    kind: "factory",
    pos: [109, -28],
    size: [36, 14, 20],
    h: 14,
    color: "#f472b6",
    head: "shirt-blue",
    crew: ["vest", "vest", "shirt"],
    stand: [105, -8, 0],
  },
  supplier2: {
    name: "SUPPLIER B",
    team: "Supplier B · motor parts",
    kind: "factory",
    pos: [118, -96],
    size: [38, 14, 22],
    h: 14,
    color: "#fb923c",
    head: "shirt",
    crew: ["vest", "shirt-blue", "vest"],
    stand: [118, -76, 0],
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
  also?: [BuildingKey, BuildingKey]; // a second copy of the document, sent at the same time
  show?: BuildingKey[]; // other teams the camera keeps in view
  route: string;
  /** The scene's dialogue, in order. "guide" is the narrator explaining what is happening. */
  talk: [Speaker, string][];
  focus?: [number, number, number, number]; // camera target x, y, z and distance (non-document scenes)
}

export type Speaker = BuildingKey | "guide";

export const SPEAKER: Record<Speaker, string> = {
  guide: "TOUR GUIDE",
  procurement: "PROCUREMENT HEAD",
  assembly: "ASSEMBLY HEAD",
  warehouse: "WAREHOUSE HEAD",
  manager: "MANAGER",
  finance: "FINANCE MANAGER",
  supplier: "SUPPLIER A",
  supplier2: "SUPPLIER B",
  gate: "SECURITY GUARD",
};

export const PHASES = [
  { name: "PLANNING & REQUISITION", from: 1, to: 4 },
  { name: "SOURCING & PROCUREMENT", from: 5, to: 9 },
  { name: "INBOUND & WAREHOUSE", from: 10, to: 14 },
  { name: "PRODUCTION & DISPATCH", from: 15, to: 18 },
];

/** When each line starts within its scene (0-1): lines share the scene in proportion to length. */
export const talkStarts = (s: Scene) => {
  const total = s.talk.reduce((n, [, t]) => n + t.length + 30, 0);
  let acc = 0;
  return s.talk.map(([, t]) => {
    const at = 0.04 + 0.9 * (acc / total);
    acc += t.length + 30;
    return at;
  });
};
/** Seconds autoplay spends on a scene: time to read its dialogue at a relaxed pace. */
export const sceneSeconds = (s: Scene) =>
  Math.max(9, 2.5 + s.talk.reduce((n, [, t]) => n + t.length, 0) / 15);

export const SCENES: Scene[] = [
  {
    short: "OPENING",
    title: "WAREHUB 360 CAMPUS",
    text: "A live 3D view of the whole site. Follow one order for 500 pumps from the first request to the truck leaving the gate — scroll at your own pace, or press Autoplay.",
    from: "warehouse",
    to: "warehouse",
    route: "/login",
    talk: [
      [
        "guide",
        "Welcome to Warehub 360. This is the whole campus: offices, the warehouse, the assembly plant and the security gate.",
      ],
      [
        "guide",
        "We'll follow one order for 500 pump units through all 18 steps. Press Autoplay, or scroll at your own pace.",
      ],
    ],
    focus: [-50, 0, -6, 270],
  },
  {
    short: "FG REQUEST",
    title: "FINISHED GOODS REQUEST",
    text: "Procurement needs 500 finished pump units, so it sends a finished goods (FG) request to the assembly team. This is where the order starts.",
    from: "procurement",
    to: "assembly",
    doc: "FG REQUEST",
    route: "/procurement/finished-goods",
    talk: [
      ["guide", "It all starts in the procurement office: the business needs 500 finished pumps."],
      ["procurement", "Assembly team, we need 500 pump units. Here's the finished goods request."],
      ["guide", "Watch the request travel from one team head to the other."],
      ["assembly", "Got it. We'll work out which parts we need to build them."],
    ],
  },
  {
    short: "BOM",
    title: "BILL OF MATERIALS",
    text: "Before building, assembly lists every part one pump needs. That list is the bill of materials (BOM), and it goes to the warehouse to check stock.",
    from: "assembly",
    to: "warehouse",
    doc: "BOM",
    route: "/assembly-material-requirements",
    talk: [
      [
        "guide",
        "Before building anything, assembly lists every part a pump needs. That list is the bill of materials, or BOM.",
      ],
      [
        "assembly",
        "The BOM is ready. Warehouse, can you check which of these parts we already have?",
      ],
      ["warehouse", "On it. Checking our shelves against the BOM now."],
    ],
  },
  {
    short: "MATERIAL REQ",
    title: "MATERIAL REQUEST",
    text: "The warehouse finds some parts are missing, so it raises a material request asking procurement to buy them.",
    from: "warehouse",
    to: "procurement",
    doc: "MATERIAL REQUEST",
    route: "/warehouse/material-requests",
    talk: [
      ["guide", "The warehouse compares the BOM with what's in stock. A few parts are missing."],
      ["warehouse", "We're short on some parts. I'm raising a material request to procurement."],
      ["procurement", "Material request received. We'll get these parts bought."],
    ],
  },
  {
    short: "APPROVAL",
    title: "MANAGER APPROVAL",
    text: "Buying costs money, so procurement sends the material request to the manager. Nothing is bought until it is approved.",
    from: "procurement",
    to: "manager",
    doc: "APPROVAL",
    route: "/manager-dashboard",
    talk: [
      ["guide", "Spending needs sign-off, so procurement sends the request up to the manager."],
      ["procurement", "Manager, this material request needs your approval before we buy."],
      ["manager", "Looks right. Approved, go ahead."],
    ],
  },
  {
    short: "RFQ",
    title: "REQUEST FOR QUOTATION",
    text: "With approval, procurement sends the same request for quotation (RFQ) to two suppliers, asking each for its price and delivery date.",
    from: "procurement",
    to: "supplier",
    doc: "RFQ",
    also: ["procurement", "supplier2"],
    route: "/procurement/rfqs",
    talk: [
      [
        "guide",
        "Now procurement asks for prices. The same request for quotation, or RFQ, goes to two suppliers, so the offers can be compared.",
      ],
      ["procurement", "We need these parts. Please send us your price and delivery date."],
      ["supplier", "Supplier A here. RFQ received, our quotation is on its way."],
      ["supplier2", "Supplier B, RFQ received. We'll quote today."],
    ],
  },
  {
    short: "QUOTE & BILL",
    title: "QUOTATION & BILL",
    text: "Both suppliers reply to the RFQ with a quotation for the parts. Procurement now has two offers to compare.",
    from: "supplier",
    to: "procurement",
    doc: "QUOTATION",
    also: ["supplier2", "procurement"],
    route: "/procurement/quotations",
    talk: [
      ["guide", "Both suppliers answer the RFQ with their offer, called a quotation."],
      ["supplier", "Supplier A here. Our quotation for the parts is attached."],
      ["supplier2", "Supplier B here. Please find our quotation attached."],
      ["procurement", "Thank you both. Two quotations received."],
    ],
  },
  {
    short: "BID COMPARE",
    title: "BID COMPARISON TO FINANCE",
    text: "Procurement compares the two quotations side by side on price, delivery and terms. Supplier A gives the best overall value, so it is selected, and the comparison goes to finance to check against the budget.",
    from: "procurement",
    to: "finance",
    doc: "BID COMPARISON",
    route: "/finance/approvals",
    talk: [
      ["guide", "Procurement lines up both quotations: price, delivery date and terms."],
      [
        "procurement",
        "Supplier A is the best overall value, so we've selected it. Finance, please check it against the budget.",
      ],
      ["finance", "It fits the budget. Approved."],
    ],
  },
  {
    short: "PURCHASE ORDER",
    title: "PURCHASE ORDER TO SUPPLIER",
    text: "With finance approval, procurement sends a purchase order (PO) to the selected supplier, Supplier A: the official order to deliver.",
    from: "procurement",
    to: "supplier",
    doc: "PURCHASE ORDER",
    route: "/procurement/purchase-orders",
    talk: [
      [
        "guide",
        "Everything is approved, so procurement places the official order: the purchase order, or PO.",
      ],
      [
        "procurement",
        "Supplier A, you've been selected. Purchase order released, please deliver to our warehouse.",
      ],
      ["supplier", "Order confirmed. We're loading the truck."],
    ],
  },
  {
    short: "ASN",
    title: "ADVANCE SHIPPING NOTICE",
    text: "The supplier loads the truck and sends an advance shipping notice (ASN), listing what's coming and when, to procurement. The warehouse gets an alert too, so it can get a dock ready.",
    from: "supplier",
    to: "procurement",
    doc: "ASN",
    notify: "warehouse",
    route: "/procurement/asns",
    talk: [
      [
        "guide",
        "Before the truck leaves, Supplier A sends an ASN: a note of what's on board and when it will arrive.",
      ],
      ["supplier", "The truck is loaded. ASN sent to procurement."],
      ["guide", "The warehouse is alerted at the same time. That's the yellow line."],
      ["warehouse", "ASN alert received. We'll have dock 2 ready."],
    ],
  },
  {
    short: "GATE ENTRY",
    title: "TRUCK ARRIVES AT THE GATE",
    text: "At the gate, security checks the truck, the driver and the ASN, records a unique gate entry ID, then opens the barrier.",
    from: "gate",
    to: "gate",
    route: "/gate-entry",
    talk: [
      ["guide", "The truck reaches the campus gate. Nothing comes in without being checked."],
      ["gate", "Truck EN-4012. The driver's ID and the ASN both check out."],
      ["gate", "Entry ID GE-26-04012 recorded. Opening the barrier."],
    ],
    focus: [31, 2, 10, 32],
  },
  {
    short: "DOCK",
    title: "DOCK ALLOCATION",
    text: "The warehouse assigns a free dock. The truck drives past the bay and reverses in, so its doors line up with the dock.",
    from: "warehouse",
    to: "warehouse",
    route: "/dock-management",
    talk: [
      ["guide", "The warehouse gives the truck a free loading dock."],
      ["warehouse", "Bay 2 is free. Drive past it and back in."],
      ["guide", "The truck reverses so its rear doors line up with the dock door."],
    ],
    focus: [14, 1.5, 2, 42],
  },
  {
    short: "GRN",
    title: "GOODS RECEIPT NOTE",
    text: "The pallets are unloaded, counted against the ASN and quality-checked. Each pallet gets its own QR label, then the goods receipt note (GRN) is posted.",
    from: "warehouse",
    to: "warehouse",
    route: "/grn",
    talk: [
      ["guide", "Unloading starts. Every pallet is counted against the ASN and quality-checked."],
      ["warehouse", "All 48 pallets match the ASN and pass the quality check."],
      ["guide", "Each pallet now gets its own QR label, so it can be traced from here on."],
      ["warehouse", "QR labels printed. Goods receipt note posted."],
    ],
    focus: [16, 1.2, -5.8, 24],
  },
  {
    short: "DOCK RELEASE",
    title: "LOCATION QR & PUTAWAY TASK",
    text: "The empty truck leaves and the dock is freed. A location label for rack A2-04 is stuck on the pallet, and a putaway task is created.",
    from: "warehouse",
    to: "warehouse",
    route: "/putaway-tasks",
    talk: [
      ["guide", "The empty truck leaves, so the dock is free for the next one."],
      ["guide", "The system picks a shelf for the pallet and prints a location label for it."],
      ["warehouse", "Location A2-04 labelled. Putaway task assigned."],
    ],
    focus: [11, 1.1, -5.4, 20],
  },
  {
    short: "PUTAWAY",
    title: "FORKLIFT PUTAWAY TO RACKS",
    text: "A forklift takes the pallet to rack A2-04 and scans the location QR to confirm. Stock updates straight away.",
    from: "warehouse",
    to: "warehouse",
    route: "/inventory",
    talk: [
      ["guide", "A forklift carries the pallet to its shelf."],
      ["warehouse", "Taking the pallet up to rack A2-04."],
      ["guide", "The driver scans the location QR, so the system knows exactly where it is."],
      ["warehouse", "Scanned and stored. Stock is updated."],
    ],
    focus: [13, 2.2, -8.6, 26],
  },
  {
    short: "ASSEMBLY",
    title: "ASSEMBLY",
    text: "The warehouse issues the parts to assembly. The production line builds the pumps, and each finished pump gets its own QR label.",
    from: "warehouse",
    to: "assembly",
    doc: "MATERIAL ISSUE",
    route: "/assembly-dashboard",
    talk: [
      ["guide", "Now the parts go from the warehouse to the assembly plant."],
      ["warehouse", "Parts issued to assembly for the 500 pumps."],
      ["assembly", "Line 1 is running. Each pump gets its QR label as it comes off the line."],
    ],
    focus: [2, 2, -11, 38],
  },
  {
    short: "FG STORE",
    title: "FINISHED GOODS QR & FG STORE",
    text: "The finished pumps go back to the warehouse and are stored in the finished goods (FG) store, kept separate from the raw materials.",
    from: "assembly",
    to: "warehouse",
    doc: "FINISHED GOODS",
    route: "/warehouse/finished-goods-store",
    talk: [
      ["guide", "The finished pumps travel back to the warehouse."],
      ["assembly", "All 500 pumps are built and labelled. Sending them over."],
      ["warehouse", "Stored in the finished goods area, apart from the raw parts."],
    ],
    focus: [3, 2, -10, 36],
  },
  {
    short: "DISPATCH",
    title: "DISPATCH",
    text: "The order is picked from the FG store, packed and loaded onto the outbound truck at the dock.",
    from: "warehouse",
    to: "warehouse",
    route: "/dispatch",
    talk: [
      ["guide", "A truck arrives to take the pumps to the customer."],
      ["warehouse", "Outbound truck at bay 3. Start loading."],
      ["guide", "The pumps are picked from the finished goods store, packed and loaded."],
    ],
    focus: [19, 1, -20, 40],
  },
  {
    short: "GATE EXIT",
    title: "GATE EXIT",
    text: "Security checks the gate pass, records a unique gate exit ID and lets the loaded truck leave. The order is complete.",
    from: "gate",
    to: "gate",
    route: "/vehicle-exit",
    talk: [
      ["guide", "Last stop: the gate. Every vehicle leaving is checked too."],
      ["gate", "Gate pass verified for truck EN-4012."],
      ["gate", "Exit ID GX-26-04012 recorded. Safe travels."],
      ["guide", "That's the whole journey, with every step recorded in one system."],
    ],
    focus: [31, 2, 10, 32],
  },
];

export const phaseOf = (i: number) => PHASES.find((p) => i >= p.from && i <= p.to);
