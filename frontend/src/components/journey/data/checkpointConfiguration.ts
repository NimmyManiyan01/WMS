import type { FileRoutesByFullPath } from "../../../routeTree.gen";
import { ENVIRONMENT_IDS, ENVIRONMENT_REGISTRY, type EnvironmentId } from "./environmentRegistry.ts";

export const CHECKPOINT_ID_ORDER = [
  "CP01", "CP02", "CP03", "CP04", "CP05", "CP06", "CP07", "CP08", "CP09", "CP10", "CP11",
  "CP12", "CP13", "CP14", "CP15", "CP16", "CP17", "CP18", "CP19", "CP20", "CP21", "CP22",
] as const;

export type CheckpointId = (typeof CHECKPOINT_ID_ORDER)[number];
export type CheckpointNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22;
export type ApplicationRoute = keyof FileRoutesByFullPath;
export type CameraAnchorReference = `CAM_${CheckpointId}`;
export type ChoreographyReference = `CHOREO_${CheckpointId}`;

export interface ProgressInterval {
  readonly start: number;
  readonly end: number;
}

export interface JourneyCheckpoint {
  readonly id: CheckpointId;
  readonly number: CheckpointNumber;
  readonly department: string;
  readonly businessPhase: string;
  readonly processTitle: string;
  readonly description: string;
  readonly environmentId: EnvironmentId;
  /** Business owner for the illustrative journey; this does not assert authorization enforcement. */
  readonly responsibleRole: string;
  readonly businessAction: string;
  readonly input: readonly string[];
  readonly output: readonly string[];
  /** Exact persisted status from the source audit, or null where no single status was established. */
  readonly verifiedWorkflowStatus: string | null;
  readonly statusEvidenceNote: string;
  readonly applicationRoutes: readonly ApplicationRoute[];
  /** Proposed duration in seconds; also used as the normalized scroll weight. */
  readonly proposedAnimationDurationSeconds: number;
  readonly progressInterval: ProgressInterval;
  readonly cameraAnchorRef: CameraAnchorReference;
  readonly choreographyRef: ChoreographyReference;
  readonly illustrativeDataDesignation: "illustrative; not live operational data";
  readonly enterpriseControlBoundary: string;
}

type CheckpointDefinition = Omit<JourneyCheckpoint, "progressInterval">;

