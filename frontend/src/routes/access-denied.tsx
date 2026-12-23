import { createFileRoute, Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/wms/app-shell";
import { Button } from "@/components/ui/button";
import { getDefaultRouteForUser, requireAuth } from "@/lib/auth-utils";

export const Route = createFileRoute("/access-denied")({
  beforeLoad: () => requireAuth(),
  component: AccessDeniedPage,
});

function AccessDeniedPage() {
  const home = getDefaultRouteForUser();
  const hasHome = home !== "/access-denied";
  return (
    <AppShell title="Access unavailable">
      <section className="mx-auto flex max-w-xl flex-col items-center gap-4 py-16 text-center">
        <ShieldAlert className="size-12 text-amber-600" aria-hidden="true" />
        <h1 className="text-2xl font-bold">{hasHome ? "You do not have access to this page" : "No pages are assigned to this account"}</h1>
        <p className="text-muted-foreground">
          Ask an administrator if you need access.
        </p>
        <Button asChild variant="outline">
          <Link to={(hasHome ? home : "/login") as any}>{hasHome ? "Back to my pages" : "Return to sign in"}</Link>
        </Button>
      </section>
    </AppShell>
  );
}
