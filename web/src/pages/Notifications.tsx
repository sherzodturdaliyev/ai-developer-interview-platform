import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { fmtDate } from "../lib/labels";
import { Badge, Button, Card, ErrorBox, Spinner } from "../ui";

interface N { id: string; title: string; body: string; readAt: string | null; createdAt: string }

export function Notifications() {
  const { data, error, loading, reload } = useAsync(() => api.get<{ items: N[]; unread: number }>("/notifications"));
  return (
    <Card
      title="Bildirishnomalar"
      actions={data && data.unread > 0 ? <Button variant="secondary" onClick={async () => { await api.post("/notifications/read-all"); await reload(); }}>Hammasini o'qilgan deb belgilash</Button> : undefined}
    >
      {loading && <Spinner />}
      <ErrorBox error={error} onRetry={reload} />
      {data && data.items.length === 0 && <p className="text-sm text-slate-500">Bildirishnomalar yo'q.</p>}
      <ul className="space-y-2">
        {data?.items.map((n) => (
          <li key={n.id} className="rounded-md border border-slate-200 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium break-words">{n.title}</p>
              {!n.readAt && <Badge tone="blue">Yangi</Badge>}
            </div>
            <p className="break-words text-slate-600">{n.body}</p>
            <p className="text-xs text-slate-400">{fmtDate(n.createdAt)}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
