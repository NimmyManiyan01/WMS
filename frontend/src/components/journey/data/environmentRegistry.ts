export const ENVIRONMENT_REGISTRY = [
  {
    id: "E01",
    name: "Procurement control room",
    checkpointIds: ["CP01", "CP05", "CP07", "CP09", "CP11", "CP20"],
  },
  { id: "E02", name: "Assembly hall", checkpointIds: ["CP02", "CP18"] },
  { id: "E03", name: "Raw material receiving and GRN", checkpointIds: ["CP13", "CP14"] },
  { id: "E04", name: "Raw material storage and inventory", checkpointIds: ["CP03", "CP15", "CP16", "CP17"] },
  { id: "E05", name: "Manager approval office", checkpointIds: ["CP04"] },
  { id: "E06", name: "Supplier office and shipment yard", checkpointIds: ["CP06", "CP10"] },
  { id: "E07", name: "Finance approval room", checkpointIds: ["CP08"] },
  { id: "E08", name: "Inbound security gate", checkpointIds: ["CP12"] },
  { id: "E09", name: "Finished goods store", checkpointIds: ["CP19"] },
  { id: "E10", name: "Dispatch staging and loading area", checkpointIds: ["CP21"] },
  { id: "E11", name: "Outbound security gate", checkpointIds: ["CP22"] },
] as const;

export type EnvironmentId = (typeof ENVIRONMENT_REGISTRY)[number]["id"];
export type JourneyEnvironment = (typeof ENVIRONMENT_REGISTRY)[number];

export const ENVIRONMENT_IDS = ENVIRONMENT_REGISTRY.map(({ id }) => id) as readonly EnvironmentId[];
