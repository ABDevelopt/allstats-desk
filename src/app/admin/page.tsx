import { notFound } from "next/navigation";
import { AdminPdfConsole } from "@/components/AdminPdfConsole";
import { AppHeader } from "@/components/AppHeader";
import { isAdminEnabled, isCurrentRequestAdminAuthenticated } from "@/lib/security/admin-auth";
import { PAGE_BG } from "@/lib/ui/styles";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!isAdminEnabled()) {
    notFound();
  }

  const initialAuthenticated = await isCurrentRequestAdminAuthenticated();

  return (
    <div className={PAGE_BG}>
      <AppHeader subtitle="Panel Admin" width="wide" />
      <AdminPdfConsole initialAuthenticated={initialAuthenticated} />
    </div>
  );
}
