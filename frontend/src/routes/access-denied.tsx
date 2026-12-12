import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { requireAuth } from "@/lib/auth-utils";

export const Route = createFileRoute("/access-denied")({
  beforeLoad: () => requireAuth(),
  component: AccessDeniedPage,
});

function AccessDeniedPage() {
  return (
    <AppShell title="Access unavailable">
      <section className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
        <ShieldAlert className="size-12 text-amber-600" aria-hidden="true" />
        <h1 className="text-2xl font-bold">No workspace is assigned to this account</h1>
        <p className="text-muted-foreground">
          Ask an administrator to assign an operational role before opening warehouse workflows.
        </p>
        <Button asChild variant="outline">
          <Link to="/login">Return to sign in</Link>
        </Button>
      </section>
    </AppShell>
  );
}
