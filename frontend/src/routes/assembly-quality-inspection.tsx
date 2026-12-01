import { createFileRoute } from "@tanstack/react-router";
import { AssemblyModulePage } from "@/components/assembly/module-page";
import { requireRole } from "@/lib/auth-utils";

export const Route = createFileRoute("/assembly-quality-inspection")({
  beforeLoad: () => requireRole(["ASSEMBLY_MANAGER", "ASSEMBLY", "ASSEMBLY_OPERATOR", "ADMIN", "SUPERUSER"]),
  component: () => <AssemblyModulePage section="quality-inspection" />,
});
