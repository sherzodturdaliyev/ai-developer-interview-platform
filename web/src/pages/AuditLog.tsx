import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { fmtDate } from "../lib/labels";
import { Card, ErrorBox, Spinner, Table } from "../ui";

interface Log { id: string; action: string; entityType: string | null; entityId: string | null; actorId: string | null; ip: string | null; createdAt: string }

export function AuditLog() {
  const { data, error, loading, reload } = useAsync(() => api.get<{ items: Log[] }>("/audit-logs?limit=100"));
  return (
    <Card title="Audit jurnali">
      {loading && <Spinner />}
      <ErrorBox error={error} onRetry={reload} />
      {data && (
        <Table
          head={["Vaqt", "Amal", "Obyekt", "IP"]}
          empty="Yozuvlar yo'q"
          rows={data.items.map((l) => [fmtDate(l.createdAt), <span key="a" className="break-all font-mono text-xs">{l.action}</span>, l.entityType ?? "-", l.ip ?? "-"])}
        />
      )}
    </Card>
  );
}
