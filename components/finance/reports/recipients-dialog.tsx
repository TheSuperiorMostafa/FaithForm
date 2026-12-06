"use client";

import * as React from "react";
import { Loader2, Plus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { saveBoardPacketRecipients } from "@/app/dashboard/finance/reports/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Recipient = { name: string; email: string };
type Row = Recipient & { id: number };

/**
 * Who gets the board packet. Saved to Finance settings; the treasurer edits
 * it here, next to the Send button, so nobody has to hunt for it.
 */
export function RecipientsDialog({ recipients }: { recipients: Recipient[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [rows, setRows] = React.useState<Row[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const nextId = React.useRef(0);
  const id = React.useId();

  function start() {
    const initial = recipients.length ? recipients : [{ name: "", email: "" }];
    setRows(initial.map((r) => ({ ...r, id: nextId.current++ })));
    setError(null);
    setOpen(true);
  }

  function update(rowId: number, change: Partial<Recipient>) {
    setRows((current) => current.map((r) => (r.id === rowId ? { ...r, ...change } : r)));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const list = rows
      .map((r) => ({ name: r.name.trim(), email: r.email.trim() }))
      .filter((r) => r.email || r.name);
    if (list.some((r) => !r.email)) {
      setSaving(false);
      setError("Each person needs an email address. Remove the row if you don't need it.");
      return;
    }
    const result = await saveBoardPacketRecipients({ recipients: list });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const n = result.recipients.length;
    toast.success(n ? `Saved. The board packet goes to ${n} ${n === 1 ? "person" : "people"}.` : "Saved. No one is on the list yet.");
    setOpen(false);
    router.refresh();
  }

  const count = recipients.length;
  return (
    <>
      <Button type="button" variant="outline" onClick={start}>
        <Users aria-hidden />
        Recipients ({count})
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl" aria-labelledby={`${id}-title`}>
          <form onSubmit={save} className="flex min-h-0 flex-auto flex-col">
            <DialogHeader className="pr-14">
              <DialogTitle id={`${id}-title`}>Who gets the board packet</DialogTitle>
              <DialogDescription>
                Each person gets their own email with the PDF attached. Board members with a FaithForm login can also
                open it under Finance.
              </DialogDescription>
            </DialogHeader>
            <div className="flex min-h-0 flex-auto flex-col gap-4 overflow-y-auto px-6 py-5">
              {rows.map((row, index) => (
                <fieldset key={row.id} className="flex flex-col gap-3 rounded-xl border border-border p-4">
                  <legend className="px-1 text-sm font-semibold text-muted-foreground">Person {index + 1}</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <label htmlFor={`${id}-name-${row.id}`} className="text-[15px] font-semibold">
                        Name
                      </label>
                      <Input
                        id={`${id}-name-${row.id}`}
                        value={row.name}
                        maxLength={80}
                        autoComplete="off"
                        onChange={(e) => update(row.id, { name: e.target.value })}
                      />
                    </div>
                    <div className="flex flex-col gap-2">
                      <label htmlFor={`${id}-email-${row.id}`} className="text-[15px] font-semibold">
                        Email
                      </label>
                      <Input
                        id={`${id}-email-${row.id}`}
                        type="email"
                        value={row.email}
                        maxLength={254}
                        autoComplete="off"
                        onChange={(e) => update(row.id, { email: e.target.value })}
                      />
                    </div>
                  </div>
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setRows((current) => current.filter((r) => r.id !== row.id))}
                    >
                      Remove {row.name.trim() || `person ${index + 1}`}
                    </Button>
                  </div>
                </fieldset>
              ))}
              {rows.length === 0 && (
                <p className="text-[15px] text-muted-foreground">No one is on the list. Add the people who should get the packet.</p>
              )}
              <div>
                <Button
                  type="button"
                  variant="outline"
                  disabled={rows.length >= 50}
                  onClick={() => setRows((current) => [...current, { id: nextId.current++, name: "", email: "" }])}
                >
                  <Plus aria-hidden />
                  Add someone
                </Button>
              </div>
              {error && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {error}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving} aria-busy={saving}>
                {saving && <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden />}
                Save recipients
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