const CHECKPOINT_DEFINITIONS = [
  {
    id: "CP01", number: 1, department: "Procurement", businessPhase: "Demand", processTitle: "Finished Goods Request",
    description: "Procurement creates the original Finished Goods Request that starts the audited replenishment and dispatch lifecycle.",
    environmentId: "E01", responsibleRole: "Procurement", businessAction: "Create and submit a Finished Goods Request.",
    input: ["Finished product", "Requested quantity", "Request context"], output: ["Persisted Finished Goods Request"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; a single canonical initial persisted status is not recorded in this foundation.",
    applicationRoutes: ["/procurement/finished-goods"], proposedAnimationDurationSeconds: 7,
    cameraAnchorRef: "CAM_CP01", choreographyRef: "CHOREO_CP01",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The journey depicts the request step; it does not assert authorization, reservation, or live inventory controls.",
  },
  {
    id: "CP02", number: 2, department: "Assembly", businessPhase: "Production planning", processTitle: "BOM and material requisition",
    description: "Assembly defines the required bill of materials and raises the material requisition used to request production inputs.",
    environmentId: "E02", responsibleRole: "Assembly", businessAction: "Review the BOM and submit a material requisition.",
    input: ["Production requirement", "BOM components and quantities"], output: ["Assembly material requisition"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; no single requisition status is assigned here.",
    applicationRoutes: ["/assembly-material-requirements", "/assembly-material-requests"], proposedAnimationDurationSeconds: 9,
    cameraAnchorRef: "CAM_CP02", choreographyRef: "CHOREO_CP02",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "BOM approval, version locks, and production release controls are not asserted by this scene.",
  },
  {
    id: "CP03", number: 3, department: "Warehouse", businessPhase: "Material availability", processTitle: "Stock verification and shortage request",
    description: "Warehouse reviews the original Assembly requisition against stock and requests replenishment for identified shortages.",
    environmentId: "E04", responsibleRole: "Warehouse", businessAction: "Check stock and create the shortage/replenishment request.",
    input: ["Assembly material requisition", "Warehouse stock records"], output: ["Verified availability and shortage request, if required"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; no single shortage-request status is assigned here.",
    applicationRoutes: ["/warehouse/assembly-requisitions"], proposedAnimationDurationSeconds: 8,
    cameraAnchorRef: "CAM_CP03", choreographyRef: "CHOREO_CP03",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The scene does not imply that inbound replenishment automatically reconnects to the original requisition.",
  },
  {
    id: "CP04", number: 4, department: "Manager", businessPhase: "Approval", processTitle: "Material request approval",
    description: "A Manager reviews the material request and records an approval decision before Procurement sourcing proceeds.",
    environmentId: "E05", responsibleRole: "Manager", businessAction: "Review and approve or reject the material request.",
    input: ["Material request", "Request details"], output: ["Recorded manager decision"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "Approval is part of the audited flow; exact request status labels are not encoded here.",
    applicationRoutes: ["/manager-dashboard"], proposedAnimationDurationSeconds: 6,
    cameraAnchorRef: "CAM_CP04", choreographyRef: "CHOREO_CP04",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The scene does not assert separation-of-duties or role-level API enforcement.",
  },
  {
    id: "CP05", number: 5, department: "Procurement", businessPhase: "Sourcing", processTitle: "RFQ creation and sending",
    description: "Procurement prepares a request for quotation for the approved sourcing requirement and sends it to suppliers.",
    environmentId: "E01", responsibleRole: "Procurement", businessAction: "Create an RFQ and invite suppliers.",
    input: ["Approved material requirement", "Supplier selection"], output: ["Sent RFQ"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; RFQ state labels are not assigned here.",
    applicationRoutes: ["/procurement/new-rfq", "/procurement/rfqs"], proposedAnimationDurationSeconds: 8,
    cameraAnchorRef: "CAM_CP05", choreographyRef: "CHOREO_CP05",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The illustration does not claim supplier delivery or acceptance of the RFQ.",
  },
  {
    id: "CP06", number: 6, department: "Supplier", businessPhase: "Sourcing", processTitle: "Quotation submission",
    description: "A supplier responds to an RFQ with a quotation for Procurement to review.",
    environmentId: "E06", responsibleRole: "Supplier", businessAction: "Submit a quotation against the received RFQ.",
    input: ["Supplier invitation", "RFQ terms"], output: ["Supplier quotation"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; quotation state labels are not assigned here.",
    applicationRoutes: ["/submit-quotation"], proposedAnimationDurationSeconds: 8,
    cameraAnchorRef: "CAM_CP06", choreographyRef: "CHOREO_CP06",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The scene does not imply that a quote is approved or selected upon submission.",
  },
  {
    id: "CP07", number: 7, department: "Procurement", businessPhase: "Sourcing", processTitle: "Quotation comparison and PO proposal",
    description: "Procurement compares submitted quotations and prepares a Purchase Order proposal for approval.",
    environmentId: "E01", responsibleRole: "Procurement", businessAction: "Compare quotations and prepare the selected PO proposal.",
    input: ["Supplier quotations", "Approved requirement"], output: ["Quotation comparison and PO proposal"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; proposal state labels are not assigned here.",
    applicationRoutes: ["/procurement/quotations"], proposedAnimationDurationSeconds: 9,
    cameraAnchorRef: "CAM_CP07", choreographyRef: "CHOREO_CP07",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "A proposal is not represented as an approved or sent Purchase Order.",
  },
  {
    id: "CP08", number: 8, department: "Finance", businessPhase: "Financial approval", processTitle: "Purchase Order approval",
    description: "Finance reviews the PO proposal and records an approval decision before Procurement sends the Purchase Order.",
    environmentId: "E07", responsibleRole: "Finance approver", businessAction: "Review and approve or reject the PO proposal.",
    input: ["PO proposal", "Quotation and approval context"], output: ["Finance decision"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; PO proposal status labels are not assigned here.",
    applicationRoutes: ["/finance/approvals/"], proposedAnimationDurationSeconds: 7,
    cameraAnchorRef: "CAM_CP08", choreographyRef: "CHOREO_CP08",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The illustration does not claim a specific approval matrix or approval limit.",
  },
  {
    id: "CP09", number: 9, department: "Procurement", businessPhase: "Purchase order", processTitle: "Purchase Order sending",
    description: "Procurement sends the approved Purchase Order to the supplier.",
    environmentId: "E01", responsibleRole: "Procurement", businessAction: "Send the approved Purchase Order.",
    input: ["Approved Purchase Order"], output: ["Purchase Order sent to supplier"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; no single PO status is assigned here.",
    applicationRoutes: ["/procurement/purchase-orders"], proposedAnimationDurationSeconds: 6,
    cameraAnchorRef: "CAM_CP09", choreographyRef: "CHOREO_CP09",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The scene does not assert supplier acknowledgment or receipt of the PO.",
  },
  {
    id: "CP10", number: 10, department: "Supplier", businessPhase: "Inbound shipment", processTitle: "ASN and shipment declaration",
    description: "The supplier declares shipment details in an Advance Shipping Notice associated with the Purchase Order.",
    environmentId: "E06", responsibleRole: "Supplier", businessAction: "Create and submit the ASN and shipment declaration.",
    input: ["Purchase Order", "Shipment, vehicle and item details"], output: ["Submitted ASN"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; ASN state labels are not assigned here.",
    applicationRoutes: ["/supplier/asns/new"], proposedAnimationDurationSeconds: 10,
    cameraAnchorRef: "CAM_CP10", choreographyRef: "CHOREO_CP10",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "The scene does not imply that the ASN itself authorizes physical entry or confirms receipt.",
  },
  {
    id: "CP11", number: 11, department: "Procurement", businessPhase: "Inbound tracking", processTitle: "Shipment monitoring",
    description: "Procurement monitors the declared shipment and its ASN status before the vehicle arrives at the facility.",
    environmentId: "E01", responsibleRole: "Procurement", businessAction: "Review the shipment and ASN progress.",
    input: ["ASN", "Shipment updates"], output: ["Monitored inbound shipment"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; the shipment's exact status depends on its current event.",
    applicationRoutes: ["/procurement/asns/"], proposedAnimationDurationSeconds: 6,
    cameraAnchorRef: "CAM_CP11", choreographyRef: "CHOREO_CP11",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "No live carrier tracking feed or location telemetry is asserted by the journey.",
  },
  {
    id: "CP12", number: 12, department: "Gate Entry", businessPhase: "Inbound gate", processTitle: "Vehicle entry and Gate Pass",
    description: "Gate Entry records vehicle arrival and entry clearance; entry is a separate event from dock receiving and GRN posting.",
    environmentId: "E08", responsibleRole: "Gate Security", businessAction: "Verify the arriving vehicle and record gate entry/Gate Pass.",
    input: ["Vehicle and driver details", "PO/ASN reference where available"], output: ["Recorded gate entry and Gate Pass"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited business step is established; a single entry status is not assigned here.",
    applicationRoutes: ["/gate-entry"], proposedAnimationDurationSeconds: 10,
    cameraAnchorRef: "CAM_CP12", choreographyRef: "CHOREO_CP12",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "This checkpoint does not claim an automated barrier or ANPR hardware integration.",
  },
  {
    id: "CP13", number: 13, department: "Warehouse", businessPhase: "Receiving", processTitle: "Dock allocation and receiving",
    description: "Warehouse allocates a receiving dock and records physically received material quantities and conditions.",
    environmentId: "E03", responsibleRole: "Warehouse receiving", businessAction: "Assign a dock and complete physical receiving checks.",
    input: ["Gate entry", "PO/ASN shipment", "Receiving quantities and condition"], output: ["Recorded receiving results and persisted GRN draft"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "Receiving produces a GRN draft; detailed receiving quality outcomes are handled in the business workflow.",
    applicationRoutes: ["/dock-management", "/receiving"], proposedAnimationDurationSeconds: 15,
    cameraAnchorRef: "CAM_CP13", choreographyRef: "CHOREO_CP13",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "Receiving checks are distinct from GRN posting and later putaway controls.",
  },
  {
    id: "CP14", number: 14, department: "GRN", businessPhase: "Receiving", processTitle: "Goods receipt posting",
    description: "GRN staff retrieve the persisted draft, review receipt details, and use the dedicated posting action to post the GRN.",
    environmentId: "E03", responsibleRole: "GRN officer", businessAction: "Review and post the generated GRN draft.",
    input: ["GRN draft", "PO/ASN/Gate Entry and receiving quantities", "Required GRN documents"], output: ["Posted GRN"],
    verifiedWorkflowStatus: "GRN_DRAFT → GRN_POSTED", statusEvidenceNote: "The dedicated GRN posting action changes the persisted draft to GRN_POSTED.",
    applicationRoutes: ["/grn"], proposedAnimationDurationSeconds: 10,
    cameraAnchorRef: "CAM_CP14", choreographyRef: "CHOREO_CP14",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "Posting does not itself mean that material has been physically put away into a storage bin.",
  },
  {
    id: "CP15", number: 15, department: "Warehouse Store Manager", businessPhase: "Raw material storage", processTitle: "Material putaway",
    description: "The Store Manager executes putaway against the posted GRN using the material and destination location workflow.",
    environmentId: "E04", responsibleRole: "Warehouse Store Manager", businessAction: "Receive the putaway task and store eligible material at its assigned location.",
    input: ["GRN_POSTED", "Putaway task", "Material and destination location"], output: ["Stored material and updated inventory/location records"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The audited handoff requires a posted GRN; no single putaway task status is asserted here.",
    applicationRoutes: ["/putaway-tasks"], proposedAnimationDurationSeconds: 12,
    cameraAnchorRef: "CAM_CP15", choreographyRef: "CHOREO_CP15",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "QR scan and stock integrity limitations found in the audit are not represented as resolved by this scene.",
  },
  {
    id: "CP16", number: 16, department: "Warehouse", businessPhase: "Material fulfillment", processTitle: "Inventory reservation and store assignment",
    description: "Warehouse revisits the original Assembly requisition after replenishment, checks current stock, reserves material, and assigns a fulfilling store.",
    environmentId: "E04", responsibleRole: "Warehouse", businessAction: "Manually match the replenished stock to the original requisition and reserve it.",
    input: ["Original Assembly requisition", "Updated on-hand inventory", "Store/location stock"], output: ["Reservation and fulfilling store assignment"],
    verifiedWorkflowStatus: null, statusEvidenceNote: "The replenishment-to-requisition link is manual; no automatic reconnect is asserted.",
    applicationRoutes: ["/warehouse/assembly-requisitions"], proposedAnimationDurationSeconds: 8,
    cameraAnchorRef: "CAM_CP16", choreographyRef: "CHOREO_CP16",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "This scene does not imply FIFO/FEFO allocation or an automatic replenishment link.",
  },
  {
    id: "CP17", number: 17, department: "Warehouse Store Manager", businessPhase: "Material fulfillment", processTitle: "Material picking and issue",
    description: "The Store Manager picks reserved material and records Warehouse material issue for the Assembly requisition.",
    environmentId: "E04", responsibleRole: "Warehouse Store Manager", businessAction: "Pick and issue the assigned material quantity.",
    input: ["Assigned pickup task", "Reservation", "Material and storage location"], output: ["Persisted Warehouse issue transaction and updated stock"],
    verifiedWorkflowStatus: "Fully fulfilled requisition is marked PICKED_UP", statusEvidenceNote: "Warehouse issue and Assembly physical receipt are distinct; no separate Assembly acknowledgment is implied.",
    applicationRoutes: ["/warehouse/assembly-requisitions", "/assembly-material-issues"], proposedAnimationDurationSeconds: 12,
    cameraAnchorRef: "CAM_CP17", choreographyRef: "CHOREO_CP17",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "Picking, Warehouse issue, Assembly receipt, and Assembly order creation are separate workflow events.",
  },
  {
    id: "CP18", number: 18, department: "Assembly", businessPhase: "Production", processTitle: "Production, quality inspection and finished goods",
    description: "Assembly uses issued materials to execute production, record quality outcomes, and create finished-goods records for Warehouse handling.",
    environmentId: "E02", responsibleRole: "Assembly", businessAction: "Run production, record inspections, and complete finished-goods output.",
    input: ["Assembly order", "Issued materials", "Approved/active BOM"], output: ["Produced and quality-inspected finished goods with identifiers"],
    verifiedWorkflowStatus: "Finished Goods Request becomes ASSEMBLY_COMPLETED", statusEvidenceNote: "The FGR status is distinct from material issue, production consumption, quality approval, and Warehouse storage.",
    applicationRoutes: ["/assembly-work-orders", "/assembly-quality-inspection", "/assembly-finished-goods"], proposedAnimationDurationSeconds: 20,
    cameraAnchorRef: "CAM_CP18", choreographyRef: "CHOREO_CP18",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "Warehouse issue does not automatically prove Assembly receipt; finished goods are not Warehouse-available until putaway.",
  },
  {
    id: "CP19", number: 19, department: "Warehouse", businessPhase: "Finished goods storage", processTitle: "Finished goods putaway",
    description: "Warehouse receives Assembly finished-goods putaway tasks and stores the serialized finished goods in the Finished Goods Store.",
    environmentId: "E09", responsibleRole: "Warehouse Store Manager", businessAction: "Verify finished-goods receipt and complete physical putaway.",
    input: ["Assembly order", "Finished Goods Request", "Finished-goods serials and putaway tasks"], output: ["Finished goods in Warehouse inventory after physical putaway"],
    verifiedWorkflowStatus: "PUTAWAY_PENDING at Assembly handoff", statusEvidenceNote: "Assembly completion creates pending putaway; goods are not Warehouse inventory until physical putaway.",
    applicationRoutes: ["/warehouse/finished-goods-store"], proposedAnimationDurationSeconds: 12,
    cameraAnchorRef: "CAM_CP19", choreographyRef: "CHOREO_CP19",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "Putaway does not itself authorize Procurement dispatch readiness.",
  },
  {
    id: "CP20", number: 20, department: "Procurement", businessPhase: "Dispatch authorization", processTitle: "Dispatch readiness authorization",
    description: "Procurement reviews the original Finished Goods Request and explicitly authorizes it for Dispatch.",
    environmentId: "E01", responsibleRole: "Procurement", businessAction: "Review stored finished goods and set the FGR to ready for dispatch.",
    input: ["Original Finished Goods Request", "Finished-goods inventory and putaway state"], output: ["FGR authorized as READY_FOR_DISPATCH"],
    verifiedWorkflowStatus: "FGR → READY_FOR_DISPATCH", statusEvidenceNote: "Procurement authorization precedes Dispatch order creation and does not reserve inventory or select serial numbers.",
    applicationRoutes: ["/dispatch"], proposedAnimationDurationSeconds: 6,
    cameraAnchorRef: "CAM_CP20", choreographyRef: "CHOREO_CP20",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "READY_FOR_DISPATCH is authorization state, not proof of reserved or physically available stock.",
  },
  {
    id: "CP21", number: 21, department: "Dispatch", businessPhase: "Outbound fulfillment", processTitle: "Reservation, picking, packing and loading",
    description: "Dispatch creates an order linked to the authorized FGR, reserves finished-goods stock, and progresses through picking, packing and loading verification.",
    environmentId: "E10", responsibleRole: "Dispatch", businessAction: "Create and execute the Dispatch order through verified loading.",
    input: ["READY_FOR_DISPATCH FGR", "Finished-goods inventory", "Driver, vehicle and route assignment"], output: ["Dispatch order at READY_FOR_GATE_EXIT with inventory reserved"],
    verifiedWorkflowStatus: "DRAFT → STOCK_RESERVED → PICKING_IN_PROGRESS → PICKED → PACKING_IN_PROGRESS → PACKED → DRIVER_ALLOCATED → VEHICLE_ALLOCATED → ROUTE_ASSIGNED → LOADING_STARTED → LOADING_VERIFIED → READY_FOR_GATE_EXIT",
    statusEvidenceNote: "On-hand inventory is not deducted at this checkpoint; settlement occurs on the separate Gate Exit action.",
    applicationRoutes: ["/dispatch-orders", "/dispatch-picking-packing", "/dispatch-loading"], proposedAnimationDurationSeconds: 18,
    cameraAnchorRef: "CAM_CP21", choreographyRef: "CHOREO_CP21",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "Order-level quantities do not establish individual finished-goods serial/QR verification or physical loading evidence.",
  },
  {
    id: "CP22", number: 22, department: "Gate Exit", businessPhase: "Outbound gate", processTitle: "Vehicle departure and inventory settlement",
    description: "Gate Security retrieves a ready Dispatch order, records the exit decision, and the system settles reserved inventory when departure is confirmed.",
    environmentId: "E11", responsibleRole: "Gate Security", businessAction: "Verify the dispatch manifest and confirm vehicle exit.",
    input: ["READY_FOR_GATE_EXIT Dispatch", "Assigned driver and vehicle", "Reserved inventory allocations"], output: ["DISPATCHED Dispatch/FGR and reduced on-hand stock; IN_TRANSIT is a separate action"],
    verifiedWorkflowStatus: "READY_FOR_GATE_EXIT → DISPATCHED; IN_TRANSIT requires a separate action",
    statusEvidenceNote: "The software records departure; the audited flow does not establish physical gate hardware integration.",
    applicationRoutes: ["/vehicle-exit", "/dispatch-gate-exit"], proposedAnimationDurationSeconds: 12,
    cameraAnchorRef: "CAM_CP22", choreographyRef: "CHOREO_CP22",
    illustrativeDataDesignation: "illustrative; not live operational data",
    enterpriseControlBoundary: "Gate evidence is optional at the API and Gate Security role enforcement is not independently established.",
  },
] as const satisfies readonly CheckpointDefinition[];

const TOTAL_DURATION_SECONDS = CHECKPOINT_DEFINITIONS.reduce(
  (total, checkpoint) => total + checkpoint.proposedAnimationDurationSeconds,
  0,
);

let progressCursor = 0;
let durationCursor = 0;

export const JOURNEY_CHECKPOINTS: readonly JourneyCheckpoint[] = CHECKPOINT_DEFINITIONS.map(
  (checkpoint, index) => {
    const start = progressCursor;
    durationCursor += checkpoint.proposedAnimationDurationSeconds;
    const end = index === CHECKPOINT_DEFINITIONS.length - 1 ? 1 : durationCursor / TOTAL_DURATION_SECONDS;
    progressCursor = end;
    return { ...checkpoint, progressInterval: { start, end } } as JourneyCheckpoint;
  },
);

export const TOTAL_PROPOSED_DURATION_SECONDS = TOTAL_DURATION_SECONDS;

const CHECKPOINT_BY_ID = new Map<CheckpointId, JourneyCheckpoint>(
  JOURNEY_CHECKPOINTS.map((checkpoint) => [checkpoint.id, checkpoint]),
);

export function getCheckpointById(id: CheckpointId): JourneyCheckpoint | undefined {
  return CHECKPOINT_BY_ID.get(id);
}

/**
 * Maps finite progress to a checkpoint using half-open intervals [start, end).
 * An exact internal boundary belongs to the checkpoint that starts there; 1 maps to the last checkpoint.
 * Values outside [0, 1] are clamped, making forward and reverse lookup deterministic.
 */
export function getCheckpointAtProgress(progress: number): JourneyCheckpoint {
  if (!Number.isFinite(progress)) throw new RangeError("Checkpoint progress must be finite.");
  const normalized = Math.min(1, Math.max(0, progress));
  if (normalized === 1) return JOURNEY_CHECKPOINTS[JOURNEY_CHECKPOINTS.length - 1]!;
  return JOURNEY_CHECKPOINTS.find(
    ({ progressInterval }) => normalized >= progressInterval.start && normalized < progressInterval.end,
  ) ?? JOURNEY_CHECKPOINTS[0]!;
}

export function getLocalCheckpointProgress(id: CheckpointId, progress: number): number {
  if (!Number.isFinite(progress)) throw new RangeError("Checkpoint progress must be finite.");
  const checkpoint = getCheckpointById(id);
  if (!checkpoint) throw new RangeError(`Unknown checkpoint: ${id}`);
  const { start, end } = checkpoint.progressInterval;
  return Math.min(1, Math.max(0, (progress - start) / (end - start)));
}

export function getPreviousCheckpoint(id: CheckpointId): JourneyCheckpoint | null {
  const index = CHECKPOINT_ID_ORDER.indexOf(id);
  return index > 0 ? JOURNEY_CHECKPOINTS[index - 1]! : null;
}

export function getNextCheckpoint(id: CheckpointId): JourneyCheckpoint | null {
  const index = CHECKPOINT_ID_ORDER.indexOf(id);
  return index >= 0 && index < JOURNEY_CHECKPOINTS.length - 1 ? JOURNEY_CHECKPOINTS[index + 1]! : null;
}

export function getCheckpointsByEnvironment(id: EnvironmentId): readonly JourneyCheckpoint[] {
  return JOURNEY_CHECKPOINTS.filter((checkpoint) => checkpoint.environmentId === id);
}

export interface CheckpointNavigationAnchor {
  readonly checkpointId: CheckpointId;
  /** Normalized progress at the center of the checkpoint interval. */
  readonly normalizedProgress: number;
  readonly cameraAnchorRef: CameraAnchorReference;
}

export function resolveCheckpointNavigationAnchor(id: CheckpointId): CheckpointNavigationAnchor {
  const checkpoint = getCheckpointById(id);
  if (!checkpoint) throw new RangeError(`Unknown checkpoint: ${id}`);
  const { start, end } = checkpoint.progressInterval;
  return {
    checkpointId: id,
    normalizedProgress: start + (end - start) / 2,
    cameraAnchorRef: checkpoint.cameraAnchorRef,
  };
}

/** Returns validation findings without mutating the supplied configuration. */
export function validateCheckpointConfiguration(
  checkpoints: readonly JourneyCheckpoint[] = JOURNEY_CHECKPOINTS,
  environmentIds: readonly string[] = ENVIRONMENT_IDS,
  validRoutes?: ReadonlySet<string>,
): string[] {
  const errors: string[] = [];
  const expectedEnvironmentIds = ENVIRONMENT_REGISTRY.map(({ id }) => id);
  if (checkpoints.length !== CHECKPOINT_ID_ORDER.length) errors.push("Expected exactly 22 checkpoints.");
  if (environmentIds.length !== 11 || new Set(environmentIds).size !== 11) {
    errors.push("Expected exactly 11 unique environment IDs.");
  }
  if (expectedEnvironmentIds.some((id, index) => environmentIds[index] !== id)) {
    errors.push("Environment IDs must match the ordered E01–E11 registry.");
  }

  const ids = checkpoints.map(({ id }) => id);
  if (new Set(ids).size !== ids.length) errors.push("Checkpoint IDs must be unique.");

  const totalDuration = checkpoints.reduce(
    (total, checkpoint) => total + checkpoint.proposedAnimationDurationSeconds,
    0,
  );
  let expectedStart = 0;
  let elapsedDuration = 0;
  checkpoints.forEach((checkpoint, index) => {
    if (checkpoint.id !== CHECKPOINT_ID_ORDER[index]) errors.push(`Checkpoint order mismatch at index ${index}.`);
    if (checkpoint.number !== index + 1) errors.push(`Checkpoint number mismatch at index ${index}.`);
    if (!environmentIds.includes(checkpoint.environmentId)) errors.push(`${checkpoint.id} references an unknown environment.`);
    if (!Number.isFinite(checkpoint.proposedAnimationDurationSeconds) || !(checkpoint.proposedAnimationDurationSeconds > 0)) {
      errors.push(`${checkpoint.id} has a non-positive or non-finite duration.`);
    }
    if (checkpoint.progressInterval.start !== expectedStart) errors.push(`${checkpoint.id} has a progress gap or overlap.`);
    if (!(checkpoint.progressInterval.end > checkpoint.progressInterval.start)) errors.push(`${checkpoint.id} has an empty progress interval.`);
    if (checkpoint.progressInterval.start < 0 || checkpoint.progressInterval.end > 1) {
      errors.push(`${checkpoint.id} progress interval is outside [0, 1].`);
    }
    if (validRoutes && checkpoint.applicationRoutes.some((route) => !validRoutes.has(route))) {
      errors.push(`${checkpoint.id} references an unknown application route.`);
    }
    if (Number.isFinite(totalDuration) && totalDuration > 0 && Number.isFinite(checkpoint.proposedAnimationDurationSeconds)) {
      const expectedEnd = index === checkpoints.length - 1
        ? 1
        : (elapsedDuration + checkpoint.proposedAnimationDurationSeconds) / totalDuration;
      if (Math.abs(checkpoint.progressInterval.end - expectedEnd) > 1e-12) {
        errors.push(`${checkpoint.id} progress interval does not match its normalized duration weight.`);
      }
    }
    elapsedDuration += checkpoint.proposedAnimationDurationSeconds;
    expectedStart = checkpoint.progressInterval.end;
  });

  if (checkpoints[0]?.progressInterval.start !== 0) errors.push("The first checkpoint must begin at progress 0.");
  if (checkpoints.at(-1)?.progressInterval.end !== 1) errors.push("The final checkpoint must end at progress 1.");
  return errors;
}
